import * as THREE from 'three';
import type {
  ArmTorsoValidationSide,
  CollisionValidationStatus,
  TorsoArmCollisionTelemetry,
  TorsoZoneId,
  UpperLimbSegmentId,
} from '../../types/character';
import type { HumanoidRig } from '../rigSystem';
import type { BodyMetrics } from './bodyMetrics';

export interface PoseObstacle {
  /** Center in parent space when provided, otherwise in world space. */
  center: THREE.Vector3;
  /** Sphere or axis-aligned ellipsoid in the same space as center. */
  radii: THREE.Vector3;
  parent?: THREE.Object3D;
}

export interface PoseCollisionSettings {
  enabled: boolean;
  clothing: boolean;
  /** Extra spatial safety margin in meters (0 - 0.04, default 0.01). */
  margin?: number;
  /** Optional floor height Y to prevent limbs/hands from clipping below ground. */
  floorY?: number;
  /** External scene/prop obstacles (e.g. satchel, props). */
  obstacles?: readonly PoseObstacle[];
}

export interface EllipsoidColliderDef {
  id: 'pelvis' | 'waist' | 'chest' | 'neck' | 'head';
  center: THREE.Vector3;
  radii: THREE.Vector3;
}

export interface LimbCapsuleDef {
  id:
    | 'upperArmL'
    | 'forearmL'
    | 'handL'
    | 'upperArmR'
    | 'forearmR'
    | 'handR'
    | 'thighL'
    | 'shinL'
    | 'footL'
    | 'thighR'
    | 'shinR'
    | 'footR';
  r0: number;
  r1: number;
  /** Distal tip offset in the end bone's local space (used for hand/foot segments). */
  tipLocal?: THREE.Vector3;
  /** Proximal trim [0..0.5] to skip socket overlap (e.g. deltoid inside chest, hip inside pelvis). */
  startTrim: number;
  /** Inverse mass weight for bilateral XPBD resolution (distal segments yield more easily). */
  invMass: number;
}

export interface BodyColliderProfile {
  /** Signature to detect whether clothing padding was included during calibration. */
  includeClothing: boolean;
  /** Maximum effective medial radius for leg-vs-leg separation (models soft-tissue inner-thigh compression). */
  medialLegMaxR: number;
  core: Record<'pelvis' | 'waist' | 'chest' | 'neck' | 'head', EllipsoidColliderDef>;
  limbs: Record<LimbCapsuleDef['id'], LimbCapsuleDef>;
}

export interface SegmentClosestResult {
  s: number;
  t: number;
  distSq: number;
}

export interface CollisionContact {
  depth: number;
  s: number;
  t: number;
  pointA: THREE.Vector3;
  pointB: THREE.Vector3;
  /** Unit normal pointing from B toward A (direction to push A). */
  normal: THREE.Vector3;
}

// Reusable scratch math objects so per-frame physics runs with zero heap allocations.
const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _r = new THREE.Vector3();
const _cA = new THREE.Vector3();
const _cB = new THREE.Vector3();
const _diff = new THREE.Vector3();
const _localA = new THREE.Vector3();
const _localB = new THREE.Vector3();
const _localBest = new THREE.Vector3();
const _grad = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _lever = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _parentQuat = new THREE.Quaternion();
const _parentInv = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();
const _sideAxis = new THREE.Vector3();
const _hipsWorldPos = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _invMat = new THREE.Matrix4();
const _eulerClamp = new THREE.Euler(0, 0, 0, 'XYZ');

const EPS = 1e-8;

/**
 * Exact Christer Ericson (Real-Time Collision Detection §5.1.9) closest points
 * between two 3D line segments [p1, q1] and [p2, q2].
 */
export function closestPointsBetweenSegments(
  p1: THREE.Vector3,
  q1: THREE.Vector3,
  p2: THREE.Vector3,
  q2: THREE.Vector3,
  outC1: THREE.Vector3,
  outC2: THREE.Vector3
): SegmentClosestResult {
  _d1.subVectors(q1, p1);
  _d2.subVectors(q2, p2);
  _r.subVectors(p1, p2);
  const a = _d1.dot(_d1);
  const e = _d2.dot(_d2);
  const f = _d2.dot(_r);

  let s = 0;
  let t = 0;

  if (a <= EPS && e <= EPS) {
    outC1.copy(p1);
    outC2.copy(p2);
    return { s: 0, t: 0, distSq: p1.distanceToSquared(p2) };
  }

  if (a <= EPS) {
    s = 0;
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = _d1.dot(_r);
    if (e <= EPS) {
      t = 0;
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = _d1.dot(_d2);
      const denom = a * e - b * b;
      if (denom > EPS) {
        s = THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      const tnom = b * s + f;
      if (tnom < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (tnom > e) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      } else {
        t = tnom / e;
      }
    }
  }

  outC1.copy(p1).addScaledVector(_d1, s);
  outC2.copy(p2).addScaledVector(_d2, t);
  return { s, t, distSq: outC1.distanceToSquared(outC2) };
}

/**
 * Computes exact signed penetration between two tapered capsules (truncated cones with hemispherical caps).
 * Uses Ericson segment closest-points followed by 2 tangent-gradient refinements for the tapered radii.
 */
export function taperedCapsuleVsTaperedCapsule(
  a0: THREE.Vector3,
  a1: THREE.Vector3,
  rA0: number,
  rA1: number,
  b0: THREE.Vector3,
  b1: THREE.Vector3,
  rB0: number,
  rB1: number,
  margin: number,
  out: CollisionContact
): boolean {
  const seg = closestPointsBetweenSegments(a0, a1, b0, b1, _cA, _cB);
  let s = seg.s;
  let t = seg.t;

  const drA = rA1 - rA0;
  const drB = rB1 - rB0;
  const lenASq = _d1.lengthSq();
  const lenBSq = _d2.lengthSq();

  // Refine (s, t) along tapered slopes so the true surface-to-surface deepest point is found.
  if (Math.abs(drA) > 1e-4 || Math.abs(drB) > 1e-4) {
    for (let iter = 0; iter < 2; iter++) {
      _cA.copy(a0).addScaledVector(_d1, s);
      _cB.copy(b0).addScaledVector(_d2, t);
      _diff.subVectors(_cA, _cB);
      const dist = _diff.length();
      if (dist < 1e-5) break;
      if (lenASq > EPS) {
        const gS = _diff.dot(_d1) / dist - drA;
        s = THREE.MathUtils.clamp(s - (gS * dist) / Math.max(lenASq, 1e-4) * 0.5, 0, 1);
      }
      if (lenBSq > EPS) {
        const gT = -_diff.dot(_d2) / dist - drB;
        t = THREE.MathUtils.clamp(t - (gT * dist) / Math.max(lenBSq, 1e-4) * 0.5, 0, 1);
      }
    }
    _cA.copy(a0).addScaledVector(_d1, s);
    _cB.copy(b0).addScaledVector(_d2, t);
  }

  _diff.subVectors(_cA, _cB);
  const dist = _diff.length();
  const rA = THREE.MathUtils.lerp(rA0, rA1, s);
  const rB = THREE.MathUtils.lerp(rB0, rB1, t);
  const range = rA + rB + margin;
  const depth = range - dist;
  if (depth <= 0) return false;

  out.depth = depth;
  out.s = s;
  out.t = t;
  out.pointA.copy(_cA);
  out.pointB.copy(_cB);
  if (dist > 1e-6) {
    out.normal.copy(_diff).divideScalar(dist);
  } else {
    out.normal.set(1, 0, 0);
  }
  return true;
}

/**
 * Continuous tapered-capsule vs bone-attached ellipsoid SDF query.
 * Evaluates 5 seed samples along the segment + 3 local refinement steps to find the exact
 * deepest point without ever missing thin grazes between discrete points.
 */
export function taperedCapsuleVsEllipsoid(
  a0World: THREE.Vector3,
  a1World: THREE.Vector3,
  r0: number,
  r1: number,
  ellipCenterLocal: THREE.Vector3,
  ellipRadii: THREE.Vector3,
  ellipMatrixWorld: THREE.Matrix4 | null,
  ellipInvMatrix: THREE.Matrix4 | null,
  margin: number,
  fallbackSide: number,
  out: CollisionContact
): boolean {
  _localA.copy(a0World);
  _localB.copy(a1World);
  if (ellipInvMatrix) {
    _localA.applyMatrix4(ellipInvMatrix);
    _localB.applyMatrix4(ellipInvMatrix);
  }
  _localA.sub(ellipCenterLocal);
  _localB.sub(ellipCenterLocal);

  const evalAt = (s: number): number => {
    const lx = THREE.MathUtils.lerp(_localA.x, _localB.x, s);
    const ly = THREE.MathUtils.lerp(_localA.y, _localB.y, s);
    const lz = THREE.MathUtils.lerp(_localA.z, _localB.z, s);
    const rad = THREE.MathUtils.lerp(r0, r1, s) + margin;
    const ex = ellipRadii.x + rad;
    const ey = ellipRadii.y + rad;
    const ez = ellipRadii.z + rad;
    const level = Math.hypot(lx / ex, ly / ey, lz / ez);
    if (level >= 1) return 0;
    const gx = lx / (ex * ex);
    const gy = ly / (ey * ey);
    const gz = lz / (ez * ez);
    const gLen = Math.hypot(gx, gy, gz);
    const approxDepth = gLen > 1e-6 ? (1 - level) / gLen : (1 - level) * Math.min(ex, ey, ez);
    return Math.min(approxDepth, Math.max(ex, ey, ez));
  };

  let bestS = 0;
  let bestDepth = 0;
  // 5 uniform seeds along [0, 1]
  for (let i = 0; i <= 4; i++) {
    const s = i * 0.25;
    const d = evalAt(s);
    if (d > bestDepth) {
      bestDepth = d;
      bestS = s;
    }
  }

  // Always check closest point to ellipsoid origin in normalized space to catch interior grazes
  const midRad = 0.5 * (r0 + r1) + margin;
  const invX = 1 / Math.max(1e-4, ellipRadii.x + midRad);
  const invY = 1 / Math.max(1e-4, ellipRadii.y + midRad);
  const invZ = 1 / Math.max(1e-4, ellipRadii.z + midRad);
  const ax = _localA.x * invX;
  const ay = _localA.y * invY;
  const az = _localA.z * invZ;
  const dx = (_localB.x - _localA.x) * invX;
  const dy = (_localB.y - _localA.y) * invY;
  const dz = (_localB.z - _localA.z) * invZ;
  const dLenSq = dx * dx + dy * dy + dz * dz;
  if (dLenSq > EPS) {
    const sProj = THREE.MathUtils.clamp(-(ax * dx + ay * dy + az * dz) / dLenSq, 0, 1);
    const dProj = evalAt(sProj);
    if (dProj > bestDepth) {
      bestDepth = dProj;
      bestS = sProj;
    }
  }

  if (bestDepth <= 0) return false;

  // 3 local bracket refinement steps around bestS
  let step = 0.1;
  for (let iter = 0; iter < 3; iter++) {
    const sLo = Math.max(0, bestS - step);
    const sHi = Math.min(1, bestS + step);
    const dLo = evalAt(sLo);
    const dHi = evalAt(sHi);
    if (dLo > bestDepth) {
      bestDepth = dLo;
      bestS = sLo;
    }
    if (dHi > bestDepth) {
      bestDepth = dHi;
      bestS = sHi;
    }
    step *= 0.45;
  }

  _localBest.lerpVectors(_localA, _localB, bestS);
  const rad = THREE.MathUtils.lerp(r0, r1, bestS) + margin;
  const ex = ellipRadii.x + rad;
  const ey = ellipRadii.y + rad;
  const ez = ellipRadii.z + rad;
  _grad.set(_localBest.x / (ex * ex), _localBest.y / (ey * ey), _localBest.z / (ez * ez));
  if (_grad.lengthSq() < 1e-10) {
    _grad.set(fallbackSide || 1, 0, 0.25).normalize();
  } else {
    _grad.normalize();
  }
  if (ellipMatrixWorld) {
    _grad.transformDirection(ellipMatrixWorld).normalize();
  }

  out.depth = bestDepth;
  out.s = bestS;
  out.t = 0;
  out.pointA.lerpVectors(a0World, a1World, bestS);
  out.pointB.copy(out.pointA).addScaledVector(_grad, -bestDepth);
  out.normal.copy(_grad);
  return true;
}

/**
 * Computes a robust percentile (e.g. 0.90) from a sorted or unsorted numeric array.
 */
function robustPercentile(values: number[], p: number, fallback: number): number {
  if (values.length < 6) return fallback;
  values.sort((a, b) => a - b);
  const idx = Math.min(values.length - 1, Math.max(0, Math.floor(values.length * p)));
  return values[idx];
}

/**
 * Builds an anatomical baseline BodyColliderProfile directly from rest bone offsets + BodyMetrics.
 */
export function buildDefaultColliderProfile(
  rig: HumanoidRig,
  m: BodyMetrics,
  includeClothing: boolean
): BodyColliderProfile {
  const getRestWorld = (bone: THREE.Bone, out: THREE.Vector3): THREE.Vector3 => {
    bone.getWorldPosition(out);
    return out;
  };

  rig.root.updateMatrixWorld(true);
  const pHips = getRestWorld(rig.hips, new THREE.Vector3());
  const pSpine = getRestWorld(rig.spine, new THREE.Vector3());
  const pChest = getRestWorld(rig.chest, new THREE.Vector3());
  const pNeck = getRestWorld(rig.neck, new THREE.Vector3());
  const pHead = getRestWorld(rig.head, new THREE.Vector3());
  const pShL = getRestWorld(rig.upperArmL, new THREE.Vector3());
  const pHipL = getRestWorld(rig.thighL, new THREE.Vector3());
  const pKneeL = getRestWorld(rig.shinL, new THREE.Vector3());
  const pAnkleL = getRestWorld(rig.footL, new THREE.Vector3());

  const torsoSpan = Math.max(0.28, pNeck.y - pHips.y);
  const shoulderSpanX = Math.max(0.11, Math.abs(pShL.x - pHips.x));
  const hipOffsetX = Math.max(0.06, Math.abs(pHipL.x - pHips.x));
  const legLen = Math.max(0.35, pHipL.distanceTo(pKneeL) + pKneeL.distanceTo(pAnkleL));
  const scaleRatio = THREE.MathUtils.clamp(torsoSpan / Math.max(0.28, m.torsoHeight), 0.72, 1.35);

  const clothCore = includeClothing ? 0.012 : 0;
  const clothLimb = includeClothing ? 0.007 : 0;

  const pelvisRx = Math.max(hipOffsetX * 1.48, m.hipW * 0.92 * scaleRatio) + clothCore;
  const waistRx = Math.max(shoulderSpanX * 0.68, m.waistW * 0.94 * scaleRatio) + clothCore;
  const chestRx = Math.max(shoulderSpanX * 0.82, m.chestW * 0.92 * scaleRatio) + clothCore;
  const depthBase = Math.max(0.075, m.torsoDepth * scaleRatio) + clothCore;

  const armR = Math.max(0.026, m.armRadius * scaleRatio) + clothLimb;
  const legR = Math.max(0.04, m.legRadius * scaleRatio) + clothLimb;
  const handLen = Math.max(0.11, m.handSize * 1.85 * scaleRatio);
  const footLen = Math.max(0.12, 0.18 * m.footSize * scaleRatio);
  const headR = Math.max(0.08, m.headRadius * 0.88 * scaleRatio);
  const neckSpan = Math.max(0.05, pHead.y - pNeck.y);
  const hipSep = Math.max(0.12, hipOffsetX * 2);
  const medialLegMaxR = Math.min(legR * 0.92, hipSep * 0.43);

  const makeArmCaps = (side: 'L' | 'R') => ({
    [`upperArm${side}`]: {
      id: `upperArm${side}` as const,
      r0: armR * 1.05,
      r1: armR * 0.84,
      startTrim: 0.34,
      invMass: 0.65,
    },
    [`forearm${side}`]: {
      id: `forearm${side}` as const,
      r0: armR * 0.84,
      r1: armR * 0.62,
      startTrim: 0.04,
      invMass: 0.95,
    },
    [`hand${side}`]: {
      id: `hand${side}` as const,
      r0: armR * 0.62,
      r1: armR * 0.5,
      tipLocal: new THREE.Vector3(0, -handLen, 0.015),
      startTrim: 0,
      invMass: 1.2,
    },
  });

  const makeLegCaps = (side: 'L' | 'R') => ({
    [`thigh${side}`]: {
      id: `thigh${side}` as const,
      r0: legR * 1.08,
      r1: legR * 0.8,
      startTrim: 0.42,
      invMass: 0.55,
    },
    [`shin${side}`]: {
      id: `shin${side}` as const,
      r0: legR * 0.8,
      r1: legR * 0.56,
      startTrim: 0.04,
      invMass: 0.85,
    },
    [`foot${side}`]: {
      id: `foot${side}` as const,
      r0: legR * 0.54,
      r1: legR * 0.45,
      tipLocal: new THREE.Vector3(0, -Math.min(0.045, legLen * 0.05), footLen),
      startTrim: 0,
      invMass: 1.0,
    },
  });

  return {
    includeClothing,
    medialLegMaxR,
    core: {
      pelvis: {
        id: 'pelvis',
        center: new THREE.Vector3(0, torsoSpan * 0.06, -depthBase * 0.06),
        radii: new THREE.Vector3(pelvisRx, torsoSpan * 0.24, depthBase * 1.04),
      },
      waist: {
        id: 'waist',
        center: new THREE.Vector3(0, Math.max(0.04, (pChest.y - pSpine.y) * 0.48), depthBase * 0.08),
        radii: new THREE.Vector3(waistRx, Math.max(0.09, torsoSpan * 0.28), depthBase * 1.02),
      },
      chest: {
        id: 'chest',
        center: new THREE.Vector3(0, Math.max(0.02, (pNeck.y - pChest.y) * 0.35), depthBase * 0.1),
        radii: new THREE.Vector3(chestRx, Math.max(0.1, torsoSpan * 0.28), depthBase * 1.12),
      },
      neck: {
        id: 'neck',
        center: new THREE.Vector3(0, neckSpan * 0.5, 0),
        radii: new THREE.Vector3(m.neckRadius * 1.05 * scaleRatio, neckSpan * 0.65, m.neckRadius * 1.05 * scaleRatio),
      },
      head: {
        id: 'head',
        center: new THREE.Vector3(0, headR * 0.95, headR * 0.08),
        radii: new THREE.Vector3(headR * 0.84, headR * 1.05, headR * 0.94),
      },
    },
    limbs: {
      ...makeArmCaps('L'),
      ...makeArmCaps('R'),
      ...makeLegCaps('L'),
      ...makeLegCaps('R'),
    } as BodyColliderProfile['limbs'],
  };
}

/**
 * Calibrates anatomical torso ellipsoids & limb tapered capsules directly against the live
 * rest-pose skinned body (and optional garments) so physics adapts to MPFB2 & LowPolyRes morphs
 * (plus-size belly/hips, bodybuilder pecs/biceps/quads, child proportions, bust volume).
 * Must be called while `rig` is in canonical rest pose (e.g. inside characterBuilder right before restoreRigPose).
 */
export function calibrateBodyColliders(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  includeClothing: boolean
): BodyColliderProfile {
  const profile = buildDefaultColliderProfile(rig, metrics, includeClothing);
  rig.root.updateMatrixWorld(true);

  const pHips = rig.hips.getWorldPosition(new THREE.Vector3());
  const pSpine = rig.spine.getWorldPosition(new THREE.Vector3());
  const pChest = rig.chest.getWorldPosition(new THREE.Vector3());
  const pNeck = rig.neck.getWorldPosition(new THREE.Vector3());
  const pHead = rig.head.getWorldPosition(new THREE.Vector3());

  const boneMap = new Map<number, string>();
  const skelBones = rig.skeleton.bones;
  for (let i = 0; i < skelBones.length; i++) {
    boneMap.set(i, skelBones[i].name);
  }

  const coreSamples = {
    pelvis: { x: [] as number[], zMin: [] as number[], zMax: [] as number[] },
    waist: { x: [] as number[], zMin: [] as number[], zMax: [] as number[] },
    chest: { x: [] as number[], zMin: [] as number[], zMax: [] as number[] },
    head: { x: [] as number[], z: [] as number[] },
  };

  type LimbBucket = { r0: number[]; r1: number[] };
  const limbBuckets: Record<string, LimbBucket> = {
    upperArmL: { r0: [], r1: [] },
    forearmL: { r0: [], r1: [] },
    upperArmR: { r0: [], r1: [] },
    forearmR: { r0: [], r1: [] },
    thighL: { r0: [], r1: [] },
    shinL: { r0: [], r1: [] },
    thighR: { r0: [], r1: [] },
    shinR: { r0: [], r1: [] },
  };

  const limbSegments: Record<string, { a: THREE.Vector3; b: THREE.Vector3; ab: THREE.Vector3; lenSq: number }> = {};
  const addSeg = (key: string, from: THREE.Bone, to: THREE.Bone) => {
    const a = from.getWorldPosition(new THREE.Vector3());
    const b = to.getWorldPosition(new THREE.Vector3());
    const ab = b.clone().sub(a);
    limbSegments[key] = { a, b, ab, lenSq: Math.max(EPS, ab.lengthSq()) };
  };
  addSeg('upperArmL', rig.upperArmL, rig.forearmL);
  addSeg('forearmL', rig.forearmL, rig.handL);
  addSeg('upperArmR', rig.upperArmR, rig.forearmR);
  addSeg('forearmR', rig.forearmR, rig.handR);
  addSeg('thighL', rig.thighL, rig.shinL);
  addSeg('shinL', rig.shinL, rig.footL);
  addSeg('thighR', rig.thighR, rig.shinR);
  addSeg('shinR', rig.shinR, rig.footR);

  const meshes: THREE.Mesh[] = [];
  rig.root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible || obj.userData.isOutline) return;
    let slot = '';
    let p: THREE.Object3D | null = obj;
    while (p) {
      if (typeof p.userData.moduleSlot === 'string') {
        slot = p.userData.moduleSlot;
        break;
      }
      p = p.parent;
    }
    const isBody = obj.name === 'MPFB2_Body' || obj.name === 'LowPolyRes_Body' || slot === 'body';
    const isGarment = includeClothing && (slot === 'top' || slot === 'bottom');
    if (isBody || isGarment) meshes.push(obj);
  });

  if (meshes.length === 0) {
    rig.root.userData.bodyColliderProfile = profile;
    return profile;
  }

  const vWorld = new THREE.Vector3();
  const invRoot = rig.root.matrixWorld.clone().invert();
  const yPelvisMin = pHips.y - (pSpine.y - pHips.y) * 0.55;
  const yPelvisMax = (pHips.y + pSpine.y) * 0.55;
  const yWaistMax = (pSpine.y + pChest.y) * 0.58;
  const yChestMax = pNeck.y - 0.01;
  const maxCoreX = Math.max(
    Math.abs(limbSegments.upperArmL.a.x) * 1.35,
    profile.core.pelvis.radii.x * 1.9,
    0.42
  );

  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!pos || pos.count === 0) continue;
    const isSkinned = mesh instanceof THREE.SkinnedMesh && Boolean(mesh.skeleton);
    if (isSkinned) {
      mesh.skeleton.update();
    }
    const skinIndex = mesh.geometry.attributes.skinIndex as THREE.BufferAttribute | undefined;
    const skinWeight = mesh.geometry.attributes.skinWeight as THREE.BufferAttribute | undefined;
    const stride = Math.max(1, Math.floor(pos.count / 2400));

    for (let i = 0; i < pos.count; i += stride) {
      vWorld.fromBufferAttribute(pos, i);
      if (isSkinned) {
        (mesh as THREE.SkinnedMesh).applyBoneTransform(i, vWorld);
      }
      vWorld.applyMatrix4(mesh.matrixWorld).applyMatrix4(invRoot);

      // Identify dominant bone if skinned
      let domName = '';
      if (skinIndex && skinWeight) {
        let bestW = -1;
        let bestIdx = 0;
        for (let k = 0; k < 4; k++) {
          const w = skinWeight.getComponent(i, k);
          if (w > bestW) {
            bestW = w;
            bestIdx = skinIndex.getComponent(i, k);
          }
        }
        domName = boneMap.get(bestIdx) ?? '';
      }

      // Classify limb vertices
      let limbKey = '';
      if (domName === 'UpperArm_L' || domName === 'UpperArmRoll_L') limbKey = 'upperArmL';
      else if (domName === 'Forearm_L' || domName === 'ElbowRoll_L' || domName === 'WristRoll_L') limbKey = 'forearmL';
      else if (domName === 'UpperArm_R' || domName === 'UpperArmRoll_R') limbKey = 'upperArmR';
      else if (domName === 'Forearm_R' || domName === 'ElbowRoll_R' || domName === 'WristRoll_R') limbKey = 'forearmR';
      else if (domName === 'Thigh_L') limbKey = 'thighL';
      else if (domName === 'Shin_L' || domName === 'KneeRoll_L') limbKey = 'shinL';
      else if (domName === 'Thigh_R') limbKey = 'thighR';
      else if (domName === 'Shin_R' || domName === 'KneeRoll_R') limbKey = 'shinR';

      if (limbKey) {
        const seg = limbSegments[limbKey];
        const t = _tmpV.subVectors(vWorld, seg.a).dot(seg.ab) / seg.lenSq;
        const tMin = limbKey === 'upperArmL' || limbKey === 'upperArmR' ? 0.22 : 0.12;
        if (t >= tMin && t <= 0.92) {
          _tmpV2.copy(seg.a).addScaledVector(seg.ab, t);
          const radial = vWorld.distanceTo(_tmpV2);
          if (radial > 0.01 && radial < 0.22) {
            if (t < 0.55) limbBuckets[limbKey].r0.push(radial);
            else limbBuckets[limbKey].r1.push(radial);
          }
        }
        continue;
      }

      // Classify torso & head core vertices (filter out arm outliers by X bound)
      const absX = Math.abs(vWorld.x - pHips.x);
      if (domName === 'Head' || vWorld.y >= pHead.y) {
        if (absX < 0.22) {
          coreSamples.head.x.push(absX);
          coreSamples.head.z.push(Math.abs(vWorld.z - pHead.z));
        }
      } else if (
        absX <= maxCoreX &&
        (domName === 'Hips' || domName === 'Spine' || domName === 'Chest' || domName === '')
      ) {
        if (vWorld.y >= yPelvisMin && vWorld.y < yPelvisMax) {
          coreSamples.pelvis.x.push(absX);
          coreSamples.pelvis.zMin.push(vWorld.z - pHips.z);
          coreSamples.pelvis.zMax.push(vWorld.z - pHips.z);
        } else if (vWorld.y >= yPelvisMax && vWorld.y < yWaistMax) {
          coreSamples.waist.x.push(absX);
          coreSamples.waist.zMin.push(vWorld.z - pSpine.z);
          coreSamples.waist.zMax.push(vWorld.z - pSpine.z);
        } else if (vWorld.y >= yWaistMax && vWorld.y <= yChestMax) {
          coreSamples.chest.x.push(absX);
          coreSamples.chest.zMin.push(vWorld.z - pChest.z);
          coreSamples.chest.zMax.push(vWorld.z - pChest.z);
        }
      }
    }
  }

  // Apply calibrated core ellipsoids with safe anatomical bounds
  const applyCoreFit = (
    key: 'pelvis' | 'waist' | 'chest',
    samples: { x: number[]; zMin: number[]; zMax: number[] },
    widthScale: number
  ) => {
    const def = profile.core[key];
    if (samples.x.length >= 16) {
      const rx = robustPercentile(samples.x, 0.92, def.radii.x) * widthScale;
      def.radii.x = THREE.MathUtils.clamp(rx, def.radii.x * 0.65, def.radii.x * 1.9);
    }
    if (samples.zMax.length >= 16) {
      const zFront = robustPercentile(samples.zMax, 0.94, def.radii.z);
      const zBack = robustPercentile(samples.zMin, 0.06, -def.radii.z);
      const halfZ = Math.max(0.05, (zFront - zBack) * 0.5);
      const centerZ = (zFront + zBack) * 0.5;
      def.radii.z = THREE.MathUtils.clamp(halfZ, def.radii.z * 0.65, def.radii.z * 2.1);
      def.center.z = THREE.MathUtils.clamp(centerZ, -0.08, 0.12);
    }
  };

  applyCoreFit('pelvis', coreSamples.pelvis, 0.9);
  applyCoreFit('waist', coreSamples.waist, 0.92);
  applyCoreFit('chest', coreSamples.chest, 0.9);

  if (coreSamples.head.x.length >= 12) {
    const hDef = profile.core.head;
    const rx = robustPercentile(coreSamples.head.x, 0.9, hDef.radii.x);
    const rz = robustPercentile(coreSamples.head.z, 0.9, hDef.radii.z);
    hDef.radii.x = THREE.MathUtils.clamp(rx, hDef.radii.x * 0.72, hDef.radii.x * 1.45);
    hDef.radii.z = THREE.MathUtils.clamp(rz, hDef.radii.z * 0.72, hDef.radii.z * 1.45);
  }

  // Apply calibrated tapered limb capsules (tighter percentile & cap prevents loose sleeves/pants inflating radii)
  const fitLimb = (key: keyof typeof limbBuckets, def: LimbCapsuleDef, isArmLimb: boolean) => {
    const bucket = limbBuckets[key];
    const pct = isArmLimb ? 0.72 : 0.78;
    const maxScale0 = isArmLimb ? 1.38 : 1.55;
    const maxScale1 = isArmLimb ? 1.32 : 1.48;
    if (bucket.r0.length >= 10) {
      const r0 = robustPercentile(bucket.r0, pct, def.r0);
      def.r0 = THREE.MathUtils.clamp(r0, def.r0 * 0.65, def.r0 * maxScale0);
    }
    if (bucket.r1.length >= 10) {
      const r1 = robustPercentile(bucket.r1, pct, def.r1);
      def.r1 = THREE.MathUtils.clamp(r1, def.r1 * 0.62, def.r1 * maxScale1);
    }
  };

  fitLimb('upperArmL', profile.limbs.upperArmL, true);
  fitLimb('forearmL', profile.limbs.forearmL, true);
  fitLimb('upperArmR', profile.limbs.upperArmR, true);
  fitLimb('forearmR', profile.limbs.forearmR, true);
  fitLimb('thighL', profile.limbs.thighL, false);
  fitLimb('shinL', profile.limbs.shinL, false);
  fitLimb('thighR', profile.limbs.thighR, false);
  fitLimb('shinR', profile.limbs.shinR, false);

  // Compute rest-pose inner-leg clearance so natural soft-tissue thigh touch in plus-size / muscular
  // characters never triggers explosive leg abduction, while still blocking actual leg crossing.
  const restHipSep = Math.max(0.12, Math.abs(limbSegments.thighL.a.x - limbSegments.thighR.a.x));
  const restKneeSep = Math.max(0.1, Math.abs(limbSegments.thighL.b.x - limbSegments.thighR.b.x));
  const minRestLegSep = Math.min(restHipSep, restKneeSep);
  profile.medialLegMaxR = Math.min(
    Math.max(profile.limbs.thighL.r1, profile.limbs.thighR.r1),
    minRestLegSep * 0.44
  );

  // Sync hand & foot proximal radii smoothly with calibrated wrist/ankle
  profile.limbs.handL.r0 = Math.max(profile.limbs.handL.r0, profile.limbs.forearmL.r1 * 0.95);
  profile.limbs.handR.r0 = Math.max(profile.limbs.handR.r0, profile.limbs.forearmR.r1 * 0.95);
  profile.limbs.footL.r0 = Math.max(profile.limbs.footL.r0, profile.limbs.shinL.r1 * 0.95);
  profile.limbs.footR.r0 = Math.max(profile.limbs.footR.r0, profile.limbs.shinR.r1 * 0.95);

  rig.root.userData.bodyColliderProfile = profile;
  return profile;
}

/** Retrieves the calibrated profile cached on the rig or creates an anatomical default. */
export function getOrCreateBodyColliderProfile(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  includeClothing: boolean
): BodyColliderProfile {
  const cached = rig.root.userData.bodyColliderProfile as BodyColliderProfile | undefined;
  if (cached && cached.includeClothing === includeClothing) return cached;
  return buildDefaultColliderProfile(rig, metrics, includeClothing);
}

/**
 * Pre-IK spatial adaptation: smoothly projects a desired world-space IK target (e.g. hand or foot)
 * and its pole vector outside the character's live torso/head ellipsoids so 2-Bone IK naturally
 * wraps around plus-size, muscular, or broad anatomies before solving joint angles.
 */
export function adaptIkTargetToBody(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
  limbKind: 'arm' | 'leg',
  side: 1 | -1,
  margin = 0.012,
  includeClothing = true
): void {
  const profile = getOrCreateBodyColliderProfile(rig, metrics, includeClothing);
  const probeRadius =
    limbKind === 'arm'
      ? Math.max(profile.limbs.handL.r0, profile.limbs.forearmL.r1) + margin
      : Math.max(profile.limbs.footL.r0, profile.limbs.shinL.r1) + margin;

  const coreBones: Array<[THREE.Bone, EllipsoidColliderDef]> =
    limbKind === 'arm'
      ? [
          [rig.hips, profile.core.pelvis],
          [rig.spine, profile.core.waist],
          [rig.chest, profile.core.chest],
          [rig.head, profile.core.head],
        ]
      : [
          [rig.spine, profile.core.waist],
          [rig.chest, profile.core.chest],
        ];

  const contact: CollisionContact = {
    depth: 0,
    s: 0,
    t: 0,
    pointA: new THREE.Vector3(),
    pointB: new THREE.Vector3(),
    normal: new THREE.Vector3(),
  };

  for (const [bone, def] of coreBones) {
    bone.updateMatrixWorld(true);
    _invMat.copy(bone.matrixWorld).invert();
    if (
      taperedCapsuleVsEllipsoid(
        targetWorld,
        targetWorld,
        probeRadius,
        probeRadius,
        def.center,
        def.radii,
        bone.matrixWorld,
        _invMat,
        0,
        side,
        contact
      )
    ) {
      targetWorld.addScaledVector(contact.normal, contact.depth + 0.004);
      // Gently steer the elbow/knee pole outward in the same direction to avoid swivel inversion.
      poleWorld.addScaledVector(contact.normal, contact.depth * 0.65);
    }
  }
}

interface LiveCapsule {
  def: LimbCapsuleDef;
  chainIndex: 0 | 1 | 2 | 3; // 0=armL, 1=armR, 2=legL, 3=legR
  isArm: boolean;
  side: 1 | -1;
  rootBone: THREE.Bone;
  clavicleBone?: THREE.Bone;
  midBone: THREE.Bone;
  segmentBone: THREE.Bone;
  endBone: THREE.Bone;
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** True for proximal upperArm/thigh capsules where startTrim skips socket overlap. */
  isProximal: boolean;
  isDistalEnd: boolean;
}

interface LiveEllipsoid {
  id: EllipsoidColliderDef['id'];
  bone: THREE.Bone;
  def: EllipsoidColliderDef;
  invMatrix: THREE.Matrix4;
}

interface ChainContactAccum {
  depth: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  capsule: LiveCapsule;
  s: number;
}

/**
 * Applies a damped world-space rotational impulse to a bone so `contactPoint` shifts
 * along `normal` by `displacement` meters, bounded by `maxAngle` per XPBD iteration.
 */
function applyDampedJointImpulse(
  bone: THREE.Bone,
  contactPoint: THREE.Vector3,
  normal: THREE.Vector3,
  displacement: number,
  maxAngle: number
): boolean {
  if (displacement <= 1e-5 || !bone.parent) return false;
  bone.getWorldPosition(_pivot);
  _lever.subVectors(contactPoint, _pivot);
  const leverLenSq = _lever.lengthSq();
  if (leverLenSq < 1e-5) return false;

  _axis.crossVectors(_lever, normal);
  const axisLen = _axis.length();
  if (axisLen < 1e-5) return false;

  bone.parent.getWorldQuaternion(_parentQuat);
  _parentInv.copy(_parentQuat).invert();
  _axis.divideScalar(axisLen).applyQuaternion(_parentInv).normalize();

  // Exact angular step with minimum effective lever arm (18 cm) so proximal contacts near a
  // hip/shoulder socket never amplify into explosive joint rotations.
  const effectiveLeverSq = Math.max(leverLenSq, 0.0324);
  const rawAngle = (displacement * axisLen) / effectiveLeverSq;
  const angle = Math.min(maxAngle, rawAngle);
  if (angle <= 1e-5) return false;

  _deltaQuat.setFromAxisAngle(_axis, angle);
  bone.quaternion.premultiply(_deltaQuat).normalize();
  return true;
}

/**
 * Enforces anatomical hinge limits on elbows & knees after collision impulses so
 * limbs never hyperextend backwards or bend sideways unnaturally.
 */
function enforceAnatomicalHingeLimits(rig: HumanoidRig): void {
  // Elbows flex forward (-X in canonical space: -2.45 rad .. +0.12 rad)
  for (const elbow of [rig.forearmL, rig.forearmR]) {
    _eulerClamp.setFromQuaternion(elbow.quaternion, 'XYZ');
    const cx = THREE.MathUtils.clamp(_eulerClamp.x, -2.48, 0.14);
    const cz = THREE.MathUtils.clamp(_eulerClamp.z, -0.45, 0.45);
    if (cx !== _eulerClamp.x || cz !== _eulerClamp.z) {
      _eulerClamp.x = cx;
      _eulerClamp.z = cz;
      elbow.quaternion.setFromEuler(_eulerClamp).normalize();
    }
  }
  // Knees flex backward (+X in canonical space: -0.04 rad .. +2.52 rad)
  for (const knee of [rig.shinL, rig.shinR]) {
    _eulerClamp.setFromQuaternion(knee.quaternion, 'XYZ');
    const cx = THREE.MathUtils.clamp(_eulerClamp.x, -0.04, 2.52);
    const cz = THREE.MathUtils.clamp(_eulerClamp.z, -0.22, 0.22);
    if (cx !== _eulerClamp.x || cz !== _eulerClamp.z) {
      _eulerClamp.x = cx;
      _eulerClamp.z = cz;
      knee.quaternion.setFromEuler(_eulerClamp).normalize();
    }
  }
}

/**
 * Full-body XPBD-inspired articulated self-collision physics solver.
 *
 * Detects and smoothly resolves overlaps across ALL non-adjacent body parts:
 *  - Arms & hands vs Torso (pelvis, waist, chest, neck, head)
 *  - Left arm/hand vs Right arm/hand
 *  - Arms & hands vs Legs & feet (both same-side and cross-side)
 *  - Left leg/foot vs Right leg/foot (with sagittal midline anti-crossing guard)
 *  - Shins & feet vs Torso/Head (high kicks / extreme poses)
 *  - All limbs vs Ground plane (`floorY`)
 *  - All limbs vs External scene obstacles (satchels, props)
 */
export function solveBodySelfCollisions(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  options: PoseCollisionSettings
): number {
  if (!options.enabled || metrics.voxel) return 0;

  const profile = getOrCreateBodyColliderProfile(rig, metrics, options.clothing);
  const margin = THREE.MathUtils.clamp(options.margin ?? 0.01, 0, 0.05);
  const floorY = options.floorY ?? 0.004;
  const COMPLIANCE = 0.08; // Soft XPBD compliance for smooth spatial sliding without jitter
  const MAX_ITERATIONS = 10;

  const capsules: LiveCapsule[] = [
    // Left arm (chain 0)
    {
      def: profile.limbs.upperArmL,
      chainIndex: 0,
      isArm: true,
      side: 1,
      rootBone: rig.upperArmL,
      clavicleBone: rig.shoulderL,
      midBone: rig.forearmL,
      segmentBone: rig.upperArmL,
      endBone: rig.forearmL,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: true,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.forearmL,
      chainIndex: 0,
      isArm: true,
      side: 1,
      rootBone: rig.upperArmL,
      clavicleBone: rig.shoulderL,
      midBone: rig.forearmL,
      segmentBone: rig.forearmL,
      endBone: rig.handL,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.handL,
      chainIndex: 0,
      isArm: true,
      side: 1,
      rootBone: rig.upperArmL,
      clavicleBone: rig.shoulderL,
      midBone: rig.forearmL,
      segmentBone: rig.forearmL,
      endBone: rig.handL,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: true,
    },
    // Right arm (chain 1)
    {
      def: profile.limbs.upperArmR,
      chainIndex: 1,
      isArm: true,
      side: -1,
      rootBone: rig.upperArmR,
      clavicleBone: rig.shoulderR,
      midBone: rig.forearmR,
      segmentBone: rig.upperArmR,
      endBone: rig.forearmR,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: true,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.forearmR,
      chainIndex: 1,
      isArm: true,
      side: -1,
      rootBone: rig.upperArmR,
      clavicleBone: rig.shoulderR,
      midBone: rig.forearmR,
      segmentBone: rig.forearmR,
      endBone: rig.handR,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.handR,
      chainIndex: 1,
      isArm: true,
      side: -1,
      rootBone: rig.upperArmR,
      clavicleBone: rig.shoulderR,
      midBone: rig.forearmR,
      segmentBone: rig.forearmR,
      endBone: rig.handR,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: true,
    },
    // Left leg (chain 2)
    {
      def: profile.limbs.thighL,
      chainIndex: 2,
      isArm: false,
      side: 1,
      rootBone: rig.thighL,
      midBone: rig.shinL,
      segmentBone: rig.thighL,
      endBone: rig.shinL,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: true,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.shinL,
      chainIndex: 2,
      isArm: false,
      side: 1,
      rootBone: rig.thighL,
      midBone: rig.shinL,
      segmentBone: rig.shinL,
      endBone: rig.footL,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.footL,
      chainIndex: 2,
      isArm: false,
      side: 1,
      rootBone: rig.thighL,
      midBone: rig.shinL,
      segmentBone: rig.shinL,
      endBone: rig.footL,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: true,
    },
    // Right leg (chain 3)
    {
      def: profile.limbs.thighR,
      chainIndex: 3,
      isArm: false,
      side: -1,
      rootBone: rig.thighR,
      midBone: rig.shinR,
      segmentBone: rig.thighR,
      endBone: rig.shinR,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: true,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.shinR,
      chainIndex: 3,
      isArm: false,
      side: -1,
      rootBone: rig.thighR,
      midBone: rig.shinR,
      segmentBone: rig.shinR,
      endBone: rig.footR,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: false,
    },
    {
      def: profile.limbs.footR,
      chainIndex: 3,
      isArm: false,
      side: -1,
      rootBone: rig.thighR,
      midBone: rig.shinR,
      segmentBone: rig.shinR,
      endBone: rig.footR,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      isProximal: false,
      isDistalEnd: true,
    },
  ];

  const coreEllipsoids: LiveEllipsoid[] = [
    { id: 'pelvis', bone: rig.hips, def: profile.core.pelvis, invMatrix: new THREE.Matrix4() },
    { id: 'waist', bone: rig.spine, def: profile.core.waist, invMatrix: new THREE.Matrix4() },
    { id: 'chest', bone: rig.chest, def: profile.core.chest, invMatrix: new THREE.Matrix4() },
    { id: 'neck', bone: rig.neck, def: profile.core.neck, invMatrix: new THREE.Matrix4() },
    { id: 'head', bone: rig.head, def: profile.core.head, invMatrix: new THREE.Matrix4() },
  ];

  const externalObstacles = (options.obstacles ?? []).map((obs) => {
    let attachedRoot: THREE.Bone | undefined;
    for (let p = obs.parent; p; p = p.parent ?? undefined) {
      if (
        p instanceof THREE.Bone &&
        (p === rig.upperArmL || p === rig.upperArmR || p === rig.thighL || p === rig.thighR)
      ) {
        attachedRoot = p;
        break;
      }
    }
    return { obs, attachedRoot, invMatrix: new THREE.Matrix4() };
  });

  const scratchContact: CollisionContact = {
    depth: 0,
    s: 0,
    t: 0,
    pointA: new THREE.Vector3(),
    pointB: new THREE.Vector3(),
    normal: new THREE.Vector3(),
  };

  let maxResidualDepth = 0;
  let torsoArmCorrectionsL = 0;
  let torsoArmCorrectionsR = 0;

  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    rig.root.updateMatrixWorld(true);

    // Refresh live world-space capsule endpoints (with proximal socket trim)
    for (const cap of capsules) {
      if (cap.isDistalEnd && cap.def.tipLocal) {
        cap.a.setFromMatrixPosition(cap.endBone.matrixWorld);
        cap.b.copy(cap.def.tipLocal).applyMatrix4(cap.endBone.matrixWorld);
      } else {
        cap.a.setFromMatrixPosition(cap.segmentBone.matrixWorld);
        cap.b.setFromMatrixPosition(cap.endBone.matrixWorld);
        if (cap.def.startTrim > 0) {
          cap.a.lerp(cap.b, cap.def.startTrim);
        }
      }
    }

    for (const core of coreEllipsoids) {
      core.invMatrix.copy(core.bone.matrixWorld).invert();
    }
    for (const ext of externalObstacles) {
      if (ext.obs.parent) {
        ext.obs.parent.updateWorldMatrix(true, false);
        ext.invMatrix.copy(ext.obs.parent.matrixWorld).invert();
      }
    }

    _sideAxis.set(1, 0, 0).transformDirection(rig.hips.matrixWorld).normalize();
    _hipsWorldPos.setFromMatrixPosition(rig.hips.matrixWorld);

    const bestPerChain: Array<ChainContactAccum | null> = [null, null, null, null];
    const recordContact = (
      cap: LiveCapsule,
      depth: number,
      point: THREE.Vector3,
      normal: THREE.Vector3,
      s: number
    ) => {
      if (depth <= 0.0008) return;
      const prev = bestPerChain[cap.chainIndex];
      if (!prev || depth > prev.depth) {
        bestPerChain[cap.chainIndex] = {
          depth,
          point: point.clone(),
          normal: normal.clone(),
          capsule: cap,
          s,
        };
      }
    };

    // 1. Limbs vs Core Ellipsoids (pelvis, waist, chest, neck, head)
    for (const cap of capsules) {
      const r0 = cap.isProximal ? THREE.MathUtils.lerp(cap.def.r0, cap.def.r1, cap.def.startTrim) : cap.def.r0;
      const r1 = cap.def.r1;
      for (const core of coreEllipsoids) {
        // Skip anatomical socket neighbors so shoulders/hips never fight their own sockets
        if (cap.isArm && cap.isProximal && core.id === 'neck') continue;
        if (!cap.isArm && cap.isProximal && (core.id === 'pelvis' || core.id === 'waist' || core.id === 'chest' || core.id === 'neck' || core.id === 'head')) continue;
        if (!cap.isArm && !cap.isProximal && (core.id === 'pelvis' || core.id === 'neck')) continue;

        // Upper arm distal half still checks chest/waist/pelvis so adduction wraps around ribs!
        const hit = taperedCapsuleVsEllipsoid(
          cap.a,
          cap.b,
          r0,
          r1,
          core.def.center,
          core.def.radii,
          core.bone.matrixWorld,
          core.invMatrix,
          margin,
          cap.side,
          scratchContact
        );
        if (hit) {
          // For upperArm near shoulder vs chest, dampen near s=0 to keep deltoid seam smooth
          const weight = cap.isArm && cap.isProximal && core.id === 'chest' ? THREE.MathUtils.smoothstep(scratchContact.s, 0.05, 0.5) : 1;
          if (weight > 0.05) {
            if (cap.isArm && (core.id === 'chest' || core.id === 'waist' || core.id === 'pelvis')) {
              if (cap.side > 0) torsoArmCorrectionsL++;
              else torsoArmCorrectionsR++;
            }
            recordContact(cap, scratchContact.depth * weight, scratchContact.pointA, scratchContact.normal, scratchContact.s);
          }
        }
      }

      // External scene/prop obstacles
      for (const ext of externalObstacles) {
        if (ext.attachedRoot === cap.rootBone) continue;
        if (
          taperedCapsuleVsEllipsoid(
            cap.a,
            cap.b,
            r0,
            r1,
            ext.obs.center,
            ext.obs.radii,
            ext.obs.parent ? ext.obs.parent.matrixWorld : null,
            ext.obs.parent ? ext.invMatrix : null,
            margin,
            cap.side,
            scratchContact
          )
        ) {
          recordContact(cap, scratchContact.depth, scratchContact.pointA, scratchContact.normal, scratchContact.s);
        }
      }

      // Ground plane contact (prevents hands, forearms, elbows, shins, and feet from penetrating floor)
      if (cap.isArm || cap.isDistalEnd) {
        const minY = Math.min(cap.a.y - r0, cap.b.y - r1);
        if (minY < floorY) {
          const depth = floorY - minY;
          const useB = cap.b.y - r1 < cap.a.y - r0;
          _tmpV.copy(useB ? cap.b : cap.a);
          _tmpV2.set(0, 1, 0);
          recordContact(cap, depth * 0.9, _tmpV, _tmpV2, useB ? 1 : 0);
        }
      }
    }

    // 2. Limb vs Limb Tapered Capsule Pairs (Arm-Arm, Arm-Leg, Leg-Leg)
    for (let i = 0; i < capsules.length; i++) {
      const capA = capsules[i];
      const rA0 = capA.isProximal ? THREE.MathUtils.lerp(capA.def.r0, capA.def.r1, capA.def.startTrim) : capA.def.r0;
      const rA1 = capA.def.r1;

      for (let j = i + 1; j < capsules.length; j++) {
        const capB = capsules[j];
        // Skip capsules belonging to the same limb chain (adjacent segments share elbow/knee/wrist/ankle)
        if (capA.chainIndex === capB.chainIndex) continue;

        const rB0 = capB.isProximal ? THREE.MathUtils.lerp(capB.def.r0, capB.def.r1, capB.def.startTrim) : capB.def.r0;
        const rB1 = capB.def.r1;

        const isLegLeg = !capA.isArm && !capB.isArm;
        const rA0Eff = isLegLeg ? Math.min(rA0, profile.medialLegMaxR) : rA0;
        const rA1Eff = isLegLeg ? Math.min(rA1, profile.medialLegMaxR) : rA1;
        const rB0Eff = isLegLeg ? Math.min(rB0, profile.medialLegMaxR) : rB0;
        const rB1Eff = isLegLeg ? Math.min(rB1, profile.medialLegMaxR) : rB1;
        const pairMargin = isLegLeg ? margin * 0.25 : margin * 0.85;

        if (
          taperedCapsuleVsTaperedCapsule(
            capA.a,
            capA.b,
            rA0Eff,
            rA1Eff,
            capB.a,
            capB.b,
            rB0Eff,
            rB1Eff,
            pairMargin,
            scratchContact
          )
        ) {
          // Sagittal anti-crossing guard for Leg-Leg overlaps so legs separate cleanly to their own anatomical side
          if (!capA.isArm && !capB.isArm) {
            const relSide = _tmpV.subVectors(scratchContact.pointA, scratchContact.pointB).dot(_sideAxis) * capA.side;
            if (relSide <= 0.005) {
              scratchContact.normal.copy(_sideAxis).multiplyScalar(capA.side);
            } else {
              // Bias slightly laterally so legs open outward naturally rather than fighting fore/aft
              scratchContact.normal.addScaledVector(_sideAxis, capA.side * 0.35).normalize();
            }
          }

          // Bilateral XPBD inverse-mass weighting:
          // - Arm vs Arm: equal 50/50 split (or distal yields more)
          // - Arm vs Leg: arm yields ~80%, leg yields ~20% so standing balance stays rock solid!
          // - Leg vs Leg: equal 50/50 split
          let wA = capA.def.invMass;
          let wB = capB.def.invMass;
          if (capA.isArm && !capB.isArm) {
            wA *= 2.6;
            wB *= 0.5;
          } else if (!capA.isArm && capB.isArm) {
            wA *= 0.5;
            wB *= 2.6;
          }
          const wSum = wA + wB + COMPLIANCE;
          const dispA = (scratchContact.depth * wA) / wSum;
          const dispB = (scratchContact.depth * wB) / wSum;

          recordContact(capA, dispA, scratchContact.pointA, scratchContact.normal, scratchContact.s);
          _tmpV2.copy(scratchContact.normal).negate();
          recordContact(capB, dispB, scratchContact.pointB, _tmpV2, scratchContact.t);
        }
      }
    }

    maxResidualDepth = 0;
    let movedAny = false;

    for (const contact of bestPerChain) {
      if (!contact) continue;
      if (contact.depth > maxResidualDepth) maxResidualDepth = contact.depth;

      const { capsule, point, normal, depth } = contact;
      // XPBD damped relaxation factor (stronger early, silky settling in later passes)
      const relax = iter < 4 ? 0.88 : 0.72;
      const disp = depth * relax;

      if (capsule.isProximal) {
        if (capsule.clavicleBone) {
          applyDampedJointImpulse(capsule.clavicleBone, point, normal, disp * 0.2, 0.05);
        }
        movedAny = applyDampedJointImpulse(capsule.rootBone, point, normal, disp * 0.95, 0.15) || movedAny;
      } else {
        // Distribute correction across clavicle -> shoulder/hip -> elbow/knee so the whole limb adapts organically
        if (capsule.clavicleBone) {
          applyDampedJointImpulse(capsule.clavicleBone, point, normal, disp * 0.12, 0.04);
        }
        const rootMoved = applyDampedJointImpulse(capsule.rootBone, point, normal, disp * 0.65, 0.13);
        const midMoved = applyDampedJointImpulse(capsule.midBone, point, normal, disp * (rootMoved ? 0.42 : 0.92), 0.14);
        movedAny = rootMoved || midMoved || movedAny;
      }
    }

    if (!movedAny || maxResidualDepth < 0.001) {
      break;
    }

    enforceAnatomicalHingeLimits(rig);
  }

  lastTorsoArmCorrections.set(rig, {
    left: torsoArmCorrectionsL,
    right: torsoArmCorrectionsR,
  });

  rig.root.updateMatrixWorld(true);
  return maxResidualDepth;
}

const lastTorsoArmCorrections = new WeakMap<HumanoidRig, { left: number; right: number }>();

export interface OverlayEllipsoidItem {
  id: TorsoZoneId;
  matrixWorld: THREE.Matrix4;
  centerLocal: THREE.Vector3;
  radii: THREE.Vector3;
}

export interface OverlayCapsuleItem {
  side: 'left' | 'right';
  segment: UpperLimbSegmentId;
  a: THREE.Vector3;
  b: THREE.Vector3;
  r0: number;
  r1: number;
  status: CollisionValidationStatus;
}

export interface OverlayWitnessPair {
  side: 'left' | 'right';
  armPoint: THREE.Vector3;
  torsoPoint: THREE.Vector3;
  clearanceMeters: number;
  status: CollisionValidationStatus;
}

export interface TorsoArmOverlaySnapshot {
  torsoEllipsoids: OverlayEllipsoidItem[];
  armCapsules: OverlayCapsuleItem[];
  witnesses: [OverlayWitnessPair, OverlayWitnessPair];
}

export interface TorsoUpperLimbValidationResult {
  telemetry: TorsoArmCollisionTelemetry;
  overlay: TorsoArmOverlaySnapshot;
}

const _valLocalA = new THREE.Vector3();
const _valLocalB = new THREE.Vector3();
const _valBestLocal = new THREE.Vector3();
const _valSurfLocal = new THREE.Vector3();
const _valInvMat = new THREE.Matrix4();

/**
 * Computes signed surface-to-surface clearance (in meters) between a tapered arm capsule [a, b]
 * and a bone-attached torso ellipsoid. Positive = separated; <= 0 = touching or penetrating.
 */
function signedCapsuleEllipsoidClearance(
  aWorld: THREE.Vector3,
  bWorld: THREE.Vector3,
  r0: number,
  r1: number,
  ellipCenterLocal: THREE.Vector3,
  ellipRadii: THREE.Vector3,
  boneMatrixWorld: THREE.Matrix4,
  minS = 0,
  outArmWorld?: THREE.Vector3,
  outTorsoWorld?: THREE.Vector3
): number {
  _valInvMat.copy(boneMatrixWorld).invert();
  _valLocalA.copy(aWorld).applyMatrix4(_valInvMat).sub(ellipCenterLocal);
  _valLocalB.copy(bWorld).applyMatrix4(_valInvMat).sub(ellipCenterLocal);

  const rx = Math.max(1e-4, ellipRadii.x);
  const ry = Math.max(1e-4, ellipRadii.y);
  const rz = Math.max(1e-4, ellipRadii.z);

  const evalSigned = (s: number): number => {
    const lx = THREE.MathUtils.lerp(_valLocalA.x, _valLocalB.x, s);
    const ly = THREE.MathUtils.lerp(_valLocalA.y, _valLocalB.y, s);
    const lz = THREE.MathUtils.lerp(_valLocalA.z, _valLocalB.z, s);
    const rad = THREE.MathUtils.lerp(r0, r1, s);

    // First-order exact Euclidean SDF of an axis-aligned ellipsoid:
    // f(p) = (k0 - 1) * k0 / k1  where k0 = |p / r|, k1 = |p / r^2| (Inigo Quilez formula)
    const k0 = Math.hypot(lx / rx, ly / ry, lz / rz);
    if (k0 < 1e-6) {
      return -Math.min(rx, ry, rz) - rad;
    }
    const k1 = Math.hypot(lx / (rx * rx), ly / (ry * ry), lz / (rz * rz));
    const sdfEllipsoid = k1 > 1e-6 ? ((k0 - 1) * k0) / k1 : (k0 - 1) * Math.min(rx, ry, rz);
    return sdfEllipsoid - rad;
  };

  let bestS = minS;
  let bestDist = Infinity;
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const s = THREE.MathUtils.lerp(minS, 1, i / steps);
    const d = evalSigned(s);
    if (d < bestDist) {
      bestDist = d;
      bestS = s;
    }
  }

  let bracket = (1 - minS) / (steps * 2);
  for (let iter = 0; iter < 3; iter++) {
    const sLo = Math.max(minS, bestS - bracket);
    const sHi = Math.min(1, bestS + bracket);
    const dLo = evalSigned(sLo);
    const dHi = evalSigned(sHi);
    if (dLo < bestDist) {
      bestDist = dLo;
      bestS = sLo;
    }
    if (dHi < bestDist) {
      bestDist = dHi;
      bestS = sHi;
    }
    bracket *= 0.5;
  }

  if (outArmWorld || outTorsoWorld) {
    _valBestLocal.lerpVectors(_valLocalA, _valLocalB, bestS);
    const k0 = Math.hypot(_valBestLocal.x / rx, _valBestLocal.y / ry, _valBestLocal.z / rz);
    if (k0 > 1e-6) {
      _valSurfLocal.copy(_valBestLocal).divideScalar(k0);
    } else {
      _valSurfLocal.set(rx, 0, 0);
    }
    _valBestLocal.add(ellipCenterLocal);
    _valSurfLocal.add(ellipCenterLocal);
    if (outArmWorld) outArmWorld.copy(_valBestLocal).applyMatrix4(boneMatrixWorld);
    if (outTorsoWorld) outTorsoWorld.copy(_valSurfLocal).applyMatrix4(boneMatrixWorld);
  }

  return bestDist;
}

function classifyClearance(clearanceMm: number, correctedContacts: number): CollisionValidationStatus {
  if (clearanceMm <= 2.0 || (correctedContacts > 0 && clearanceMm <= 3.5)) return 'contact';
  if (clearanceMm <= 9.0) return 'proximity';
  return 'clear';
}

/**
 * Measures real-time surface-to-surface clearance and contact state between torso zones
 * (pelvis, waist, chest) and upper-limb segments (upper arm, forearm, hand) for both sides.
 * Powers both the live Check Panel validation UI and the optional 3D collision overlay.
 */
export function measureTorsoUpperLimbValidation(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  includeClothing = false,
  _margin = 0.012
): TorsoUpperLimbValidationResult {
  rig.root.updateMatrixWorld(true);
  const profile = getOrCreateBodyColliderProfile(rig, metrics, includeClothing);
  const corrections = lastTorsoArmCorrections.get(rig) ?? { left: 0, right: 0 };

  const torsoDefs: Array<{ id: TorsoZoneId; bone: THREE.Bone; def: EllipsoidColliderDef }> = [
    { id: 'pelvis', bone: rig.hips, def: profile.core.pelvis },
    { id: 'waist', bone: rig.spine, def: profile.core.waist },
    { id: 'chest', bone: rig.chest, def: profile.core.chest },
  ];

  const torsoEllipsoids: OverlayEllipsoidItem[] = torsoDefs.map((t) => ({
    id: t.id,
    matrixWorld: t.bone.matrixWorld.clone(),
    centerLocal: t.def.center.clone(),
    radii: t.def.radii.clone(),
  }));

  const makeArmSegments = (side: 'left' | 'right') => {
    const isL = side === 'left';
    const upperBone = isL ? rig.upperArmL : rig.upperArmR;
    const foreBone = isL ? rig.forearmL : rig.forearmR;
    const handBone = isL ? rig.handL : rig.handR;
    const defs = {
      upperArm: isL ? profile.limbs.upperArmL : profile.limbs.upperArmR,
      forearm: isL ? profile.limbs.forearmL : profile.limbs.forearmR,
      hand: isL ? profile.limbs.handL : profile.limbs.handR,
    };

    const segs: Array<{
      segment: UpperLimbSegmentId;
      a: THREE.Vector3;
      b: THREE.Vector3;
      r0: number;
      r1: number;
      isProximal: boolean;
    }> = [];

    // Upper arm (trimmed away from shoulder socket)
    const uA = new THREE.Vector3().setFromMatrixPosition(upperBone.matrixWorld);
    const uB = new THREE.Vector3().setFromMatrixPosition(foreBone.matrixWorld);
    uA.lerp(uB, defs.upperArm.startTrim);
    segs.push({
      segment: 'upperArm',
      a: uA,
      b: uB,
      r0: THREE.MathUtils.lerp(defs.upperArm.r0, defs.upperArm.r1, defs.upperArm.startTrim),
      r1: defs.upperArm.r1,
      isProximal: true,
    });

    // Forearm
    const fA = new THREE.Vector3().setFromMatrixPosition(foreBone.matrixWorld);
    const fB = new THREE.Vector3().setFromMatrixPosition(handBone.matrixWorld);
    segs.push({
      segment: 'forearm',
      a: fA,
      b: fB,
      r0: defs.forearm.r0,
      r1: defs.forearm.r1,
      isProximal: false,
    });

    // Hand
    const hA = new THREE.Vector3().setFromMatrixPosition(handBone.matrixWorld);
    const hB = (defs.hand.tipLocal ? defs.hand.tipLocal.clone() : new THREE.Vector3(0, -0.09, 0)).applyMatrix4(
      handBone.matrixWorld
    );
    segs.push({
      segment: 'hand',
      a: hA,
      b: hB,
      r0: defs.hand.r0,
      r1: defs.hand.r1,
      isProximal: false,
    });

    return segs;
  };

  const armCapsules: OverlayCapsuleItem[] = [];
  const tmpArmPt = new THREE.Vector3();
  const tmpTorsoPt = new THREE.Vector3();

  const evaluateSide = (
    side: 'left' | 'right',
    correctedCount: number
  ): { sideTelemetry: ArmTorsoValidationSide; witness: OverlayWitnessPair } => {
    const segs = makeArmSegments(side);
    let bestDist = Infinity;
    let bestSeg: UpperLimbSegmentId = 'hand';
    let bestZone: TorsoZoneId = 'waist';
    const bestArmPt = new THREE.Vector3();
    const bestTorsoPt = new THREE.Vector3();

    for (const seg of segs) {
      let segMinDist = Infinity;
      for (const torso of torsoDefs) {
        // Ignore proximal shoulder-socket / armpit junction against chest (deltoid blends into thorax)
        const minS = seg.isProximal && torso.id === 'chest' ? 0.5 : 0;
        const d = signedCapsuleEllipsoidClearance(
          seg.a,
          seg.b,
          seg.r0,
          seg.r1,
          torso.def.center,
          torso.def.radii,
          torso.bone.matrixWorld,
          minS,
          tmpArmPt,
          tmpTorsoPt
        );
        if (d < segMinDist) segMinDist = d;
        if (d < bestDist) {
          bestDist = d;
          bestSeg = seg.segment;
          bestZone = torso.id;
          bestArmPt.copy(tmpArmPt);
          bestTorsoPt.copy(tmpTorsoPt);
        }
      }

      const segMm = Math.round(segMinDist * 1000 * 10) / 10;
      armCapsules.push({
        side,
        segment: seg.segment,
        a: seg.a,
        b: seg.b,
        r0: seg.r0,
        r1: seg.r1,
        status: classifyClearance(segMm, seg.segment === bestSeg ? correctedCount : 0),
      });
    }

    const clearanceMm = Math.round(bestDist * 1000 * 10) / 10;
    const status = classifyClearance(clearanceMm, correctedCount);
    return {
      sideTelemetry: {
        status,
        clearanceMm,
        closestSegment: bestSeg,
        closestTorsoZone: bestZone,
        correctedContacts: correctedCount,
      },
      witness: {
        side,
        armPoint: bestArmPt,
        torsoPoint: bestTorsoPt,
        clearanceMeters: bestDist,
        status,
      },
    };
  };

  const leftRes = evaluateSide('left', corrections.left);
  const rightRes = evaluateSide('right', corrections.right);

  const minClearanceMm = Math.min(leftRes.sideTelemetry.clearanceMm, rightRes.sideTelemetry.clearanceMm);
  const activeCorrections = corrections.left + corrections.right;
  const overallStatus: CollisionValidationStatus =
    leftRes.sideTelemetry.status === 'contact' || rightRes.sideTelemetry.status === 'contact'
      ? 'contact'
      : leftRes.sideTelemetry.status === 'proximity' || rightRes.sideTelemetry.status === 'proximity'
        ? 'proximity'
        : 'clear';

  return {
    telemetry: {
      overallStatus,
      minClearanceMm,
      activeCorrections,
      left: leftRes.sideTelemetry,
      right: rightRes.sideTelemetry,
    },
    overlay: {
      torsoEllipsoids,
      armCapsules,
      witnesses: [leftRes.witness, rightRes.witness],
    },
  };
}
