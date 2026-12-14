import * as THREE from 'three';
import type { HumanoidRig, BodyMetrics } from '../../rigSystem';
import { updateRigTwist } from '../../rigTwist';
import { getCinevvaClipInfo } from './catalog';
import { sampleSourceClip, wrapClipTime, type ParsedClip, type ParsedPack, type SourceSkeleton } from './glb';
import { getLoadedCinevvaClip, type LoadedCinevvaClip } from './loader';

/**
 * Rest-basis world-space retargeting from Cinevva source skeletons
 * (Quaternius UAL / MakeHuman poses, T-pose rest facing +Z) onto the canonical
 * HumanoidRig (arms-down rest facing +Z) used by BOTH body backends:
 * 'mpfb2' (all 4 rig presets) and 'lowpolyres'. Both placements leave canonical
 * bone local rotations at identity and store rest positions in
 * rig.restPositions, so one retarget path serves every backend.
 *
 * Method (per bone): target world orientation = source world orientation
 * composed with a fixed rest-alignment quaternion K_B:
 *     Qt_world(t) = Qs_world(t) * K_B,  K_B = Qs_rest^-1 * Ft_B
 * Ft_B is the target rest frame that (a) points the bone along its source-rest
 * world direction and (b) aligns the anatomical hinge/secondary axis. Because
 * K_B is constant, elbow/knee hinge planes and twist carry over exactly, while
 * the T-pose vs arms-down rest difference is absorbed once in K_B. Canonical
 * locals are recovered hierarchically: q_local = Q_parent_world^-1 * Qt_world,
 * which also folds source-only intermediate bones (e.g. spine_02) into their
 * canonical children.
 *
 * Exception (REST_DELTA_BONES): torso, clavicles and feet use Ft = identity,
 * i.e. pure rest-delta transfer. Their bone vectors are not comparable across
 * rigs, and matching them tilted the pelvis and pitched the feet.
 */

/**
 * Source rig conventions. Each profile names, in the source skeleton, the bone
 * that drives every canonical bone plus the child that defines its direction.
 * Names are matched after stripping namespace prefixes ("mixamorig:Hips",
 * "mixamorig1:Hips" and three.js-sanitised "mixamorigHips" all read "Hips").
 */
export interface SourceRigProfile {
  id: 'ue' | 'mixamo' | 'cmu' | 'bandai';
  /** Extra bone that must exist for detection (tells look-alike rigs apart). */
  marker?: string;
  hips: string;
  neck: string;
  leftThigh: string;
  rightThigh: string;
  bones: Record<string, string>;
  children: Record<string, string>;
  finger: (digit: number, segment: number, side: 'L' | 'R') => string;
}

const CANONICAL_DIGITS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;
const UE_DIGITS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

/** Unreal-style naming: Quaternius UAL packs and MakeHuman pose packs. */
const UE_PROFILE: SourceRigProfile = {
  id: 'ue',
  hips: 'pelvis',
  neck: 'neck_01',
  leftThigh: 'thigh_l',
  rightThigh: 'thigh_r',
  bones: {
    Hips: 'pelvis', Spine: 'spine_01', Chest: 'spine_03', Neck: 'neck_01', Head: 'Head',
    Shoulder_L: 'clavicle_l', UpperArm_L: 'upperarm_l', Forearm_L: 'lowerarm_l', Hand_L: 'hand_l',
    Shoulder_R: 'clavicle_r', UpperArm_R: 'upperarm_r', Forearm_R: 'lowerarm_r', Hand_R: 'hand_r',
    Thigh_L: 'thigh_l', Shin_L: 'calf_l', Foot_L: 'foot_l',
    Thigh_R: 'thigh_r', Shin_R: 'calf_r', Foot_R: 'foot_r',
  },
  children: {
    pelvis: 'spine_01', spine_01: 'spine_02', spine_03: 'neck_01', neck_01: 'Head',
    clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', hand_l: 'middle_01_l',
    clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', hand_r: 'middle_01_r',
    thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l',
    thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r',
  },
  finger: (digit, segment, side) => `${UE_DIGITS[digit]}_0${segment}_${side.toLowerCase()}`,
};

/** Mixamo naming (Mixamo downloads, three.js example characters). */
const MIXAMO_PROFILE: SourceRigProfile = {
  id: 'mixamo',
  hips: 'Hips',
  neck: 'Neck',
  leftThigh: 'LeftUpLeg',
  rightThigh: 'RightUpLeg',
  bones: {
    Hips: 'Hips', Spine: 'Spine', Chest: 'Spine2', Neck: 'Neck', Head: 'Head',
    Shoulder_L: 'LeftShoulder', UpperArm_L: 'LeftArm', Forearm_L: 'LeftForeArm', Hand_L: 'LeftHand',
    Shoulder_R: 'RightShoulder', UpperArm_R: 'RightArm', Forearm_R: 'RightForeArm', Hand_R: 'RightHand',
    Thigh_L: 'LeftUpLeg', Shin_L: 'LeftLeg', Foot_L: 'LeftFoot',
    Thigh_R: 'RightUpLeg', Shin_R: 'RightLeg', Foot_R: 'RightFoot',
  },
  children: {
    Hips: 'Spine', Spine: 'Spine1', Spine2: 'Neck', Neck: 'Head',
    LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1',
    RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1',
    LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase',
    RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
  },
  finger: (digit, segment, side) => `${side === 'L' ? 'Left' : 'Right'}Hand${CANONICAL_DIGITS[digit]}${segment}`,
};

/**
 * CMU motion-capture library (cgspeed BVH conversion). Leg names match Mixamo,
 * so detection keys on LHipJoint. Zero-length helper joints (LHipJoint,
 * LowerBack, Neck, LeftShoulder's parent offsets, LeftFingerBase) are skipped
 * as direction children; their rotation still reaches the world orientation
 * of the joints below them. The library has no finger joints.
 */
const CMU_PROFILE: SourceRigProfile = {
  id: 'cmu',
  marker: 'LHipJoint',
  hips: 'Hips',
  neck: 'Neck1',
  leftThigh: 'LeftUpLeg',
  rightThigh: 'RightUpLeg',
  bones: {
    Hips: 'Hips', Spine: 'Spine', Chest: 'Spine1', Neck: 'Neck1', Head: 'Head',
    Shoulder_L: 'LeftShoulder', UpperArm_L: 'LeftArm', Forearm_L: 'LeftForeArm', Hand_L: 'LeftHand',
    Shoulder_R: 'RightShoulder', UpperArm_R: 'RightArm', Forearm_R: 'RightForeArm', Hand_R: 'RightHand',
    Thigh_L: 'LeftUpLeg', Shin_L: 'LeftLeg', Foot_L: 'LeftFoot',
    Thigh_R: 'RightUpLeg', Shin_R: 'RightLeg', Foot_R: 'RightFoot',
  },
  children: {
    Hips: 'Spine', Spine: 'Spine1', Spine1: 'Neck1', Neck1: 'Head',
    LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandIndex1',
    RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandIndex1',
    LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase',
    RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
  },
  finger: () => '',
};

/**
 * Bandai Namco Research Motion Dataset (BVH). Hands end in a zero-length end
 * site, so the hand continues the forearm direction. No finger joints.
 */
const BANDAI_PROFILE: SourceRigProfile = {
  id: 'bandai',
  marker: 'UpperLeg_L',
  hips: 'Hips',
  neck: 'Neck',
  leftThigh: 'UpperLeg_L',
  rightThigh: 'UpperLeg_R',
  bones: {
    Hips: 'Hips', Spine: 'Spine', Chest: 'Chest', Neck: 'Neck', Head: 'Head',
    Shoulder_L: 'Shoulder_L', UpperArm_L: 'UpperArm_L', Forearm_L: 'LowerArm_L', Hand_L: 'Hand_L',
    Shoulder_R: 'Shoulder_R', UpperArm_R: 'UpperArm_R', Forearm_R: 'LowerArm_R', Hand_R: 'Hand_R',
    Thigh_L: 'UpperLeg_L', Shin_L: 'LowerLeg_L', Foot_L: 'Foot_L',
    Thigh_R: 'UpperLeg_R', Shin_R: 'LowerLeg_R', Foot_R: 'Foot_R',
  },
  children: {
    Hips: 'Spine', Spine: 'Chest', Chest: 'Neck', Neck: 'Head',
    Shoulder_L: 'UpperArm_L', UpperArm_L: 'LowerArm_L', LowerArm_L: 'Hand_L',
    Shoulder_R: 'UpperArm_R', UpperArm_R: 'LowerArm_R', LowerArm_R: 'Hand_R',
    UpperLeg_L: 'LowerLeg_L', LowerLeg_L: 'Foot_L', Foot_L: 'Toes_L',
    UpperLeg_R: 'LowerLeg_R', LowerLeg_R: 'Foot_R', Foot_R: 'Toes_R',
  },
  finger: () => '',
};

/** Detection order: marker-based profiles first (CMU legs look like Mixamo). */
const SOURCE_PROFILES: readonly SourceRigProfile[] = [CMU_PROFILE, BANDAI_PROFILE, UE_PROFILE, MIXAMO_PROFILE];

function normalizeBoneName(name: string): string {
  return name.replace(/^.*:/, '').replace(/^mixamorig\d*/, '');
}

/** Name → bone index after prefix normalisation (exact names win). */
function sourceIndexLookup(skeleton: SourceSkeleton): (name: string) => number | undefined {
  const normalized = new Map<string, number>();
  skeleton.bones.forEach((bone, i) => {
    const key = normalizeBoneName(bone.name);
    if (!normalized.has(key)) normalized.set(key, i);
  });
  return (name) => skeleton.indexByName.get(name) ?? normalized.get(name);
}

export function detectSourceRigProfile(skeleton: SourceSkeleton): SourceRigProfile | null {
  const find = sourceIndexLookup(skeleton);
  for (const profile of SOURCE_PROFILES) {
    if (profile.marker && find(profile.marker) === undefined) continue;
    if (find(profile.hips) !== undefined && find(profile.leftThigh) !== undefined && find(profile.rightThigh) !== undefined) {
      return profile;
    }
  }
  return null;
}

function sourceBoneForCanonical(profile: SourceRigProfile, canonicalName: string): string | undefined {
  const direct = profile.bones[canonicalName];
  if (direct) return direct;
  // Finger bones: Thumb_01_L -> thumb_01_l / LeftHandThumb1
  const m = /^(\w+)_0(\d)_([LR])$/.exec(canonicalName);
  if (m) {
    const digit = CANONICAL_DIGITS.indexOf(m[1] as typeof CANONICAL_DIGITS[number]);
    if (digit >= 0) return profile.finger(digit, Number(m[2]), m[3] as 'L' | 'R');
  }
  return undefined;
}

/** Canonical primary-child bone used to define each bone's direction. */
const CANONICAL_CHILD: Record<string, string> = {
  Hips: 'Spine', Spine: 'Chest', Chest: 'Neck', Neck: 'Head',
  Shoulder_L: 'UpperArm_L', UpperArm_L: 'Forearm_L', Forearm_L: 'Hand_L', Hand_L: 'Middle_01_L',
  Shoulder_R: 'UpperArm_R', UpperArm_R: 'Forearm_R', Forearm_R: 'Hand_R', Hand_R: 'Middle_01_R',
  Thigh_L: 'Shin_L', Shin_L: 'Foot_L',
  Thigh_R: 'Shin_R', Shin_R: 'Foot_R',
};

type SecondaryRole = 'hinge' | 'forward' | 'projectedForward';

/**
 * Bones retargeted by pure world-space rest-delta transfer (Ft = identity):
 * at the source rest pose they stay exactly at the canonical rest. Their
 * "bone vectors" (pelvis->spine_01, clavicle->upperarm, ankle->ball) mean
 * different things on every rig, so matching directions tilted the pelvis
 * 25-45 deg, zig-zagged the spine, shrugged the clavicles and pitched the
 * feet. Every supported source rests upright with level clavicles and flat
 * feet, so the delta from rest is the anatomically meaningful quantity.
 * Arms/legs/fingers keep direction alignment (T-pose vs arms-down rest).
 */
const REST_DELTA_BONES = new Set([
  'Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Shoulder_L', 'Shoulder_R', 'Foot_L', 'Foot_R',
]);

function secondaryRoleFor(canonicalName: string): SecondaryRole {
  if (canonicalName.startsWith('Shoulder')) return 'projectedForward';
  if (['Hips', 'Spine', 'Chest', 'Neck', 'Head'].includes(canonicalName)) return 'forward';
  return 'hinge';
}

const WORLD_FORWARD = new THREE.Vector3(0, 0, 1);
const WORLD_RIGHT = new THREE.Vector3(1, 0, 0);

function orthonormalSecondary(preferred: THREE.Vector3, primary: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
  const s = preferred.clone().addScaledVector(primary, -preferred.dot(primary));
  if (s.lengthSq() < 1e-8) {
    s.copy(fallback).addScaledVector(primary, -fallback.dot(primary));
  }
  if (s.lengthSq() < 1e-8) s.set(1, 0, 0).addScaledVector(primary, -primary.x);
  return s.normalize();
}

/**
 * Rest-alignment frame Ft satisfying Ft * ot = ds0 and Ft * st = hs0:
 * Ft = M_world * M_local^-1 with columns [secondary, primary, secondary x primary]
 * in local (canonical) and world (source-rest) coordinates respectively.
 */
function restAlignmentFrame(
  secondaryLocal: THREE.Vector3,
  primaryLocal: THREE.Vector3,
  secondaryWorld: THREE.Vector3,
  primaryWorld: THREE.Vector3,
): THREE.Quaternion {
  const pLocal = primaryLocal.clone().normalize();
  const sLocal = orthonormalSecondary(secondaryLocal, pLocal, WORLD_RIGHT);
  const tLocal = new THREE.Vector3().crossVectors(sLocal, pLocal);
  const mLocal = new THREE.Matrix4().makeBasis(sLocal, pLocal, tLocal);
  const pWorld = primaryWorld.clone().normalize();
  const sWorld = orthonormalSecondary(secondaryWorld, pWorld, WORLD_RIGHT);
  const tWorld = new THREE.Vector3().crossVectors(sWorld, pWorld);
  const mWorld = new THREE.Matrix4().makeBasis(sWorld, pWorld, tWorld);
  const ft = mWorld.multiply(mLocal.transpose());
  return new THREE.Quaternion().setFromRotationMatrix(ft);
}

interface RetargetEntry {
  bone: THREE.Bone;
  sourceIndex: number;
  alignment: THREE.Quaternion; // K_B
}

export interface RetargetContext {
  entries: RetargetEntry[];
  /** Canonical rest world position per entry bone (for direction/thumb rules). */
  restWorldByBone: Map<THREE.Bone, THREE.Vector3>;
  hipsRestLocal: THREE.Vector3;
  sourcePelvisRestY: number;
  /** Rest ankle height (min of both feet) used by grounded lift. */
  restAnkleY: number;
  signature: string;
  /** Yaw applied to the source so it faces +Z with its left side on +X. */
  facing: THREE.Quaternion;
  /** Source hips/pelvis bone index (-1 when absent). */
  sourceHipsIndex: number;
}

function canonicalRestWorldPositions(rig: HumanoidRig, metrics: BodyMetrics): Map<THREE.Bone, THREE.Vector3> {
  // Canonical rest locals are identity rotations; rest world pos = sum of
  // local offsets up the chain. Prefer rig.restPositions (style placements);
  // fall back to live bone.position (proportions pass) with hips from metrics.
  const localOf = (bone: THREE.Bone): THREE.Vector3 => {
    const stored = rig.restPositions.get(bone);
    if (stored) return stored;
    if (bone === rig.hips) return new THREE.Vector3(0, metrics.hipY, 0);
    return bone.position;
  };
  const worlds = new Map<THREE.Bone, THREE.Vector3>();
  const compute = (bone: THREE.Bone): THREE.Vector3 => {
    const hit = worlds.get(bone);
    if (hit) return hit;
    const parent = bone.parent instanceof THREE.Bone ? bone.parent : null;
    const base = parent ? compute(parent) : new THREE.Vector3();
    const world = base.clone().add(localOf(bone));
    worlds.set(bone, world);
    return world;
  };
  rig.allBones.forEach(compute);
  return worlds;
}

function fingerChildName(canonicalName: string): string | undefined {
  const m = /^(\w+)_0(\d)_([LR])$/.exec(canonicalName);
  if (!m) return undefined;
  const seg = Number(m[2]);
  return seg < 3 ? `${m[1]}_0${seg + 1}_${m[3]}` : undefined;
}

function sourceChildName(profile: SourceRigProfile, canonicalName: string, sourceName: string): string | undefined {
  const direct = profile.children[sourceName];
  if (direct) return direct;
  const m = /^(\w+)_0(\d)_([LR])$/.exec(canonicalName);
  if (m) {
    const digit = CANONICAL_DIGITS.indexOf(m[1] as typeof CANONICAL_DIGITS[number]);
    // Mixamo carries a 4th (end) segment, UE packs stop at 03.
    if (digit >= 0) return profile.finger(digit, Number(m[2]) + 1, m[3] as 'L' | 'R');
  }
  return undefined;
}

/**
 * Yaw that turns the source so it faces +Z with its left side on +X (the
 * canonical convention). UAL packs already do; Mixamo exports often face -Z.
 */
function sourceFacingCorrection(skeleton: SourceSkeleton, profile: SourceRigProfile): THREE.Quaternion {
  const find = sourceIndexLookup(skeleton);
  const l = find(profile.leftThigh);
  const r = find(profile.rightThigh);
  if (l === undefined || r === undefined) return new THREE.Quaternion();
  const left = skeleton.restWorldPositions[l].clone().sub(skeleton.restWorldPositions[r]);
  left.y = 0;
  if (left.lengthSq() < 1e-10) return new THREE.Quaternion();
  left.normalize();
  // Rotation about +Y taking `left` onto +X.
  const angle = Math.atan2(left.z, left.x);
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
}

export function buildRetargetContext(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  skeleton: SourceSkeleton,
): RetargetContext {
  const restWorld = canonicalRestWorldPositions(rig, metrics);
  const boneByName = new Map(rig.allBones.map((b) => [b.name, b]));
  const entries: RetargetEntry[] = [];
  const profile = detectSourceRigProfile(skeleton) ?? UE_PROFILE;
  const find = sourceIndexLookup(skeleton);
  const facing = sourceFacingCorrection(skeleton, profile);
  // Source rest pose seen through the facing correction.
  const srcRestPositions = skeleton.restWorldPositions.map((p) => p.clone().applyQuaternion(facing));

  for (const bone of rig.allBones) {
    const sourceName = sourceBoneForCanonical(profile, bone.name);
    if (!sourceName) continue;
    const sourceIndex = find(sourceName);
    if (sourceIndex === undefined) continue;

    const boneRestWorld = restWorld.get(bone)!;
    // Target primary direction (bone local space; rest locals are identity).
    let ot: THREE.Vector3;
    const childName = CANONICAL_CHILD[bone.name] ?? fingerChildName(bone.name);
    const childBone = childName ? boneByName.get(childName) : undefined;
    if (childBone && restWorld.get(childBone)) {
      ot = restWorld.get(childBone)!.clone().sub(boneRestWorld);
    } else if (bone.name === 'Head') {
      ot = new THREE.Vector3(0, 1, 0);
    } else if (bone.name.startsWith('Foot')) {
      ot = new THREE.Vector3(0, 0, 1);
    } else {
      // Terminal finger segment: direction continues the parent segment.
      const parentBone = bone.parent instanceof THREE.Bone ? bone.parent : null;
      const parentWorld = parentBone ? restWorld.get(parentBone) : undefined;
      if (!parentWorld) continue;
      ot = boneRestWorld.clone().sub(parentWorld);
    }
    if (ot.lengthSq() < 1e-10) continue;
    ot.normalize();

    // Source rest primary direction in world.
    const srcRestPos = srcRestPositions[sourceIndex];
    let ds0: THREE.Vector3;
    const srcChild = sourceChildName(profile, bone.name, sourceName);
    const srcChildIndex = srcChild !== undefined ? find(srcChild) : undefined;
    const neckIdx = find(profile.neck);
    if (srcChildIndex !== undefined) {
      ds0 = srcRestPositions[srcChildIndex].clone().sub(srcRestPos);
    } else if (bone.name === 'Head' && neckIdx !== undefined) {
      ds0 = srcRestPos.clone().sub(srcRestPositions[neckIdx]);
    } else {
      // Terminal finger segment: continue previous segment direction.
      const srcParent = skeleton.bones[sourceIndex].parentIndex;
      if (srcParent < 0) continue;
      ds0 = srcRestPos.clone().sub(srcRestPositions[srcParent]);
    }
    if (ds0.lengthSq() < 1e-10) continue;
    ds0.normalize();

    // Canonical secondary (hinge / twist reference) in bone local space.
    let st: THREE.Vector3;
    const role = secondaryRoleFor(bone.name);
    if (bone.name.startsWith('Thumb') || bone.name.startsWith('Index') || bone.name.startsWith('Middle')
      || bone.name.startsWith('Ring') || bone.name.startsWith('Pinky')) {
      const fingerStart = rig.allBones.length - rig.fingerAxes.length;
      const axisIndex = rig.allBones.indexOf(bone) - fingerStart;
      st = axisIndex >= 0 && rig.fingerAxes[axisIndex] && rig.fingerAxes[axisIndex].lengthSq() > 1e-8
        ? rig.fingerAxes[axisIndex].clone().normalize()
        : new THREE.Vector3(1, 0, 0);
    } else if (role === 'hinge') {
      st = new THREE.Vector3(1, 0, 0);
    } else {
      st = new THREE.Vector3(0, 0, 1);
    }

    // Source-rest world secondary direction (anatomical).
    let hsPreferred: THREE.Vector3;
    if (role === 'hinge') {
      hsPreferred = new THREE.Vector3().crossVectors(WORLD_FORWARD, ds0);
    } else if (role === 'forward') {
      hsPreferred = new THREE.Vector3().crossVectors(WORLD_RIGHT, ds0);
    } else {
      hsPreferred = WORLD_FORWARD.clone();
    }
    const hs0 = orthonormalSecondary(hsPreferred, ds0, WORLD_RIGHT);

    const sourceRestQuat = facing.clone().multiply(skeleton.restWorldQuaternions[sourceIndex]);
    const targetRestFrame = REST_DELTA_BONES.has(bone.name)
      ? new THREE.Quaternion()
      : restAlignmentFrame(st, ot, hs0, ds0);
    const alignment = sourceRestQuat.clone().invert().multiply(targetRestFrame);
    entries.push({ bone, sourceIndex, alignment });
  }

  const hipsRestLocal = rig.restPositions.get(rig.hips)?.clone() ?? new THREE.Vector3(0, metrics.hipY, 0);
  const pelvisIdx = find(profile.hips);
  const sourcePelvisRestY = pelvisIdx !== undefined ? srcRestPositions[pelvisIdx].y : 1;
  const footL = restWorld.get(rig.footL);
  const footR = restWorld.get(rig.footR);
  const restAnkleY = Math.min(footL?.y ?? 0, footR?.y ?? 0);
  const elbow = restWorld.get(rig.forearmL);
  const knee = restWorld.get(rig.shinL);
  const signature = [
    hipsRestLocal.y.toFixed(4), elbow?.y.toFixed(4) ?? '', knee?.y.toFixed(4) ?? '',
    (footL?.y ?? 0).toFixed(4),
  ].join('|');

  return {
    entries, restWorldByBone: restWorld, hipsRestLocal, sourcePelvisRestY, restAnkleY, signature,
    facing, sourceHipsIndex: pelvisIdx ?? -1,
  };
}

// K_B = Qs0^-1 * Ft satisfies Qt_world * ot = Qs_world * os for every t
// (module docstring): bone directions and hinge planes transfer exactly.

const contextCache = new WeakMap<object, Map<string, RetargetContext>>();

export function getRetargetContext(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  pack: ParsedPack,
): RetargetContext {
  let byPack = contextCache.get(rig);
  if (!byPack) {
    byPack = new Map();
    contextCache.set(rig, byPack);
  }
  const fresh = buildRetargetContext(rig, metrics, pack.skeleton);
  const cached = byPack.get(pack.file);
  if (cached && cached.signature === fresh.signature) return cached;
  byPack.set(pack.file, fresh);
  return fresh;
}

export interface EvaluateCinevvaOptions {
  /** 'in-place' (default for preview): horizontal root delta removed. */
  rootMotion?: 'in-place' | 'full';
  /** Override looping (default: clip metadata). */
  loop?: boolean;
}

function ensureScratch(skeleton: SourceSkeleton): { pos: THREE.Vector3[]; quat: THREE.Quaternion[] } {
  return {
    pos: skeleton.bones.map(() => new THREE.Vector3()),
    quat: skeleton.bones.map(() => new THREE.Quaternion()),
  };
}

const scratchBySkeleton = new WeakMap<SourceSkeleton, { pos: THREE.Vector3[]; quat: THREE.Quaternion[] }>();

/**
 * Evaluates a loaded Cinevva clip onto the canonical rig at `time` (seconds).
 * Fully overwrites bone rotations and hips position; caller applies grip etc.
 */
export function evaluateLoadedCinevvaClipOnRig(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  loaded: LoadedCinevvaClip,
  time: number,
  options: EvaluateCinevvaOptions = {},
): void {
  const { info, clip, pack } = loaded;
  const ctx = getRetargetContext(rig, metrics, pack);
  const loop = options.loop ?? info.loop;
  const t = wrapClipTime(clip, loop, time);

  let scratch = scratchBySkeleton.get(pack.skeleton);
  if (!scratch) {
    scratch = ensureScratch(pack.skeleton);
    scratchBySkeleton.set(pack.skeleton, scratch);
  }
  sampleSourceClip(pack.skeleton, clip, t, scratch.pos, scratch.quat);

  // Canonical bone rotations must keep any rest local offsets (identity for
  // this rig by construction); retarget operates on world orientations.
  const worldByBone = new Map<THREE.Bone, THREE.Quaternion>();
  for (const entry of ctx.entries) {
    const targetWorld = ctx.facing.clone().multiply(scratch.quat[entry.sourceIndex]).multiply(entry.alignment);
    const parent = entry.bone.parent instanceof THREE.Bone ? entry.bone.parent : null;
    const parentWorld = parent ? worldByBone.get(parent) : undefined;
    const local = parentWorld ? parentWorld.clone().invert().multiply(targetWorld) : targetWorld;
    entry.bone.quaternion.copy(local.normalize());
    worldByBone.set(entry.bone, targetWorld);
  }
  // Bones without a source counterpart (none expected) reset to identity.
  for (const bone of rig.allBones) {
    if (!ctx.entries.some((e) => e.bone === bone)) bone.quaternion.identity();
  }

  // Hips translation: scaled pelvis delta keeps every height grounded.
  const pelvisIdx = ctx.sourceHipsIndex;
  const ratio = ctx.sourcePelvisRestY > 1e-6 ? ctx.hipsRestLocal.y / ctx.sourcePelvisRestY : 1;
  const fullRoot = (options.rootMotion ?? 'in-place') === 'full';
  const delta = pelvisIdx >= 0
    ? scratch.pos[pelvisIdx].clone().sub(pack.skeleton.restWorldPositions[pelvisIdx]).applyQuaternion(ctx.facing).multiplyScalar(ratio)
    : new THREE.Vector3();
  rig.hips.position.set(
    ctx.hipsRestLocal.x + (fullRoot ? delta.x : 0),
    ctx.hipsRestLocal.y + delta.y,
    ctx.hipsRestLocal.z + (fullRoot ? delta.z : 0),
  );

  rig.root.updateMatrixWorld(true);
  if (info.kind === 'pose') {
    // Static poses carry no reliable root height (many float or sink once the
    // pelvis delta is rescaled): rest the lowest contact point on the floor,
    // moving the body down as well as up.
    const shift = poseFloorShift(rig, ctx.restAnkleY);
    if (Math.abs(shift) > 1e-5) {
      rig.hips.position.y += shift;
      rig.root.updateMatrixWorld(true);
    }
  } else if (info.grounded) {
    const minAnkleY = Math.min(rig.footL.getWorldPosition(new THREE.Vector3()).y, rig.footR.getWorldPosition(new THREE.Vector3()).y);
    const lift = THREE.MathUtils.clamp(ctx.restAnkleY - minAnkleY, 0, 0.25);
    if (lift > 1e-5) {
      rig.hips.position.y += lift;
      rig.root.updateMatrixWorld(true);
    }
  }
}

/**
 * Vertical shift that puts a static pose's lowest contact on the floor. Each
 * contact joint carries the height it sits at when touching the ground (ankle
 * at its rest height, a kneeling knee, a seated pelvis, a planted hand).
 */
export function poseFloorShift(rig: HumanoidRig, restAnkleY: number): number {
  const rootY = rig.root.getWorldPosition(new THREE.Vector3()).y;
  const contacts: Array<[THREE.Bone, number]> = [
    [rig.footL, restAnkleY],
    [rig.footR, restAnkleY],
    [rig.shinL, restAnkleY * 0.55],
    [rig.shinR, restAnkleY * 0.55],
    [rig.hips, restAnkleY * 1.3],
    [rig.handL, restAnkleY * 0.35],
    [rig.handR, restAnkleY * 0.35],
    [rig.head, restAnkleY * 1.1],
  ];
  const p = new THREE.Vector3();
  let shift = Infinity;
  for (const [bone, contactY] of contacts) {
    const y = bone.getWorldPosition(p).y - rootY;
    shift = Math.min(shift, y - contactY);
  }
  return Number.isFinite(shift) ? THREE.MathUtils.clamp(-shift, -0.6, 0.6) : 0;
}

/**
 * Synchronous evaluator used by evaluateRigPose when RigPoseOptions carries an
 * externalClipId. Returns false (no-op) when the clip is not loaded yet, so
 * built-in procedural evaluation remains the fallback.
 */
export function evaluateExternalClipOnRig(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  externalClipId: string,
  time: number,
  options: EvaluateCinevvaOptions = {},
): boolean {
  const loaded = getLoadedCinevvaClip(externalClipId);
  if (!loaded) return false;
  // Reset rotations first so untouched bones (e.g. fingers without tracks in a
  // pose clip) start from identity, matching rest-basis assumptions.
  for (const bone of rig.allBones) bone.quaternion.identity();
  evaluateLoadedCinevvaClipOnRig(rig, metrics, loaded, time, options);
  return true;
}

export function createRetargetedExportClip(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  loaded: LoadedCinevvaClip,
  options: EvaluateCinevvaOptions & { fps?: number } = {},
): THREE.AnimationClip {
  const { info, clip } = loaded;
  const fps = options.fps ?? 30;
  const duration = Math.max(clip.duration, 1 / fps);
  const rootMotion: 'in-place' | 'full' = options.rootMotion ?? (info.rootMotion ? 'full' : 'in-place');
  const steps = Math.min(600, Math.max(2, Math.round(duration * fps)));

  // Export roll helpers too, so engines that play the clip keep the twist spread.
  const animated = rig.skeleton.bones;
  const savedPos = animated.map((b) => b.position.clone());
  const savedQuat = animated.map((b) => b.quaternion.clone());

  const times: number[] = [];
  const hipsValues: number[] = [];
  const trackValues = new Map<THREE.Bone, number[]>();
  animated.forEach((b) => trackValues.set(b, []));

  try {
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * duration;
      times.push(t);
      evaluateLoadedCinevvaClipOnRig(rig, metrics, loaded, t, { rootMotion, loop: options.loop ?? false });
      updateRigTwist(rig, false);
      hipsValues.push(rig.hips.position.x, rig.hips.position.y, rig.hips.position.z);
      for (const bone of animated) {
        const values = trackValues.get(bone)!;
        const q = bone.quaternion;
        const prev = values.length - 4;
        if (prev >= 0 && q.x * values[prev] + q.y * values[prev + 1] + q.z * values[prev + 2] + q.w * values[prev + 3] < 0) {
          values.push(-q.x, -q.y, -q.z, -q.w);
        } else {
          values.push(q.x, q.y, q.z, q.w);
        }
      }
    }
  } finally {
    animated.forEach((bone, i) => {
      bone.position.copy(savedPos[i]);
      bone.quaternion.copy(savedQuat[i]);
    });
    rig.root.updateMatrixWorld(true);
  }

  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack(`${rig.hips.name}.position`, times, hipsValues),
  ];
  for (const bone of animated) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, trackValues.get(bone)!));
  }
  return new THREE.AnimationClip(info.label || info.source, duration, tracks);
}

/** Convenience: resolve info + evaluate by id (throws if not loaded/unknown). */
export function evaluateCinevvaClipOnRig(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  clipId: string,
  time: number,
  options: EvaluateCinevvaOptions = {},
): void {
  const loaded = getLoadedCinevvaClip(clipId);
  if (!loaded) {
    const info = getCinevvaClipInfo(clipId);
    throw new Error(info
      ? `cinevva clip '${clipId}' is not loaded (pack ${info.pack}); call loadCinevvaClip first`
      : `unknown cinevva clip id '${clipId}'`);
  }
  evaluateLoadedCinevvaClipOnRig(rig, metrics, loaded, time, options);
}

export type { ParsedClip };
