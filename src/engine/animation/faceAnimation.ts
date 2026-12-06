import * as THREE from 'three';
import { CharacterConfig } from '../../types/character';

/** Deterministic blink curve: fast close, brief hold, softer reopen. */
export function computeBlink(
  time: number,
  speed: number,
  amount: number,
  phase = 0
): number {
  const cycle = 4.4 / Math.max(0.1, speed);
  const local = ((time + phase) % cycle + cycle) % cycle;
  const closeDuration = 0.11;
  const holdDuration = 0.045;
  const openDuration = 0.17;
  let closure = 0;
  if (local < closeDuration) {
    closure = Math.sin((local / closeDuration) * Math.PI * 0.5);
  } else if (local < closeDuration + holdDuration) {
    closure = 1;
  } else if (local < closeDuration + holdDuration + openDuration) {
    const t = (local - closeDuration - holdDuration) / openDuration;
    closure = Math.cos(t * Math.PI * 0.5);
  }
  return THREE.MathUtils.clamp(closure * amount, 0, 1);
}

/** Universal eyelid overlay used by both textured/2D and sculpted/3D eyes. */
export function updateBlinkLids(
  root: THREE.Object3D,
  config: CharacterConfig,
  time: number,
  force = false
): void {
  const playing = config.rig.isPlaying && config.rig.animation !== 'none';
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.userData.blinkLid) return;
    const baseY = object.userData.blinkBaseY as number;
    const topY = object.userData.blinkTopY as number;
    const phase = object.userData.blinkPhase as number;
    const closure = playing || force
      ? computeBlink(time, config.eyes.blinkSpeed, config.eyes.blinkAmount, phase)
      : 0;
    object.visible = closure > 0.015;
    object.scale.y = Math.max(0.001, baseY * closure);
    object.position.y = topY * (1 - closure);
  });
}
