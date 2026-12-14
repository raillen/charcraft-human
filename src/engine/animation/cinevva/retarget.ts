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
 */

const SOURCE_BONE_BY_CANONICAL: Record<string, string> = {
  Hips: 'pelvis',
  Spine: 'spine_01',
  Chest: 'spine_03',
  Neck: 'neck_01',
  Head: 'Head',
  Shoulder_L: 'clavicle_l',
  UpperArm_L: 'upperarm_l',
  Forearm_L: 'lowerarm_l',
  Hand_L: 'hand_l',
  Shoulder_R: 'clavicle_r',
  UpperArm_R: 'upperarm_r',
  Forearm_R: 'lowerarm_r',
  Hand_R: 'hand_r',
  Thigh_L: 'thigh_l',
  Shin_L: 'calf_l',
  Foot_L: 'foot_l',
  Thigh_R: 'thigh_r',
  Shin_R: 'calf_r',
  Foot_R: 'foot_r',
};

const SOURCE_DIGITS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const CANONICAL_DIGITS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;

function sourceBoneForCanonical(canonicalName: string): string | undefined {
  const direct = SOURCE_BONE_BY_CANONICAL[canonicalName];
  if (direct) return direct;
  // Finger bones: Thumb_01_L -> thumb_01_l
  const m = /^(\w+)_0(\d)_([LR])$/.exec(canonicalName);
  if (m) {
    const digit = SOURCE_DIGITS[CANONICAL_DIGITS.indexOf(m[1] as typeof CANONICAL_DIGITS[number])];
    if (digit) return `${digit}_0${m[2]}_${m[3].toLowerCase()}`;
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

/** Source primary-child bone for the direction definition. */
const SOURCE_CHILD: Record<string, string> = {
  pelvis: 'spine_01', spine_01: 'spine_02', spine_03: 'neck_01', neck_01: 'Head',
  clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', hand_l: 'middle_01_l',
  clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', hand_r: 'middle_01_r',
  thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l',
  thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r',
};

type SecondaryRole = 'hinge' | 'forward' | 'projectedForward';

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

function sourceChildName(sourceName: string): string | undefined {
  const direct = SOURCE_CHILD[sourceName];
  if (direct) return direct;
  const m = /^(\w+)_0(\d)_([lr])$/.exec(sourceName);
  if (m) return `${m[1]}_0${Number(m[2]) + 1}_${m[3]}`;
  return undefined;
}

export function buildRetargetContext(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  skeleton: SourceSkeleton,
): RetargetContext {
  const restWorld = canonicalRestWorldPositions(rig, metrics);
  const boneByName = new Map(rig.allBones.map((b) => [b.name, b]));
  const entries: RetargetEntry[] = [];

  for (const bone of rig.allBones) {
    const sourceName = sourceBoneForCanonical(bone.name);
    if (!sourceName) continue;
    const sourceIndex = skeleton.indexByName.get(sourceName);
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
    const srcRestPos = skeleton.restWorldPositions[sourceIndex];
    let ds0: THREE.Vector3;
    const srcChild = sourceChildName(sourceName);
    const srcChildIndex = srcChild !== undefined ? skeleton.indexByName.get(srcChild) : undefined;
    if (srcChildIndex !== undefined) {
      ds0 = skeleton.restWorldPositions[srcChildIndex].clone().sub(srcRestPos);
    } else if (sourceName === 'Head') {
      const neckIdx = skeleton.indexByName.get('neck_01')!;
      ds0 = srcRestPos.clone().sub(skeleton.restWorldPositions[neckIdx]);
    } else {
      // Terminal finger segment: continue previous segment direction.
      const srcParent = skeleton.bones[sourceIndex].parentIndex;
      if (srcParent < 0) continue;
      ds0 = srcRestPos.clone().sub(skeleton.restWorldPositions[srcParent]);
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

    const sourceRestQuat = skeleton.restWorldQuaternions[sourceIndex];
    const targetRestFrame = restAlignmentFrame(st, ot, hs0, ds0);
    const alignment = sourceRestQuat.clone().invert().multiply(targetRestFrame);
    entries.push({ bone, sourceIndex, alignment });
  }

  const hipsRestLocal = rig.restPositions.get(rig.hips)?.clone() ?? new THREE.Vector3(0, metrics.hipY, 0);
  const pelvisIdx = skeleton.indexByName.get('pelvis');
  const sourcePelvisRestY = pelvisIdx !== undefined ? skeleton.restWorldPositions[pelvisIdx].y : 1;
  const footL = restWorld.get(rig.footL);
  const footR = restWorld.get(rig.footR);
  const restAnkleY = Math.min(footL?.y ?? 0, footR?.y ?? 0);
  const elbow = restWorld.get(rig.forearmL);
  const knee = restWorld.get(rig.shinL);
  const signature = [
    hipsRestLocal.y.toFixed(4), elbow?.y.toFixed(4) ?? '', knee?.y.toFixed(4) ?? '',
    (footL?.y ?? 0).toFixed(4),
  ].join('|');

  return { entries, restWorldByBone: restWorld, hipsRestLocal, sourcePelvisRestY, restAnkleY, signature };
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
    const targetWorld = scratch.quat[entry.sourceIndex].clone().multiply(entry.alignment);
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
  const pelvisIdx = pack.skeleton.indexByName.get('pelvis');
  const pelvisNow = pelvisIdx !== undefined ? scratch.pos[pelvisIdx] : null;
  const ratio = ctx.sourcePelvisRestY > 1e-6 ? ctx.hipsRestLocal.y / ctx.sourcePelvisRestY : 1;
  const fullRoot = (options.rootMotion ?? 'in-place') === 'full';
  rig.hips.position.set(
    ctx.hipsRestLocal.x + (fullRoot && pelvisNow ? (pelvisNow.x - pack.skeleton.restWorldPositions[pelvisIdx!].x) * ratio : 0),
    ctx.hipsRestLocal.y + (pelvisNow ? (pelvisNow.y - ctx.sourcePelvisRestY) * ratio : 0),
    ctx.hipsRestLocal.z + (fullRoot && pelvisNow ? (pelvisNow.z - pack.skeleton.restWorldPositions[pelvisIdx!].z) * ratio : 0),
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
