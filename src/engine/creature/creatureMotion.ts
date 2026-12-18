import { AnimationId, CreatureParams } from '../../types/character';
import type { HumanoidRig } from '../rigSystem';
import { isLevel2ContinuousBody, isLevel2Mermaid, isLevel2Serpent } from './creatureConfig';

export interface TailWaveSample {
  yaw: number;
  pitch: number;
  roll: number;
}

/**
 * Pure kinematic wave generator for creature tails (bovine, lupine, serpent, mermaid).
 * Separated from Three.js scene mutations so it can be deterministically unit-tested.
 */
export function evaluateTailSegmentWave(
  segmentIndex: number,
  totalSegments: number,
  timeSec: number,
  creature: CreatureParams,
  animation: AnimationId,
  isPlaying: boolean
): TailWaveSample {
  const n = Math.max(1, totalSegments);
  const u = segmentIndex / Math.max(1, n - 1); // 0 = root, 1 = tip

  const isLoco = animation === 'walk' || animation === 'jog' || animation === 'run' || animation === 'dance_groove';
  const speed = !isPlaying
    ? 0
    : animation === 'run'
      ? 7.2
      : animation === 'jog'
        ? 5.6
        : animation === 'walk'
          ? 4.1
          : animation === 'dance_groove'
            ? 5.0
            : 1.8;

  if (isLevel2Serpent(creature)) {
    // Keep proximal coil anchored near waist, propagate S-wave smoothly to tip
    const rootLock = Math.min(1, segmentIndex * 0.45);
    const amp = isPlaying ? (isLoco ? 0.14 : 0.065) : 0;
    const phase = timeSec * speed - segmentIndex * 0.85;
    return {
      yaw: Math.sin(phase) * amp * rootLock * (0.45 + u * 0.9) || 0,
      pitch: Math.cos(phase * 0.5) * amp * 0.16 * rootLock || 0,
      roll: Math.sin(phase - 0.6) * amp * 0.18 * rootLock || 0,
    };
  }

  if (isLevel2Mermaid(creature)) {
    const rootLock = Math.min(1, segmentIndex * 0.55);
    const amp = isPlaying ? (isLoco ? 0.17 : 0.075) : 0;
    const phase = timeSec * speed - segmentIndex * 0.72;
    return {
      yaw: Math.sin(phase) * amp * rootLock * (0.35 + u * 1.15) || 0,
      pitch: Math.sin(phase * 0.8) * amp * 0.42 * rootLock * u || 0,
      roll: Math.cos(phase * 0.5) * amp * 0.12 * rootLock || 0,
    };
  }

  if (creature.tailType === 'lupine') {
    const amp = isPlaying ? (isLoco ? 0.19 : 0.12) : 0;
    const phase = timeSec * (speed * 1.25) - segmentIndex * 0.52;
    return {
      yaw: Math.sin(phase) * amp * (0.55 + u * 0.85) || 0,
      pitch: Math.cos(phase * 0.5) * amp * 0.18 * u || 0,
      roll: Math.sin(phase) * amp * 0.12 || 0,
    };
  }

  if (creature.tailType === 'bovine') {
    const amp = isPlaying ? (isLoco ? 0.14 : 0.07) : 0;
    const phase = timeSec * speed - segmentIndex * 0.6;
    return {
      yaw: Math.sin(phase) * amp * (0.35 + u * 0.95) || 0,
      pitch: Math.sin(phase * 0.5 + 0.8) * amp * 0.15 * u || 0,
      roll: 0,
    };
  }

  return { yaw: 0, pitch: 0, roll: 0 };
}

/**
 * Applies traveling overlapping wave animation to `rig.tailBones` and stabilizes
 * pelvis height/sway for Level 2 continuous bodies (`naga`, `mermaid`).
 */
export function applyCreatureProceduralPose(
  rig: HumanoidRig,
  creature: CreatureParams | undefined,
  baseHipY: number,
  animation: AnimationId,
  timeSec: number,
  isPlaying: boolean
): void {
  if (!creature) return;
  const level2 = isLevel2ContinuousBody(creature);
  const hasTail = creature.tailType !== 'none' || level2;
  if (!hasTail) {
    for (const bone of rig.tailBones) {
      bone.rotation.set(0, 0, 0);
    }
    return;
  }

  // Stabilize hips bob so coiled Naga/Mermaid lower bodies never float away or dip underground
  if (level2) {
    const isLoco = animation === 'walk' || animation === 'jog' || animation === 'run';
    const sway = isPlaying ? Math.sin(timeSec * (isLoco ? 3.8 : 1.6)) * (isLoco ? 0.022 : 0.008) : 0;
    const bob = isPlaying ? Math.sin(timeSec * (isLoco ? 7.6 : 1.6)) * (isLoco ? 0.012 : 0.005) : 0;
    rig.hips.position.x = sway;
    rig.hips.position.y = baseHipY + bob;
    rig.hips.rotation.x *= 0.25;
    rig.hips.rotation.z *= 0.25;
  }

  const num = rig.tailBones.length;
  for (let i = 0; i < num; i++) {
    const w = evaluateTailSegmentWave(i, num, timeSec, creature, animation, isPlaying);
    rig.tailBones[i].rotation.set(w.pitch, w.yaw, w.roll);
  }
}
