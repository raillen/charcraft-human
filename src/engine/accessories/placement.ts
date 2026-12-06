import * as THREE from 'three';
import { BodyMetrics } from '../anatomy/bodyMetrics';
import { HumanoidRig } from '../rigSystem';
import { HeadwearId } from '../../types/character';

export interface ClearanceObstacle {
  position: THREE.Vector3;
  radius: number;
  label: string;
}

export interface ClearanceResult {
  position: THREE.Vector3;
  pushedBy: number;
  clear: boolean;
}

/**
 * Pushes a desired accessory position out of nearby body obstacles.
 *
 * The safe direction biases the resolution so a satchel moves backward rather
 * than sideways into the other hand. A few iterations settle cases where the
 * first push is not enough.
 */
export function resolveClearance(
  desired: THREE.Vector3,
  safeDirection: THREE.Vector3,
  obstacles: readonly ClearanceObstacle[],
  selfRadius: number,
  maxIterations = 6
): ClearanceResult {
  const pushDir = safeDirection.clone().normalize();
  const candidate = desired.clone();

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let moved = false;
    for (const obstacle of obstacles) {
      const delta = candidate.clone().sub(obstacle.position);
      const distance = delta.length();
      const minimum = selfRadius + obstacle.radius;
      if (distance >= minimum) continue;

      if (distance < 1e-5) {
        delta.copy(pushDir);
      } else {
        delta.normalize().lerp(pushDir, 0.35).normalize();
      }
      candidate.addScaledVector(delta, minimum - distance + 0.004);
      moved = true;
    }
    if (!moved) break;
  }

  const clear = obstacles.every(
    (obstacle) => candidate.distanceTo(obstacle.position) >= selfRadius + obstacle.radius
  );
  return {
    position: candidate,
    pushedBy: candidate.distanceTo(desired),
    clear,
  };
}

/**
 * Places the crossbody satchel at the small of the back, clear of both hands
 * and forearms.
 *
 * A side-hanging bag always intersects a relaxed hand: the hand hangs roughly
 * 4 cm outside the hip, exactly where the bag's inner face sits. Moving the
 * bag behind the body keeps the silhouette readable and lets the arm swing
 * without ever entering the bag volume. Returned coordinates are in the hips
 * bone's local space, matching the accessory group that owns the bag.
 */
export function resolveSatchelPlacement(
  metrics: BodyMetrics,
  rig: HumanoidRig
): ClearanceResult {
  rig.root.updateMatrixWorld(true);
  const hipsInverse = new THREE.Matrix4().copy(rig.hips.matrixWorld).invert();
  const handRadius = Math.max(0.045, metrics.handSize * 0.055);
  const forearmRadius = Math.max(0.04, metrics.armRadius * 0.9);

  const obstacles: ClearanceObstacle[] = [
    ...([rig.handL, rig.handR] as const).map((bone) => ({
      label: bone.name,
      radius: handRadius,
      position: bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(hipsInverse),
    })),
    ...([rig.forearmL, rig.forearmR] as const).map((bone) => ({
      label: bone.name,
      radius: forearmRadius,
      position: bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(hipsInverse),
    })),
  ];

  // Slightly to the character's right of the spine, resting against the lower
  // back. The bag is 19 cm wide along X, so its right edge stops short of the
  // hand line at rest; the extra margin keeps the swinging hand out too.
  const desired = new THREE.Vector3(
    -metrics.hipW * 0.14,
    metrics.torsoHeight * 0.02,
    -(metrics.torsoDepth + 0.075)
  );

  return resolveClearance(
    desired,
    new THREE.Vector3(0, 0, -1),
    obstacles,
    0.125
  );
}

/**
 * Mask top edge. With glasses the mask is pulled fully below the nose tip so
 * the nose stays visible and no frame or lens is crossed; without glasses it
 * can cover the lower nose like a surgical mask.
 */
export function resolveMaskTopY(
  eyewear: string,
  noseBridgeY: number,
  noseTipY: number,
  radius: number
): number {
  const hasGlasses = eyewear !== 'none';
  return hasGlasses
    ? Math.min(noseTipY - radius * 0.035, noseBridgeY - radius * 0.1)
    : Math.min(noseTipY + radius * 0.085, noseBridgeY + radius * 0.02);
}

/** Helmets cover the ears, so dangling earrings are hidden by the helmet mesh. */
export function areEarringsVisible(headwear: HeadwearId): boolean {
  return headwear !== 'helmet';
}

/**
 * A closed helmet covers the whole face, so any eyewear sits inside its shell
 * and would poke through as stray temples. The helmet's own visor replaces it.
 */
export function areEyewearVisible(headwear: HeadwearId): boolean {
  return headwear !== 'helmet';
}

/** The helmet shell always keeps its dark face shield. */
export function helmetHasBuiltInVisor(headwear: HeadwearId): boolean {
  return headwear === 'helmet';
}
