import * as THREE from 'three';
import {
  AnimationCheckState,
  AnimationId,
  CharacterConfig,
  CreatureParams,
  CustomJointOverrides,
  PoseId,
  PostureType,
} from '../types/character';
import { DEFAULT_CREATURE_PARAMS, isLevel2ContinuousBody } from './creature/creatureConfig';
import { applyCreatureProceduralPose } from './creature/creatureMotion';
import { FINGERS, FINGER_SEGMENTS, getFingerLayout } from './anatomy/fingers';
import { PoseCollisionSettings, resolvePoseCollisions } from './anatomy/poseCollision';
import { DEFAULT_CUSTOM_JOINTS } from '../core/catalog';
import type { BodyMetrics } from './anatomy/bodyMetrics';
import { getLoadedCinevvaClip } from './animation/cinevva/loader';
import { createRetargetedExportClip, evaluateExternalClipOnRig } from './animation/cinevva/retarget';
import { registerRollParents, updateRigTwist } from './rigTwist';
import {
  DEFAULT_PROCEDURAL_IK_SETTINGS,
  applyAnimationRegionMask,
  evaluateAnimationCheckCalibration,
  evaluateProceduralAnimation,
  getProceduralClipMeta,
  isAnimationCheckActive,
} from './animation/procedural';
export { bindTwistBonesToParents, topFourInfluences, twistAngleAbout, updateRigTwist } from './rigTwist';

export type { BodyMetrics, BodyLandmarks } from './anatomy/bodyMetrics';
export { computeBodyMetrics, computeBodyLandmarks } from './anatomy/bodyMetrics';

export interface HumanoidRig {
  root: THREE.Group;
  hips: THREE.Bone;
  spine: THREE.Bone;
  chest: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  shoulderL: THREE.Bone;
  upperArmL: THREE.Bone;
  forearmL: THREE.Bone;
  handL: THREE.Bone;
  shoulderR: THREE.Bone;
  upperArmR: THREE.Bone;
  forearmR: THREE.Bone;
  handR: THREE.Bone;
  thighL: THREE.Bone;
  shinL: THREE.Bone;
  footL: THREE.Bone;
  thighR: THREE.Bone;
  shinR: THREE.Bone;
  footR: THREE.Bone;
  allBones: THREE.Bone[];
  fingerAxes: THREE.Vector3[];
  /** Source-rig inverse bind matrices for meshes retargeted onto canonical rest. */
  bindInverses: Map<THREE.Bone, THREE.Matrix4>;
  /** Canonical local offsets; animated hips retain the style's horizontal placement. */
  restPositions: Map<THREE.Bone, THREE.Vector3>;
  skeleton: THREE.Skeleton;
  skeletonHelper: THREE.SkeletonHelper;
  /**
   * Roll helper bones (skinning only). They live in `skeleton.bones` after the
   * canonical `allBones` (so the fingers-last invariant of `allBones` holds) and
   * are driven every frame by {@link updateRigTwist} from the primary bones.
   */
  twist: RigTwistBone[];
  /**
   * Optional creature tail chain mounted under `hips` (kept separate from `allBones`
   * and `skeleton.bones` so finger slices & twist bone indices stay untouched).
   */
  tailMount: THREE.Group;
  tailBones: THREE.Bone[];
  tailRestPositions: Map<THREE.Bone, THREE.Vector3>;
  creatureProfile: CreatureParams;
}

/**
 * A roll helper that spreads a limb's twist over the mesh. Its local rotation is
 * `factor` × the twist of `driver` about the rest direction of `axisChild`, so a
 * 90° forearm pronation no longer collapses the wrist/elbow into a candy wrapper.
 */
export interface RigTwistBone {
  bone: THREE.Bone;
  parent: THREE.Bone;
  driver: THREE.Bone;
  axisChild: THREE.Bone;
  factor: number;
}

export interface RigPoseSnapshot {
  hipsPosition: THREE.Vector3;
  rotations: THREE.Euler[];
  tailRotations?: THREE.Euler[];
}

const DEG = Math.PI / 180;
const IDENTITY = new THREE.Quaternion();

export function createHumanoidRig(): HumanoidRig {
  const root = new THREE.Group();
  root.name = 'CharacterRoot';

  const makeBone = (name: string) => {
    const b = new THREE.Bone();
    b.name = name;
    return b;
  };

  const hips = makeBone('Hips');
  const spine = makeBone('Spine');
  const chest = makeBone('Chest');
  const neck = makeBone('Neck');
  const head = makeBone('Head');

  const shoulderL = makeBone('Shoulder_L');
  const upperArmL = makeBone('UpperArm_L');
  const forearmL = makeBone('Forearm_L');
  const handL = makeBone('Hand_L');

  const shoulderR = makeBone('Shoulder_R');
  const upperArmR = makeBone('UpperArm_R');
  const forearmR = makeBone('Forearm_R');
  const handR = makeBone('Hand_R');

  const thighL = makeBone('Thigh_L');
  const shinL = makeBone('Shin_L');
  const footL = makeBone('Foot_L');

  const thighR = makeBone('Thigh_R');
  const shinR = makeBone('Shin_R');
  const footR = makeBone('Foot_R');

  root.add(hips);
  hips.add(spine);
  spine.add(chest);
  chest.add(neck);
  neck.add(head);

  chest.add(shoulderL);
  shoulderL.add(upperArmL);
  upperArmL.add(forearmL);
  forearmL.add(handL);

  chest.add(shoulderR);
  shoulderR.add(upperArmR);
  upperArmR.add(forearmR);
  forearmR.add(handR);

  hips.add(thighL);
  thighL.add(shinL);
  shinL.add(footL);

  hips.add(thighR);
  thighR.add(shinR);
  shinR.add(footR);

  const allBones = [
    hips,
    spine,
    chest,
    neck,
    head,
    shoulderL,
    upperArmL,
    forearmL,
    handL,
    shoulderR,
    upperArmR,
    forearmR,
    handR,
    thighL,
    shinL,
    footL,
    thighR,
    shinR,
    footR,
  ];

  const fingerAxes: THREE.Vector3[] = [];
  for (const [hand, suffix] of [[handL, 'L'], [handR, 'R']] as const) {
    for (const { name } of FINGERS) {
      let parent = hand;
      for (const [segment] of FINGER_SEGMENTS.entries()) {
        const joint = makeBone(`${name}_0${segment + 1}_${suffix}`);
        parent.add(joint);
        allBones.push(joint);
        fingerAxes.push(new THREE.Vector3());
        parent = joint;
      }
    }
  }

  const twist: RigTwistBone[] = [];
  const addTwist = (name: string, parent: THREE.Bone, driver: THREE.Bone, axisChild: THREE.Bone, factor: number) => {
    const bone = makeBone(name);
    parent.add(bone);
    twist.push({ bone, parent, driver, axisChild, factor });
  };
  for (const [s, upper, fore, hand, shin, foot] of [
    ['L', upperArmL, forearmL, handL, shinL, footL],
    ['R', upperArmR, forearmR, handR, shinR, footR],
  ] as const) {
    // Proximal humerus keeps half the arm roll so the deltoid does not wring.
    addTwist(`UpperArmRoll_${s}`, upper, upper, fore, -0.5);
    // The elbow is a hinge: the forearm's own roll is mostly cancelled there...
    addTwist(`ElbowRoll_${s}`, fore, fore, hand, -0.6);
    // ...and the distal forearm takes half the wrist roll (radius/ulna pronation).
    addTwist(`WristRoll_${s}`, fore, hand, hand, 0.5);
    addTwist(`KneeRoll_${s}`, shin, shin, foot, -0.6);
  }

  const skeleton = new THREE.Skeleton([...allBones, ...twist.map((t) => t.bone)]);

  // Separate creature tail chain parented to hips so SkeletonUtils.clone includes it cleanly
  const tailMount = new THREE.Group();
  tailMount.name = 'CreatureTailMount';
  hips.add(tailMount);
  const tailBones: THREE.Bone[] = [];
  let tailParent: THREE.Object3D = tailMount;
  for (let i = 0; i < 7; i++) {
    const tb = makeBone(`Tail_0${i + 1}`);
    tailParent.add(tb);
    tailBones.push(tb);
    tailParent = tb;
  }

  const skeletonHelper = new THREE.SkeletonHelper(hips);
  skeletonHelper.visible = false;
  root.add(skeletonHelper);

  const rig: HumanoidRig = {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    shoulderL,
    upperArmL,
    forearmL,
    handL,
    shoulderR,
    upperArmR,
    forearmR,
    handR,
    thighL,
    shinL,
    footL,
    thighR,
    shinR,
    footR,
    allBones,
    fingerAxes,
    bindInverses: new Map(),
    restPositions: new Map(),
    skeleton,
    skeletonHelper,
    twist,
    tailMount,
    tailBones,
    tailRestPositions: new Map(),
    creatureProfile: { ...DEFAULT_CREATURE_PARAMS },
  };
  registerRollParents(rig);
  return rig;
}


/**
 * Updates bone rest offsets to match the current procedural body metrics so that
 * all attached meshes (body, clothes, hair, accessories) and SkinnedMeshes pivot at true anatomical joints.
 */
export function updateRigProportions(rig: HumanoidRig, m: BodyMetrics): void {
  rig.hips.position.set(0, m.hipY, 0);
  rig.spine.position.set(0, m.torsoHeight * 0.26, 0);
  rig.chest.position.set(0, m.torsoHeight * 0.5, 0);
  // Neck sits right inside the top trapezius collar (0.26 + 0.50 + 0.24 = 1.00 * torsoHeight)
  rig.neck.position.set(0, m.torsoHeight * 0.24, 0);
  rig.head.position.set(0, m.neckHeight, 0);

  // The clavicle starts near the upper chest, with the humeral pivot at its outer tip.
  const armAttachY = m.shoulderY - m.hipY - m.torsoHeight * 0.76;
  const clavicleY = m.voxel ? armAttachY : m.torsoHeight * 0.146;
  const clavicleX = m.shoulderX * (m.voxel ? 1 : 0.38);
  for (const [side, shoulder, upper, forearm, hand] of [
    [1, rig.shoulderL, rig.upperArmL, rig.forearmL, rig.handL],
    [-1, rig.shoulderR, rig.upperArmR, rig.forearmR, rig.handR],
  ] as const) {
    shoulder.position.set(side * clavicleX, clavicleY, 0);
    upper.position.set(side * (m.shoulderX - clavicleX), armAttachY - clavicleY, 0);
    forearm.position.set(0, -m.upperArmLen, 0);
    hand.position.set(0, -m.forearmLen, 0);
    const boneStart = rig.allBones.length - rig.fingerAxes.length;
    for (const finger of getFingerLayout(m, side)) {
      finger.indices.forEach((index, segment) => {
        const joint = rig.allBones[index];
        joint.position.copy(finger.joints[segment]);
        if (segment > 0) joint.position.sub(finger.joints[segment - 1]);
        rig.fingerAxes[index - boneStart].copy(finger.flexAxes[segment]);
      });
    }
  }

  // Hip sockets sit cleanly inside the pelvis saddle so thighs blend smoothly with hips
  rig.thighL.position.set(m.hipOffsetX, -0.01, 0);
  rig.shinL.position.set(0, -m.thighLen, 0);
  rig.footL.position.set(0, -m.shinLen, 0);

  rig.thighR.position.set(-m.hipOffsetX, -0.01, 0);
  rig.shinR.position.set(0, -m.thighLen, 0);
  rig.footR.position.set(0, -m.shinLen, 0);
}

export function captureRigPose(rig: HumanoidRig): RigPoseSnapshot {
  return {
    hipsPosition: rig.hips.position.clone(),
    rotations: rig.allBones.map((b) => b.rotation.clone()),
    tailRotations: rig.tailBones.map((b) => b.rotation.clone()),
  };
}

export function resetRigToRestPose(rig: HumanoidRig, m: BodyMetrics): void {
  for (const b of rig.allBones) b.quaternion.copy(IDENTITY);
  for (const b of rig.tailBones) b.quaternion.copy(IDENTITY);
  if (rig.restPositions.size === 0) {
    updateRigProportions(rig, m);
  } else {
    for (const [bone, position] of rig.restPositions) bone.position.copy(position);
  }
  for (const [bone, position] of rig.tailRestPositions) bone.position.copy(position);
  rig.root.updateMatrixWorld(true);
  if (rig.bindInverses.size === 0) rig.skeleton.calculateInverses();
}

export function restoreRigPose(rig: HumanoidRig, snapshot: RigPoseSnapshot): void {
  rig.hips.position.copy(snapshot.hipsPosition);
  for (let i = 0; i < rig.allBones.length; i++) {
    if (snapshot.rotations[i]) rig.allBones[i].rotation.copy(snapshot.rotations[i]);
  }
  if (snapshot.tailRotations) {
    for (let i = 0; i < rig.tailBones.length; i++) {
      if (snapshot.tailRotations[i]) rig.tailBones[i].rotation.copy(snapshot.tailRotations[i]);
    }
  }
  rig.root.updateMatrixWorld(true);
}

const GRIP_ROTATIONS = [
  [0.69, 0.34, 0.37],
  [0.79, 1.10, 0.61],
  [0.92, 1.15, 0.64],
  [0.98, 1.19, 0.66],
  [1.05, 1.23, 0.69],
] as const;

export function applyHandGrip(rig: HumanoidRig, left: number, right: number): void {
  const total = rig.fingerAxes.length;
  const perHand = total / 2;
  const start = rig.allBones.length - total;
  for (let i = 0; i < total; i++) {
    const bone = rig.allBones[start + i];
    const handIndex = i % perHand;
    const segment = handIndex % FINGER_SEGMENTS.length;
    const digit = Math.floor(handIndex / FINGER_SEGMENTS.length);
    const grip = THREE.MathUtils.clamp(i < perHand ? left : right, 0, 1);
    const amount = digit === 0
      ? THREE.MathUtils.smoothstep(grip, 0.10, 1)
      : segment === 0 ? grip : THREE.MathUtils.smoothstep(grip, 0.05, 0.97);
    bone.quaternion.setFromAxisAngle(rig.fingerAxes[i], amount * GRIP_ROTATIONS[digit][segment]);
  }
}

function resetBoneRotations(rig: HumanoidRig): void {
  for (const b of rig.allBones) {
    b.rotation.set(0, 0, 0);
  }
}

function applyPostureOffset(rig: HumanoidRig, posture: PostureType): void {
  if (posture === 'heroic') {
    rig.spine.rotation.x -= 0.06;
    rig.chest.rotation.x -= 0.05;
    rig.head.rotation.x += 0.04;
  } else if (posture === 'relaxed') {
    rig.spine.rotation.x += 0.05;
    rig.head.rotation.z += 0.03;
  } else if (posture === 'slouched') {
    rig.spine.rotation.x += 0.12;
    rig.chest.rotation.x += 0.08;
    rig.neck.rotation.x -= 0.08;
  }
}

/**
 * Applies a static pose onto the humanoid rig (animated poses are handled by the procedural IK engine).
 */
function evaluateStaticPose(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  pose: PoseId,
  posture: PostureType,
  customJoints: CustomJointOverrides,
  extraArmOutward = 0
): void {
  resetBoneRotations(rig);
  const restHips = rig.restPositions.get(rig.hips);
  const baseHipY = restHips?.y ?? metrics.hipY;
  rig.hips.position.set(restHips?.x ?? 0, baseHipY, restHips?.z ?? 0);

  // Static Poses
  if (pose === 'tpose') {
    rig.upperArmL.rotation.z = Math.PI / 2;
    rig.upperArmR.rotation.z = -Math.PI / 2;
    return;
  }

  if (pose === 'apose') {
    rig.upperArmL.rotation.z = 0.62;
    rig.upperArmR.rotation.z = -0.62;
    rig.thighL.rotation.z = 0.06;
    rig.thighR.rotation.z = -0.06;
    return;
  }

  applyPostureOffset(rig, posture);

  if (pose === 'neutral') {
    rig.shoulderL.rotation.z = -0.055;
    rig.shoulderR.rotation.z = 0.055;
    rig.upperArmL.rotation.z = 0.16 + extraArmOutward;
    rig.upperArmR.rotation.z = -0.16 - extraArmOutward;
    rig.upperArmL.rotation.x = 0.04;
    rig.upperArmR.rotation.x = 0.04;
    rig.forearmL.rotation.x = -0.14;
    rig.forearmR.rotation.x = -0.14;
    rig.thighL.rotation.z = 0.02;
    rig.thighR.rotation.z = -0.02;
  } else if (pose === 'heroic') {
    rig.hips.rotation.y = 0.14;
    rig.spine.rotation.y = -0.1;
    rig.spine.rotation.x -= 0.06;
    rig.head.rotation.y = -0.08;
    rig.upperArmL.rotation.z = 0.35;
    rig.upperArmR.rotation.z = -0.35;
    rig.forearmL.rotation.x = -0.42;
    rig.forearmR.rotation.x = -0.35;
    rig.thighL.rotation.z = 0.11;
    rig.thighR.rotation.z = -0.09;
    rig.thighL.rotation.x = -0.08;
    rig.thighR.rotation.x = 0.06;
  } else if (pose === 'relaxed') {
    rig.hips.rotation.z = 0.04;
    rig.spine.rotation.z = -0.05;
    rig.head.rotation.z = 0.07;
    rig.head.rotation.y = 0.1;
    rig.upperArmL.rotation.z = 0.14;
    rig.upperArmR.rotation.z = -0.22;
    rig.forearmL.rotation.x = -0.2;
    rig.forearmR.rotation.x = -0.32;
    rig.thighL.rotation.z = 0.06;
    rig.thighR.rotation.z = -0.04;
  } else if (pose === 'wave') {
    rig.spine.rotation.z = -0.05;
    rig.head.rotation.z = 0.08;
    rig.upperArmL.rotation.z = 0.18;
    rig.forearmL.rotation.x = -0.18;
    rig.upperArmR.rotation.z = -2.35;
    rig.upperArmR.rotation.x = -0.2;
    rig.forearmR.rotation.z = -0.45;
  } else if (pose === 'custom') {
    const applyJ = (bone: THREE.Bone, j: { x: number; y: number; z: number }) => {
      bone.rotation.set(j.x * DEG, j.y * DEG, j.z * DEG);
    };
    applyJ(rig.hips, customJoints.hips);
    applyJ(rig.spine, customJoints.spine);
    applyJ(rig.head, customJoints.head);
    applyJ(rig.upperArmL, customJoints.upperArmL);
    applyJ(rig.upperArmR, customJoints.upperArmR);
    applyJ(rig.forearmL, customJoints.forearmL);
    applyJ(rig.forearmR, customJoints.forearmR);
    applyJ(rig.thighL, customJoints.thighL);
    applyJ(rig.thighR, customJoints.thighR);
    applyJ(rig.shinL, customJoints.shinL);
    applyJ(rig.shinR, customJoints.shinR);
  }
}

export function getExtraArmOutward(config: CharacterConfig): number {
  if (config.rig.showBaseMesh) return 0;
  const skirt = ['skirt_short', 'skirt_long', 'dress_skirt'].includes(config.bottom.style);
  return (skirt ? 0.11 : 0) + (config.accessories.back === 'satchel' ? 0.05 : 0);
}

export interface RigPoseOptions {
  collision?: PoseCollisionSettings;
  gripLeft?: number;
  gripRight?: number;
  /**
   * Cinevva CC0 clip id (see engine/animation/cinevva). When the clip is
   * loaded, it fully drives the pose (built-in pose/animation args ignored)
   * at the `time` argument; otherwise evaluation falls back to built-ins.
   */
  externalClipId?: string;
  /** 'in-place' removes horizontal root travel (studio preview); 'full' keeps it. */
  externalRootMotion?: 'in-place' | 'full';
  /** Enables 2-bone analytical IK for procedural animations (default true). */
  ikEnabled?: boolean;
  /** Locks stance feet to rest ankle floor height during procedural animations (default true). */
  footLocking?: boolean;
  /** Bendy Spine / Ribbon Limb organic curve strength 0..1 (default 0.65). */
  bendyStrength?: number;
  /** Head/neck Look-At stabilization strength 0..1 (default 0.6). */
  lookAtStrength?: number;
  /** Optional active procedural animation id to also bake when exporting GLB/glTF clips. */
  activeAnimation?: AnimationId;
  /** Optional Animation & IK Check Area mask / calibration mode. */
  animationCheck?: AnimationCheckState;
}

export function evaluateRigPose(
  rig: HumanoidRig, metrics: BodyMetrics, pose: PoseId, animation: AnimationId, isPlaying: boolean,
  time: number, posture: PostureType, customJoints: CustomJointOverrides, extraArmOutward = 0,
  options: RigPoseOptions = {},
): void {
  const bendyStrength = options.bendyStrength ?? DEFAULT_PROCEDURAL_IK_SETTINGS.bendyStrength;

  const collisionSettings = options.collision ?? { enabled: true, clothing: false, margin: 0.012 };
  const check = options.animationCheck;
  const checkActive = isAnimationCheckActive(check);

  // Dedicated IK Calibration Check Mode: drives ONLY the checked regions with biomechanical test loops.
  if (checkActive && check && check.mode === 'calibrate') {
    const [gripL, gripR] = evaluateAnimationCheckCalibration(
      rig,
      metrics,
      time,
      posture,
      extraArmOutward,
      {
        ikEnabled: options.ikEnabled ?? DEFAULT_PROCEDURAL_IK_SETTINGS.ikEnabled,
        footLocking: options.footLocking ?? DEFAULT_PROCEDURAL_IK_SETTINGS.footLocking,
        bendyStrength,
        lookAtStrength: options.lookAtStrength ?? DEFAULT_PROCEDURAL_IK_SETTINGS.lookAtStrength,
        collisionEnabled: collisionSettings.enabled,
        collisionMargin: collisionSettings.margin,
        includeClothing: collisionSettings.clothing,
      },
      check.regions
    );
    applyHandGrip(rig, gripL, gripR);
    if (!metrics.voxel && collisionSettings.enabled) {
      resolvePoseCollisions(rig, metrics, collisionSettings);
      applyAnimationRegionMask(rig, check.regions, extraArmOutward);
    }
    updateRigTwist(rig, metrics.voxel, bendyStrength);
    rig.root.updateMatrixWorld(true);
    return;
  }

  if (options.externalClipId && evaluateExternalClipOnRig(rig, metrics, options.externalClipId, time, { rootMotion: options.externalRootMotion })) {
    if (options.gripLeft !== undefined || options.gripRight !== undefined) {
      applyHandGrip(rig, options.gripLeft ?? 0, options.gripRight ?? 0);
    }
    if (checkActive && check && check.mode === 'isolate') {
      applyAnimationRegionMask(rig, check.regions, extraArmOutward);
    }
    if (collisionSettings.enabled && !metrics.voxel) {
      resolvePoseCollisions(rig, metrics, collisionSettings);
      if (checkActive && check && check.mode === 'isolate') {
        applyAnimationRegionMask(rig, check.regions, extraArmOutward);
      }
    }
    updateRigTwist(rig, false, 0);
    rig.root.updateMatrixWorld(true);
    return;
  }

  const useProceduralAnim = isPlaying && animation !== 'none';
  const ikEnabled = options.ikEnabled ?? DEFAULT_PROCEDURAL_IK_SETTINGS.ikEnabled;
  const isolateRegions = checkActive && check && check.mode === 'isolate' ? check.regions : undefined;
  let proceduralGrip: [number, number] | null = null;

  if (useProceduralAnim) {
    proceduralGrip = evaluateProceduralAnimation(
      rig,
      metrics,
      animation,
      time,
      posture,
      extraArmOutward,
      {
        ikEnabled,
        footLocking: options.footLocking ?? DEFAULT_PROCEDURAL_IK_SETTINGS.footLocking,
        bendyStrength,
        lookAtStrength: options.lookAtStrength ?? DEFAULT_PROCEDURAL_IK_SETTINGS.lookAtStrength,
        collisionEnabled: collisionSettings.enabled,
        collisionMargin: collisionSettings.margin,
        includeClothing: collisionSettings.clothing,
      },
      isolateRegions
    );
  } else {
    evaluateStaticPose(rig, metrics, pose, posture, customJoints, extraArmOutward);
  }

  if (metrics.voxel) {
    if (isolateRegions) {
      applyAnimationRegionMask(rig, isolateRegions, extraArmOutward);
    }
    updateRigTwist(rig, true, useProceduralAnim ? bendyStrength : 0);
    return;
  }

  // Only run Euler limb clamps & clavicle heuristic when FK / static pose drove the limbs.
  // Analytical 2-Bone IK writes world-exact quaternions and already drives clavicles via applyClavicleFollow.
  if (!useProceduralAnim || !ikEnabled) {
    for (const elbow of [rig.forearmL, rig.forearmR]) elbow.rotation.x = THREE.MathUtils.clamp(elbow.rotation.x, -2.27, 0.175);
    for (const knee of [rig.shinL, rig.shinR]) knee.rotation.x = THREE.MathUtils.clamp(knee.rotation.x, 0, 2.34);
    for (const [side, clavicle, arm] of [[1, rig.shoulderL, rig.upperArmL], [-1, rig.shoulderR, rig.upperArmR]] as const) {
      const lift = side * 0.17 * THREE.MathUtils.smoothstep(arm.rotation.z * side, 0.57, 2.25);
      clavicle.rotation.z = lift;
      arm.rotation.z -= lift;
    }
  }

  const gripL = options.gripLeft !== undefined ? options.gripLeft : (proceduralGrip?.[0] ?? 0);
  const gripR = options.gripRight !== undefined ? options.gripRight : (proceduralGrip?.[1] ?? 0);
  applyHandGrip(rig, gripL, gripR);

  if (isolateRegions) {
    applyAnimationRegionMask(rig, isolateRegions, extraArmOutward);
  }

  // Full-body articulated self-collision physics (calibrated to the live character mesh)
  resolvePoseCollisions(rig, metrics, collisionSettings);

  if (isolateRegions) {
    applyAnimationRegionMask(rig, isolateRegions, extraArmOutward);
  }

  const restHipsY = rig.restPositions.get(rig.hips)?.y ?? metrics.hipY;
  applyCreatureProceduralPose(rig, rig.creatureProfile, restHipsY, animation, time, isPlaying);

  updateRigTwist(rig, false, useProceduralAnim ? bendyStrength : 0);
  rig.root.updateMatrixWorld(true);
}

/**
 * Generates exportable THREE.AnimationClips (Idle, Walk, Run, plus any active procedural clip)
 * targeting the shared humanoid bone names for Blender, Unity, Unreal Engine, and Godot compatibility.
 */
export function buildExportAnimationClips(
  rig: HumanoidRig, metrics: BodyMetrics, options: RigPoseOptions = {},
  posture: PostureType = 'upright', extraArmOutward = 0
): THREE.AnimationClip[] {
  if (options.externalClipId) {
    const loaded = getLoadedCinevvaClip(options.externalClipId);
    if (loaded) {
      return [createRetargetedExportClip(rig, metrics, loaded, { rootMotion: options.externalRootMotion })];
    }
  }
  const bendyStrength = options.bendyStrength ?? DEFAULT_PROCEDURAL_IK_SETTINGS.bendyStrength;
  const snapshot = captureRigPose(rig);
  const sampleClip = (name: string, animId: AnimationId, duration: number, fps = 15): THREE.AnimationClip => {
    const steps = Math.max(8, Math.round(duration * fps));
    const times: number[] = [];
    const trackMap = new Map<string, number[]>();
    const hipsPosValues: number[] = [];

    const hasCreatureTail =
      isLevel2ContinuousBody(rig.creatureProfile) || rig.creatureProfile.tailType !== 'none';
    const trackedBones = [
      ...(metrics.voxel ? rig.allBones.slice(0, rig.allBones.length - rig.fingerAxes.length) : rig.allBones),
      ...rig.twist.map((tw) => tw.bone),
      ...(hasCreatureTail ? rig.tailBones : []),
    ];
    for (const b of trackedBones) trackMap.set(b.name, []);

    const q = new THREE.Quaternion();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * duration;
      times.push(t);
      evaluateRigPose(rig, metrics, 'neutral', animId, true, t, posture, DEFAULT_CUSTOM_JOINTS, extraArmOutward, options);
      updateRigTwist(rig, false, bendyStrength);

      hipsPosValues.push(rig.hips.position.x, rig.hips.position.y, rig.hips.position.z);
      for (const b of trackedBones) {
        q.copy(b.quaternion);
        const values = trackMap.get(b.name)!;
        const previous = values.length - 4;
        if (previous >= 0 && q.x * values[previous] + q.y * values[previous + 1] + q.z * values[previous + 2] + q.w * values[previous + 3] < 0) {
          values.push(-q.x, -q.y, -q.z, -q.w);
        } else values.push(q.x, q.y, q.z, q.w);
      }
    }

    const tracks: THREE.KeyframeTrack[] = [
      new THREE.VectorKeyframeTrack(`${rig.hips.name}.position`, times, hipsPosValues),
    ];
    for (const b of trackedBones) {
      tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, trackMap.get(b.name)!));
    }

    return new THREE.AnimationClip(name, duration, tracks);
  };

  try {
    const baseEntries: Array<{ name: string; id: AnimationId }> = [
      { name: 'Idle', id: 'idle' },
      { name: 'Walk', id: 'walk' },
      { name: 'Run', id: 'run' },
    ];
    if (
      options.activeAnimation &&
      options.activeAnimation !== 'none' &&
      !baseEntries.some((e) => e.id === options.activeAnimation)
    ) {
      const meta = getProceduralClipMeta(options.activeAnimation);
      if (meta) {
        const clipName = meta.id
          .split('_')
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join('');
        baseEntries.push({ name: clipName, id: meta.id });
      }
    }

    const clips = baseEntries.map(({ name, id }) => {
      const duration = getProceduralClipMeta(id)?.duration ?? 1.5;
      return sampleClip(name, id, duration);
    });

    if (!metrics.voxel) {
      const fingerBones = rig.allBones.slice(-rig.fingerAxes.length);
      const times = [0, 0.24, 0.55, 0.84];
      const values = fingerBones.map(() => [] as number[]);
      for (const grip of [0, 1, 1, 0]) {
        applyHandGrip(rig, grip, grip);
        fingerBones.forEach((bone, index) => values[index].push(...bone.quaternion.toArray()));
      }
      const tracks = fingerBones.map((bone, i) => new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, values[i]));
      clips.push(new THREE.AnimationClip('Grip', times[times.length - 1], tracks));
    }
    return clips;
  } finally {
    restoreRigPose(rig, snapshot);
  }
}
