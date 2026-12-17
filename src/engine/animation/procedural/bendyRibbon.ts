import * as THREE from 'three';
import type { PostureType } from '../../../types/character';
import type { HumanoidRig } from '../../rigSystem';
import type { BendySpineInput } from './types';

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _qPelvis = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();

/**
 * Evaluates a cubic Hermite scalar curve h(u) with start value p0, end value p1,
 * and endpoint tangents m0, m1 for u in [0, 1].
 */
export function hermiteScalar(u: number, p0: number, m0: number, p1: number, m1: number): number {
  const t = THREE.MathUtils.clamp(u, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
}

function softLimitAngle(angle: number, maxAbs: number): number {
  if (maxAbs <= 1e-4) return 0;
  return maxAbs * Math.tanh(angle / maxAbs);
}

/**
 * Computes incremental Bendy Spine Euler deltas across [hips, spine, chest, neck]
 * using a C1 Hermite curve + progressive overlapping-action wave (hips -> spine -> chest -> neck)
 * with soft anatomical clamps so torso arcs bend organically without lumbar/cervical kinking.
 */
export function sampleBendySpineAngles(input: BendySpineInput): {
  hips: [number, number, number];
  spine: [number, number, number];
  chest: [number, number, number];
  neck: [number, number, number];
} {
  const b = THREE.MathUtils.clamp(input.bendyStrength, 0, 1);

  // Posture bias distributed smoothly along the spline.
  let postSpineX = 0;
  let postChestX = 0;
  let postNeckX = 0;
  let postRoll = 0;
  if (input.posture === 'heroic') {
    postSpineX = -0.055;
    postChestX = -0.05;
    postNeckX = 0.035;
  } else if (input.posture === 'relaxed') {
    postSpineX = 0.045;
    postChestX = 0.025;
    postRoll = 0.02;
  } else if (input.posture === 'slouched') {
    postSpineX = 0.11;
    postChestX = 0.085;
    postNeckX = -0.08;
  }

  // Differential rotation from pelvis to chest.
  const dPitch = input.chestPitch - input.pelvisPitch;
  const dYaw = input.chestYaw - input.pelvisYaw;
  const dRoll = input.chestRoll - input.pelvisRoll;

  // Hermite spline distribution: gentle lumbar base, fuller thoracic arc, soft neck counter-taper.
  const evalCum = (u: number, total: number): number => {
    const linear = u * total;
    const curved = hermiteScalar(u, 0, total * 0.72, total, total * 1.28);
    return THREE.MathUtils.lerp(linear, curved, b);
  };

  const uSpine = 0.42;
  const uChest = 0.85;
  const uNeck = 1.0;

  const p1 = evalCum(uSpine, dPitch);
  const p2 = evalCum(uChest, dPitch) - p1;
  const p3 = evalCum(uNeck, dPitch) - p1 - p2;

  const y1 = evalCum(uSpine, dYaw);
  const y2 = evalCum(uChest, dYaw) - y1;
  const y3 = evalCum(uNeck, dYaw) - y1 - y2;

  const r1 = evalCum(uSpine, dRoll);
  const r2 = evalCum(uChest, dRoll) - r1;
  const r3 = evalCum(uNeck, dRoll) - r1 - r2;

  // Progressive overlapping-action Bendy wave (phase lag from hips -> spine -> chest -> neck).
  const phase = input.wavePhase ?? 0;
  const ampP = (input.waveAmpPitch ?? 0) * b;
  const ampR = (input.waveAmpRoll ?? 0) * b;

  const wSpineP = Math.sin(phase - 0.38) * ampP * 0.52;
  const wChestP = Math.sin(phase - 0.92) * ampP * 0.74;
  const wNeckP = Math.sin(phase - 1.48) * ampP * 0.38;

  const wSpineR = Math.sin(phase - 0.38) * ampR * 0.48;
  const wChestR = Math.sin(phase - 0.92) * ampR * 0.68;
  const wNeckR = Math.sin(phase - 1.48) * ampR * 0.32;

  return {
    hips: [
      softLimitAngle(input.pelvisPitch, 0.52),
      softLimitAngle(input.pelvisYaw, 0.68),
      softLimitAngle(input.pelvisRoll, 0.38),
    ],
    spine: [
      softLimitAngle(p1 + postSpineX + wSpineP, 0.46),
      softLimitAngle(y1, 0.55),
      softLimitAngle(r1 + postRoll * 0.4 + wSpineR, 0.34),
    ],
    chest: [
      softLimitAngle(p2 + postChestX + wChestP, 0.48),
      softLimitAngle(y2, 0.58),
      softLimitAngle(r2 + postRoll * 0.3 + wChestR, 0.36),
    ],
    neck: [
      softLimitAngle(p3 + postNeckX + wNeckP, 0.38),
      softLimitAngle(y3, 0.52),
      softLimitAngle(r3 + postRoll * 0.3 + wNeckR, 0.3),
    ],
  };
}

/**
 * Applies the Bendy Spine Hermite spline onto `rig.hips`, `rig.spine`, `rig.chest`, and `rig.neck`.
 */
export function applyBendySpine(rig: HumanoidRig, input: BendySpineInput): void {
  const angles = sampleBendySpineAngles(input);

  _euler.set(angles.hips[0], angles.hips[1], angles.hips[2], 'YXZ');
  _qPelvis.setFromEuler(_euler);
  rig.hips.quaternion.copy(_qPelvis);

  _euler.set(angles.spine[0], angles.spine[1], angles.spine[2], 'YXZ');
  _qTarget.setFromEuler(_euler);
  rig.spine.quaternion.copy(_qTarget);

  _euler.set(angles.chest[0], angles.chest[1], angles.chest[2], 'YXZ');
  _qTarget.setFromEuler(_euler);
  rig.chest.quaternion.copy(_qTarget);

  _euler.set(angles.neck[0], angles.neck[1], angles.neck[2], 'YXZ');
  _qTarget.setFromEuler(_euler);
  rig.neck.quaternion.copy(_qTarget);

  rig.hips.updateMatrixWorld(true);
}

/**
 * Helper to create a baseline BendySpineInput with sensible zero defaults.
 */
export function createBendySpineInput(
  posture: PostureType,
  bendyStrength: number,
  overrides: Partial<BendySpineInput> = {}
): BendySpineInput {
  return {
    pelvisPitch: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    chestPitch: 0,
    chestYaw: 0,
    chestRoll: 0,
    bendyStrength,
    wavePhase: 0,
    waveAmpPitch: 0,
    waveAmpRoll: 0,
    posture,
    ...overrides,
  };
}
