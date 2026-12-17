import * as THREE from 'three';
import { getStyleRules } from '../../core/styleRules';
import type { CharacterConfig } from '../../types/character';
import type { HumanoidRig } from '../rigSystem';
import type { BodyMetrics } from './bodyMetrics';
import {
  solveBodySelfCollisions,
  type PoseCollisionSettings,
  type PoseObstacle,
} from './bodyCollisionPhysics';

export {
  adaptIkTargetToBody,
  buildDefaultColliderProfile,
  calibrateBodyColliders,
  closestPointsBetweenSegments,
  getOrCreateBodyColliderProfile,
  measureTorsoUpperLimbValidation,
  solveBodySelfCollisions,
  taperedCapsuleVsEllipsoid,
  taperedCapsuleVsTaperedCapsule,
  type BodyColliderProfile,
  type CollisionContact,
  type EllipsoidColliderDef,
  type LimbCapsuleDef,
  type OverlayCapsuleItem,
  type OverlayEllipsoidItem,
  type OverlayWitnessPair,
  type PoseCollisionSettings,
  type PoseObstacle,
  type SegmentClosestResult,
  type TorsoArmOverlaySnapshot,
  type TorsoUpperLimbValidationResult,
} from './bodyCollisionPhysics';

/**
 * Resolves full-body articulated self-collisions and scene obstacle contacts in the current pose.
 * Delegates to the tapered-capsule + ellipsoid XPBD physics engine in `bodyCollisionPhysics.ts`.
 */
export function resolvePoseCollisions(
  rig: HumanoidRig,
  metrics: BodyMetrics,
  options: PoseCollisionSettings
): number {
  return solveBodySelfCollisions(rig, metrics, options);
}

/**
 * Builds runtime collision settings from character config, art-style rules,
 * optional clothing/back accessory colliders, and user safety margin.
 */
export function getPoseCollisionSettings(
  config: CharacterConfig,
  rig: HumanoidRig,
  extraObstacles: readonly PoseObstacle[] = []
): PoseCollisionSettings {
  if (!getStyleRules(config.artStyle).poseCollision) {
    return { enabled: false, clothing: false, margin: 0 };
  }
  const satchel =
    config.accessories.back === 'satchel' && !config.rig.showBaseMesh
      ? rig.root.getObjectByName('satchel-bag')
      : undefined;
  return {
    enabled: config.rig.preventIntersections,
    clothing: !config.rig.showBaseMesh,
    margin: config.rig.collisionMargin,
    obstacles: satchel
      ? [
          ...extraObstacles,
          {
            parent: satchel,
            center: new THREE.Vector3(),
            radii: new THREE.Vector3(0.108, 0.111, 0.071),
          },
        ]
      : extraObstacles,
  };
}
