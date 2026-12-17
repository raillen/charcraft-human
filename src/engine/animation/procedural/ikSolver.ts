import * as THREE from 'three';
import type { HumanoidRig } from '../../rigSystem';

// Reusable scratch math objects so per-frame IK evaluation allocates zero heap garbage.
const _rootWorld = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _midWorld = new THREE.Vector3();
const _endWorld = new THREE.Vector3();
const _u1 = new THREE.Vector3();
const _u2 = new THREE.Vector3();
const _xAxis = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _qParentWorld = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qRootWorld = new THREE.Quaternion();
const _qMidWorld = new THREE.Quaternion();
const _qTargetLocal = new THREE.Quaternion();
const _qFootWorld = new THREE.Quaternion();
const _qShinWorld = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpVec = new THREE.Vector3();
const _shoulderWorld = new THREE.Vector3();
const _headWorld = new THREE.Vector3();
const _qLook = new THREE.Quaternion();
const _qNeck = new THREE.Quaternion();

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

/**
 * C2 smooth soft-extension distance clamp (continuous value, slope, AND curvature at softStart).
 * Prevents knee/elbow velocity popping when a target approaches full limb extension (L1 + L2).
 */
export function softClampDistance(
  rawDist: number,
  l1: number,
  l2: number,
  softRatio = 0.986
): number {
  const minDist = Math.abs(l1 - l2) + 1e-4;
  const maxReach = Math.max(minDist + 1e-4, (l1 + l2) * 0.99985);
  if (!Number.isFinite(rawDist) || rawDist <= minDist) return minDist;

  const softStart = Math.max(minDist, (l1 + l2) * THREE.MathUtils.clamp(softRatio, 0.7, 0.999));
  if (rawDist <= softStart) return rawDist;

  const headroom = maxReach - softStart;
  if (headroom <= 1e-6) return maxReach;
  const excess = rawDist - softStart;
  return softStart + headroom * Math.tanh(excess / headroom);
}

export interface TwoBoneIkOptions {
  /** +1 for knees (pole points +Z forward), -1 for elbows (pole points -Z backward). */
  poleSign: 1 | -1;
  /** Blend weight 0..1 (1 = full IK). */
  weight?: number;
  /** Soft-stretch ratio (default 0.986). */
  softRatio?: number;
  /** Maximum anatomical hinge bend angle in radians (default 2.32 rad ≈ 133°). */
  maxBendRad?: number;
}

/**
 * Analytical world-space 2-Bone IK solver for humanoid limbs whose rest direction is -Y.
 *
 * Uses exact Law of Cosines + shared hinge axis across root and mid joints so knees and
 * elbows flex purely in the target-pole plane with zero spurious twist and zero gimbal lock.
 */
export function solveTwoBoneIK(
  rootBone: THREE.Bone,
  midBone: THREE.Bone,
  endBone: THREE.Bone,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
  options: TwoBoneIkOptions
): { reachedDist: number; bendAngle: number } {
  const weight = THREE.MathUtils.clamp(options.weight ?? 1, 0, 1);
  if (weight <= 1e-4) {
    return { reachedDist: 0, bendAngle: 0 };
  }

  const parent = rootBone.parent;
  if (parent) {
    parent.updateMatrixWorld(true);
    parent.getWorldQuaternion(_qParentWorld);
  } else {
    _qParentWorld.identity();
  }
  rootBone.updateMatrixWorld(true);
  rootBone.getWorldPosition(_rootWorld);

  const l1 = midBone.position.length();
  const l2 = endBone.position.length();
  if (l1 < 1e-5 || l2 < 1e-5) {
    return { reachedDist: 0, bendAngle: 0 };
  }

  _toTarget.subVectors(targetWorld, _rootWorld);
  const rawDist = _toTarget.length();
  if (rawDist < 1e-6) {
    _dir.set(0, -1, 0);
  } else {
    _dir.copy(_toTarget).divideScalar(rawDist);
  }

  let d = softClampDistance(rawDist, l1, l2, options.softRatio ?? 0.986);
  // Enforce anatomical maximum hinge flexion (prevents forearm crushing into biceps / calf into thigh)
  const maxBend = THREE.MathUtils.clamp(options.maxBendRad ?? 2.32, 0.3, Math.PI - 0.05);
  const minAnatDist = Math.sqrt(Math.max(1e-8, l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(maxBend)));
  if (d < minAnatDist) d = minAnatDist;

  // Project pole direction orthogonal to A -> Target so the bend plane is well-defined.
  _poleVec.subVectors(poleWorld, _rootWorld);
  const proj = _poleVec.dot(_dir);
  _bendAxis.copy(_poleVec).addScaledVector(_dir, -proj);
  if (_bendAxis.lengthSq() < 1e-8) {
    // Fallback bend direction along world +Z (knee) or -Z (elbow) orthogonalized to _dir.
    _poleVec.set(0, 0, options.poleSign);
    _bendAxis.copy(_poleVec).addScaledVector(_dir, -_poleVec.dot(_dir));
    if (_bendAxis.lengthSq() < 1e-8) {
      _bendAxis.set(1, 0, 0);
    }
  }
  _bendAxis.normalize();

  // Law of cosines for upper-segment angle alpha from A->Target line.
  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _midWorld
    .copy(_rootWorld)
    .addScaledVector(_dir, l1 * cosAlpha)
    .addScaledVector(_bendAxis, l1 * sinAlpha);
  _endWorld.copy(_rootWorld).addScaledVector(_dir, d);

  _u1.subVectors(_midWorld, _rootWorld).normalize();
  _u2.subVectors(_endWorld, _midWorld).normalize();

  // Construct root world basis with -Y aligned to _u1 and +Z aligned to poleSign * _bendAxis.
  _yAxis.copy(_u1).negate();
  _zAxis.copy(_bendAxis).multiplyScalar(options.poleSign);
  _xAxis.crossVectors(_yAxis, _zAxis);
  if (_xAxis.lengthSq() < 1e-8) {
    _xAxis.set(1, 0, 0);
  } else {
    _xAxis.normalize();
  }
  _zAxis.crossVectors(_xAxis, _yAxis).normalize();
  _basis.makeBasis(_xAxis, _yAxis, _zAxis);
  _qRootWorld.setFromRotationMatrix(_basis);

  // Construct mid world basis sharing the EXACT same hinge axis _xAxis (zero knee/elbow twist).
  _yAxis.copy(_u2).negate();
  _zAxis.crossVectors(_xAxis, _yAxis).normalize();
  _basis.makeBasis(_xAxis, _yAxis, _zAxis);
  _qMidWorld.setFromRotationMatrix(_basis);

  // Convert world orientations to bone-local quaternions.
  _qParentInv.copy(_qParentWorld).invert();
  _qTargetLocal.copy(_qParentInv).multiply(_qRootWorld).normalize();
  if (weight >= 0.999) {
    rootBone.quaternion.copy(_qTargetLocal);
  } else {
    rootBone.quaternion.slerp(_qTargetLocal, weight).normalize();
  }

  // Re-derive mid local relative to actual root world orientation (handles partial weight cleanly).
  _qRootWorld.copy(_qParentWorld).multiply(rootBone.quaternion).normalize();
  _qTargetLocal.copy(_qRootWorld).invert().multiply(_qMidWorld).normalize();
  if (weight >= 0.999) {
    midBone.quaternion.copy(_qTargetLocal);
  } else {
    midBone.quaternion.slerp(_qTargetLocal, weight).normalize();
  }

  rootBone.updateMatrixWorld(true);
  const bendAngle = Math.acos(THREE.MathUtils.clamp(_u1.dot(_u2), -1, 1));
  return { reachedDist: d, bendAngle };
}

/**
 * Sets a foot bone's world orientation so the sole stays flat on the floor during stance
 * or smoothly pitches for heel-strike / toe-off regardless of knee/hip flexion.
 */
export function applyWorldFootOrientation(
  shinBone: THREE.Bone,
  footBone: THREE.Bone,
  pitch: number,
  yaw: number,
  roll: number
): void {
  shinBone.updateMatrixWorld(true);
  shinBone.getWorldQuaternion(_qShinWorld);
  _euler.set(pitch, yaw, roll, 'YXZ');
  _qFootWorld.setFromEuler(_euler);
  footBone.quaternion.copy(_qShinWorld).invert().multiply(_qFootWorld).normalize();
}

/**
 * Auto-clavicle elevation & protraction driven by the hand IK target relative to the shoulder.
 * Run before solving arm IK so the shoulder girdle moves organically with reaches and punches.
 */
export function applyClavicleFollow(
  clavicleBone: THREE.Bone,
  upperArmBone: THREE.Bone,
  handTargetWorld: THREE.Vector3,
  side: 1 | -1,
  armReach: number
): void {
  clavicleBone.parent?.updateMatrixWorld(true);
  upperArmBone.updateMatrixWorld(true);
  upperArmBone.getWorldPosition(_shoulderWorld);

  _tmpVec.subVectors(handTargetWorld, _shoulderWorld);
  const reach = Math.max(0.15, armReach);

  // Elevation when hand rises above shoulder level (smooth C1 ramp, capped to avoid trapezius pinch).
  const upNorm = THREE.MathUtils.clamp(_tmpVec.y / reach, -0.35, 1.0);
  const elev = side * THREE.MathUtils.smoothstep(upNorm, -0.05, 0.88) * 0.22;

  // Forward protraction / backward retraction when hand reaches forward (+Z) or back (-Z).
  const fwdNorm = THREE.MathUtils.clamp(_tmpVec.z / reach, -0.75, 1.0);
  const protract = -side * Math.tanh(fwdNorm * 1.15) * 0.13;

  clavicleBone.rotation.set(0, protract, elev, 'XYZ');
  clavicleBone.updateMatrixWorld(true);
}

/**
 * Computes a continuous, anatomically natural elbow pole position in world space for any
 * hand IK target so the humerus never flips, elbows never flare out like chicken wings when
 * hanging/curling, and wrists/palms keep natural orientation across elevation & reach arcs.
 */
export function computeAnatomicalArmPole(
  shoulderWorld: THREE.Vector3,
  handTargetWorld: THREE.Vector3,
  side: 1 | -1,
  armLength: number,
  out: THREE.Vector3 = new THREE.Vector3(),
  lateralHint = 0
): THREE.Vector3 {
  const reach = Math.max(0.18, armLength);
  const dx = (handTargetWorld.x - shoulderWorld.x) / reach;
  const dy = (handTargetWorld.y - shoulderWorld.y) / reach;
  const dz = (handTargetWorld.z - shoulderWorld.z) / reach;

  // Smooth transition from hanging down (0) to horizontal/overhead (1).
  const raise = THREE.MathUtils.smoothstep(dy, -0.45, 0.45);
  const fwd = THREE.MathUtils.clamp(dz, -0.5, 1.0);
  const across = THREE.MathUtils.clamp(-side * dx, 0, 1);

  // Singularity-free anatomical elbow direction:
  // - Hanging / curling forward: elbow points cleanly BACKWARD (-Z) and gently DOWNWARD (-Y)
  //   with minimal lateral flare so forearms hinge in the sagittal plane.
  // - Forward elevation (+Z, +Y): elbow shifts smoothly to strongly DOWNWARD (-Y) and neutral-to-forward Z
  //   so the pole never goes anti-parallel to the forward-up target vector (preventing sideways "goalpost" flare).
  // - Cross-chest reach: adds gentle outward clearance so the elbow never clips the ribcage.
  const poleX = side * (0.12 + raise * 0.06 + across * 0.36 + lateralHint);
  const poleY = -(0.38 + raise * 1.02 + Math.max(0, fwd) * 0.16);
  const poleZ = -(0.95 * (1 - raise * 0.86)) + Math.max(0, dy) * Math.max(0, fwd) * 0.45;

  return out.set(
    shoulderWorld.x + poleX * reach,
    shoulderWorld.y + poleY * reach,
    shoulderWorld.z + poleZ * reach
  );
}

/**
 * Computes a continuous, singularity-free anatomical knee pole position in world space so
 * thighs and shins track cleanly over the foot heading without inward valgus collapse,
 * varus wobble, or high-kick pole flipping.
 */
export function computeAnatomicalLegPole(
  hipWorld: THREE.Vector3,
  footTargetWorld: THREE.Vector3,
  side: 1 | -1,
  legLength: number,
  footYaw = 0,
  out: THREE.Vector3 = new THREE.Vector3(),
  kneeOutHint = 0
): THREE.Vector3 {
  const reach = Math.max(0.25, legLength);
  const dx = (footTargetWorld.x - hipWorld.x) / reach;
  const dy = (footTargetWorld.y - hipWorld.y) / reach;
  const dz = (footTargetWorld.z - hipWorld.z) / reach;
  const distRatio = THREE.MathUtils.clamp(Math.hypot(dx, dy, dz), 0.2, 1.0);

  // Compression grows when squatting/crouching or lifting the knee high -> knees track smoothly outward over toes.
  const compression = THREE.MathUtils.clamp((0.92 - distRatio) / 0.45, 0, 1);
  // High kick elevation: lift pole upward so it never becomes collinear with a forward-raised thigh.
  const highKick = THREE.MathUtils.smoothstep(dy, -0.45, 0.25);

  // Follow foot yaw gently (bounded so extreme combat stances never torque the knee joint).
  const clampedYaw = THREE.MathUtils.clamp(footYaw, -0.45, 0.45);
  const yawX = Math.sin(clampedYaw) * 0.42;
  const yawZ = Math.cos(clampedYaw);

  const poleX = side * (0.1 + compression * 0.2 + kneeOutHint) + yawX * 0.55 + dx * 0.25;
  const poleY = THREE.MathUtils.lerp(-0.34, 0.48, highKick) + compression * 0.12;
  const poleZ = yawZ * (0.95 - highKick * 0.2) + Math.max(0, dz) * 0.35;

  return out.set(
    hipWorld.x + poleX * reach,
    hipWorld.y + poleY * reach,
    hipWorld.z + poleZ * reach
  );
}

/**
 * Stabilizes neck and head toward a desired world-space look direction (35% neck, 65% head)
 * with anatomical yaw/pitch clamps so locomotion never whips the head unnaturally.
 */
export function applyHeadLookAt(
  rig: HumanoidRig,
  lookDirWorld: THREE.Vector3,
  headRoll: number,
  strength: number
): void {
  const s = THREE.MathUtils.clamp(strength, 0, 1);
  if (s <= 1e-4) return;

  rig.chest.updateMatrixWorld(true);
  rig.chest.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();

  // Desired look direction in chest local frame.
  _tmpVec.copy(lookDirWorld);
  if (_tmpVec.lengthSq() < 1e-6) {
    _tmpVec.copy(FWD);
  } else {
    _tmpVec.normalize();
  }
  _tmpVec.applyQuaternion(_qParentInv).normalize();

  // Extract bounded yaw and pitch relative to chest forward (+Z).
  const yaw = THREE.MathUtils.clamp(Math.atan2(_tmpVec.x, Math.max(0.15, _tmpVec.z)), -0.85, 0.85);
  const horiz = Math.sqrt(_tmpVec.x * _tmpVec.x + _tmpVec.z * _tmpVec.z);
  const pitch = THREE.MathUtils.clamp(-Math.atan2(_tmpVec.y, Math.max(0.15, horiz)), -0.45, 0.52);

  _euler.set(pitch * 0.35, yaw * 0.35, headRoll * 0.35, 'YXZ');
  _qNeck.setFromEuler(_euler);
  rig.neck.quaternion.slerp(_qNeck, s).normalize();

  _euler.set(pitch * 0.65, yaw * 0.65, headRoll * 0.65, 'YXZ');
  _qLook.setFromEuler(_euler);
  rig.head.quaternion.slerp(_qLook, s).normalize();
}

/**
 * Computes exact rest-pose anchor metrics directly from the rig's rest positions so IK
 * targets adapt seamlessly to MPFB2 (baby, child, adult, plus-size, tall) and LowPolyRes.
 */
export interface RigRestMetrics {
  hipsRest: THREE.Vector3;
  ankleRestY: number;
  ankleRestZ: number;
  hipOffsetX: number;
  legLength: number;
  thighLen: number;
  shinLen: number;
  shoulderOffsetX: number;
  shoulderRestY: number;
  shoulderRestZ: number;
  armLength: number;
  upperArmLen: number;
  forearmLen: number;
}

export function extractRigRestMetrics(rig: HumanoidRig): RigRestMetrics {
  const getRest = (b: THREE.Bone): THREE.Vector3 => rig.restPositions.get(b) ?? b.position;

  const hipsRest = getRest(rig.hips).clone();
  const thighL = getRest(rig.thighL);
  const shinL = getRest(rig.shinL);
  const footL = getRest(rig.footL);

  const thighLen = Math.max(0.08, shinL.length());
  const shinLen = Math.max(0.08, footL.length());
  const ankleRestY = hipsRest.y + thighL.y + shinL.y + footL.y;
  const ankleRestZ = hipsRest.z + thighL.z + shinL.z + footL.z;

  const spine = getRest(rig.spine);
  const chest = getRest(rig.chest);
  const shoulderL = getRest(rig.shoulderL);
  const upperArmL = getRest(rig.upperArmL);
  const forearmL = getRest(rig.forearmL);
  const handL = getRest(rig.handL);

  const upperArmLen = Math.max(0.08, forearmL.length());
  const forearmLen = Math.max(0.08, handL.length());
  const shoulderOffsetX = Math.max(0.06, Math.abs(shoulderL.x + upperArmL.x));
  const shoulderRestY = hipsRest.y + spine.y + chest.y + shoulderL.y + upperArmL.y;
  const shoulderRestZ = hipsRest.z + spine.z + chest.z + shoulderL.z + upperArmL.z;

  // Guard against any degenerate rest position (e.g. uninitialized rig)
  const hipOffsetX = Math.max(0.04, Math.abs(thighL.x));
  void UP;
  void _headWorld;

  return {
    hipsRest,
    ankleRestY: Math.max(0, ankleRestY),
    ankleRestZ,
    hipOffsetX,
    legLength: thighLen + shinLen,
    thighLen,
    shinLen,
    shoulderOffsetX,
    shoulderRestY,
    shoulderRestZ,
    armLength: upperArmLen + forearmLen,
    upperArmLen,
    forearmLen,
  };
}
