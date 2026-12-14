import * as THREE from 'three';
import { AnimationId, CharacterConfig, CustomJointOverrides, PoseId, PostureType } from '../types/character';
import { FINGERS, FINGER_SEGMENTS, getFingerLayout } from './anatomy/fingers';
import { PoseCollisionSettings, resolvePoseCollisions } from './anatomy/poseCollision';
import { DEFAULT_CUSTOM_JOINTS } from '../core/catalog';
import type { BodyMetrics } from './anatomy/bodyMetrics';
import { getLoadedCinevvaClip } from './animation/cinevva/loader';
import { createRetargetedExportClip, evaluateExternalClipOnRig } from './animation/cinevva/retarget';
import { registerRollParents, updateRigTwist } from './rigTwist';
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
  };
}

export function resetRigToRestPose(rig: HumanoidRig, m: BodyMetrics): void {
  for (const b of rig.allBones) b.quaternion.copy(IDENTITY);
  if (rig.restPositions.size === 0) {
    updateRigProportions(rig, m);
  } else {
    for (const [bone, position] of rig.restPositions) bone.position.copy(position);
  }
  rig.root.updateMatrixWorld(true);
  if (rig.bindInverses.size === 0) rig.skeleton.calculateInverses();
}

export function restoreRigPose(rig: HumanoidRig, snapshot: RigPoseSnapshot): void {
  rig.hips.position.copy(snapshot.hipsPosition);
  for (let i = 0; i < rig.allBones.length; i++) {
    if (snapshot.rotations[i]) rig.allBones[i].rotation.copy(snapshot.rotations[i]);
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
 * Applies either a static pose or an animated procedural frame onto the humanoid rig.
 */
function evaluateRequestedPose(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  pose: PoseId,
  animation: AnimationId,
  isPlaying: boolean,
  time: number,
  posture: PostureType,
  customJoints: CustomJointOverrides,
  extraArmOutward = 0
): void {
  resetBoneRotations(rig);
  const restHips = rig.restPositions.get(rig.hips);
  const baseHipY = restHips?.y ?? metrics.hipY;
  rig.hips.position.set(restHips?.x ?? 0, baseHipY, restHips?.z ?? 0);

  if (isPlaying && animation !== 'none') {
    applyPostureOffset(rig, posture);
    const t = time;

    if (animation === 'idle') {
      const breath = Math.sin(t * 2.2);
      const sway = Math.sin(t * 1.1);
      rig.hips.position.y = baseHipY + breath * 0.012;
      rig.hips.rotation.y = sway * 0.04;
      rig.spine.rotation.x += breath * 0.025;
      rig.head.rotation.y = Math.sin(t * 0.75) * 0.09;
      rig.head.rotation.x += Math.sin(t * 1.4) * 0.03;

      rig.upperArmL.rotation.z = 0.17 + extraArmOutward + breath * 0.03;
      rig.upperArmR.rotation.z = -0.17 - extraArmOutward - breath * 0.03;
      rig.upperArmL.rotation.x = 0.05 + sway * 0.04;
      rig.upperArmR.rotation.x = 0.05 - sway * 0.04;
      rig.forearmL.rotation.x = -0.18;
      rig.forearmR.rotation.x = -0.18;

      rig.thighL.rotation.z = 0.03;
      rig.thighR.rotation.z = -0.03;
    } else if (animation === 'walk') {
      const w = t * 5.4;
      const s = Math.sin(w);
      const c = Math.cos(w);
      const bounce = Math.abs(Math.sin(w)) * 0.038;

      rig.hips.position.y = baseHipY - 0.015 + bounce;
      rig.hips.rotation.y = s * 0.14;
      rig.hips.rotation.z = c * 0.04;
      rig.spine.rotation.y = -s * 0.12;
      rig.spine.rotation.x += 0.06;
      rig.head.rotation.y = s * 0.05;

      // Legs
      rig.thighL.rotation.x = s * 0.56;
      rig.thighR.rotation.x = -s * 0.56;
      rig.shinL.rotation.x = Math.max(0, -c * 0.65 + 0.1);
      rig.shinR.rotation.x = Math.max(0, c * 0.65 + 0.1);
      rig.footL.rotation.x = -rig.thighL.rotation.x * 0.3;
      rig.footR.rotation.x = -rig.thighR.rotation.x * 0.3;

      // Opposite arm swing
      rig.upperArmL.rotation.x = -s * 0.48;
      rig.upperArmR.rotation.x = s * 0.48;
      rig.upperArmL.rotation.z = 0.12;
      rig.upperArmR.rotation.z = -0.12;
      rig.forearmL.rotation.x = -0.25 - Math.max(0, s) * 0.32;
      rig.forearmR.rotation.x = -0.25 - Math.max(0, -s) * 0.32;
    } else if (animation === 'run') {
      const w = t * 9.2;
      const s = Math.sin(w);
      const c = Math.cos(w);
      const bounce = Math.abs(Math.sin(w)) * 0.07;

      rig.hips.position.y = baseHipY - 0.03 + bounce;
      rig.hips.rotation.y = s * 0.22;
      rig.spine.rotation.x += 0.22;
      rig.spine.rotation.y = -s * 0.24;
      rig.head.rotation.x -= 0.14;

      rig.thighL.rotation.x = s * 0.92;
      rig.thighR.rotation.x = -s * 0.92;
      rig.shinL.rotation.x = Math.max(0.08, -c * 1.15 + 0.3);
      rig.shinR.rotation.x = Math.max(0.08, c * 1.15 + 0.3);

      rig.upperArmL.rotation.x = -s * 0.85;
      rig.upperArmR.rotation.x = s * 0.85;
      rig.upperArmL.rotation.z = 0.16;
      rig.upperArmR.rotation.z = -0.16;
      rig.forearmL.rotation.x = -1.15;
      rig.forearmR.rotation.x = -1.15;
    } else if (animation === 'wave') {
      const w = Math.sin(t * 7.5);
      rig.hips.position.y = baseHipY + Math.sin(t * 2.5) * 0.015;
      rig.spine.rotation.z = -0.06;
      rig.head.rotation.z = 0.08;
      rig.head.rotation.y = -0.08;

      rig.upperArmL.rotation.z = 0.18;
      rig.forearmL.rotation.x = -0.2;

      rig.upperArmR.rotation.z = -2.35;
      rig.upperArmR.rotation.x = -0.25;
      rig.forearmR.rotation.z = -0.45 + w * 0.35;
      rig.forearmR.rotation.x = -0.3;
    } else if (animation === 'jump') {
      const phase = (t * 2.2) % (Math.PI * 2);
      const air = Math.max(0, Math.sin(phase));
      rig.hips.position.y = baseHipY + air * 0.26 - (1 - air) * 0.04;
      rig.spine.rotation.x += (1 - air) * 0.12 - air * 0.06;
      rig.upperArmL.rotation.z = 0.2 + air * 1.5;
      rig.upperArmR.rotation.z = -0.2 - air * 1.5;
      rig.thighL.rotation.x = -air * 0.45;
      rig.thighR.rotation.x = -air * 0.3;
      rig.shinL.rotation.x = air * 0.75;
      rig.shinR.rotation.x = air * 0.55;
    }
    return;
  }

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
}

export function evaluateRigPose(
  rig: HumanoidRig, metrics: BodyMetrics, pose: PoseId, animation: AnimationId, isPlaying: boolean,
  time: number, posture: PostureType, customJoints: CustomJointOverrides, extraArmOutward = 0,
  options: RigPoseOptions = {},
): void {
  if (options.externalClipId && evaluateExternalClipOnRig(rig, metrics, options.externalClipId, time, { rootMotion: options.externalRootMotion })) {
    // External clips carry their own finger animation; grip only overrides
    // when explicitly requested. Collision proxies assume procedural poses.
    if (options.gripLeft !== undefined || options.gripRight !== undefined) {
      applyHandGrip(rig, options.gripLeft ?? 0, options.gripRight ?? 0);
    }
    updateRigTwist(rig, false);
    rig.root.updateMatrixWorld(true);
    return;
  }
  evaluateRequestedPose(rig, metrics, pose, animation, isPlaying, time, posture, customJoints, extraArmOutward);
  if (metrics.voxel) {
    updateRigTwist(rig);
    return;
  }
  for (const elbow of [rig.forearmL, rig.forearmR]) elbow.rotation.x = THREE.MathUtils.clamp(elbow.rotation.x, -2.27, 0.175);
  for (const knee of [rig.shinL, rig.shinR]) knee.rotation.x = THREE.MathUtils.clamp(knee.rotation.x, 0, 2.34);
  for (const [side, clavicle, arm] of [[1, rig.shoulderL, rig.upperArmL], [-1, rig.shoulderR, rig.upperArmR]] as const) {
    const lift = side * 0.17 * THREE.MathUtils.smoothstep(arm.rotation.z * side, 0.57, 2.25);
    clavicle.rotation.z = lift;
    arm.rotation.z -= lift;
  }
  applyHandGrip(rig, options.gripLeft ?? 0, options.gripRight ?? 0);
  // Retargeted source meshes use their style capability instead of procedural proxies.
  if (rig.bindInverses.size === 0) {
    resolvePoseCollisions(rig, metrics, options.collision ?? { enabled: true, clothing: false });
  }
  updateRigTwist(rig, false);
  rig.root.updateMatrixWorld(true);
}

/**
 * Generates exportable THREE.AnimationClips (Idle, Walk, Run) targeting the shared humanoid bone names
 * for Blender, Unity, Unreal Engine, and Godot compatibility.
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
  const snapshot = captureRigPose(rig);
  const sampleClip = (name: string, animId: AnimationId, duration: number, fps = 15): THREE.AnimationClip => {
    const steps = Math.max(8, Math.round(duration * fps));
    const times: number[] = [];
    const trackMap = new Map<string, number[]>();
    const hipsPosValues: number[] = [];

    const trackedBones = [
      ...(metrics.voxel ? rig.allBones.slice(0, rig.allBones.length - rig.fingerAxes.length) : rig.allBones),
      ...rig.twist.map((tw) => tw.bone),
    ];
    for (const b of trackedBones) trackMap.set(b.name, []);

    const q = new THREE.Quaternion();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * duration;
      times.push(t);
      evaluateRigPose(rig, metrics, 'neutral', animId, true, t, posture, DEFAULT_CUSTOM_JOINTS, extraArmOutward, options);
      updateRigTwist(rig, false);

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
    const clips = [
      sampleClip('Idle', 'idle', 2.85),
      sampleClip('Walk', 'walk', 1.16),
      sampleClip('Run', 'run', 0.68),
    ];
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
