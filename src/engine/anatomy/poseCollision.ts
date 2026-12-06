import * as THREE from 'three';
import type { CharacterConfig } from '../../types/character';
import type { HumanoidRig } from '../rigSystem';
import type { BodyMetrics } from './bodyMetrics';

export interface PoseObstacle {
  /** Center in parent space when provided, otherwise in world space. */
  center: THREE.Vector3;
  /** Sphere or axis-aligned ellipsoid in the same space as center. */
  radii: THREE.Vector3;
  parent?: THREE.Object3D;
}

interface Sample {
  point: THREE.Vector3;
  radius: number;
  joint: THREE.Bone;
  root: THREE.Bone;
  side: -1 | 1;
  arm: boolean;
  nearSocket: boolean;
}

interface Contact {
  sample: Sample;
  normal: THREE.Vector3;
  depth: number;
}

interface BoundObstacle extends PoseObstacle {
  inverse?: THREE.Matrix4;
  attachedLimb?: THREE.Bone;
}

export interface PoseCollisionSettings {
  enabled: boolean;
  clothing: boolean;
  obstacles?: readonly PoseObstacle[];
}

const SAMPLE_FRACTIONS = [0.14, 0.32, 0.52, 0.72, 0.91] as const;

function collectSamples(rig: HumanoidRig, m: BodyMetrics, clothing: boolean): Sample[][] {
  const padding = clothing ? 0.008 : 0;
  const limbs: Sample[][] = [];
  for (const side of [1, -1] as const) {
    const left = side > 0;
    for (const arm of [true, false]) {
      const [upper, lower, end] = arm
        ? (left ? [rig.upperArmL, rig.forearmL, rig.handL] : [rig.upperArmR, rig.forearmR, rig.handR])
        : (left ? [rig.thighL, rig.shinL, rig.footL] : [rig.thighR, rig.shinR, rig.footR]);
      const a = new THREE.Vector3().setFromMatrixPosition(upper.matrixWorld);
      const b = new THREE.Vector3().setFromMatrixPosition(lower.matrixWorld);
      const c = new THREE.Vector3().setFromMatrixPosition(end.matrixWorld);
      const radius = arm ? m.armRadius : m.legRadius;
      const list: Sample[] = [];
      const add = (point: THREE.Vector3, size: number, joint: THREE.Bone, nearSocket = false) => list.push({
        point, radius: size + padding, joint, root: upper, side, arm, nearSocket,
      });
      for (const t of SAMPLE_FRACTIONS) {
        if (t >= 0.32) add(a.clone().lerp(b, t), radius * (arm ? 1.16 - 0.38 * t : 1.14 - 0.35 * t), upper, t < 0.5);
        add(b.clone().lerp(c, t), radius * (arm ? 0.92 - 0.27 * t : 0.85 - 0.29 * t), lower);
      }
      add(c, radius * (arm ? 0.66 : 0.59), lower);
      const distal = new THREE.Vector3(0, arm ? -m.handSize * 0.71 : -m.footHeight * 0.45, arm ? 0 : 0.065 * m.footSize);
      add(distal.applyMatrix4(end.matrixWorld), arm ? m.handSize * 0.41 : 0.043 * m.footSize, lower);
      limbs.push(list);
    }
  }
  return limbs;
}

function collectObstacles(rig: HumanoidRig, m: BodyMetrics, options: PoseCollisionSettings): BoundObstacle[] {
  const h = m.torsoHeight;
  const headMid = (m.totalHeight - m.hipY - h - m.neckHeight) * 0.5;
  const pad = options.clothing ? 0.018 : 0;
  const obstacles: PoseObstacle[] = [
    {
      parent: rig.hips,
      center: new THREE.Vector3(0, h * 0.125, 0),
      radii: new THREE.Vector3(m.hipW * 0.97 + pad, h * 0.265, m.torsoDepth + pad),
    },
    {
      parent: rig.spine,
      center: new THREE.Vector3(0, h * 0.136, m.torsoDepth * 0.1),
      radii: new THREE.Vector3(m.waistW + pad, h * 0.31, m.torsoDepth * 0.98 + pad),
    },
    {
      parent: rig.chest,
      center: new THREE.Vector3(0, -h * 0.079, m.torsoDepth * 0.04),
      radii: new THREE.Vector3(m.chestW * 0.96 + pad, h * 0.229, m.torsoDepth * 1.05 + pad),
    },
    {
      parent: rig.head,
      center: new THREE.Vector3(0, headMid, 0),
      radii: new THREE.Vector3(m.headRadius * 0.88, headMid * 0.95, m.headRadius * 0.86),
    },
    ...(options.obstacles ?? []),
  ];
  const upperLimbs: readonly THREE.Object3D[] = [rig.upperArmL, rig.upperArmR, rig.thighL, rig.thighR];
  return obstacles.map((obstacle) => {
    let attachedLimb: THREE.Bone | undefined;
    for (let ancestor = obstacle.parent; ancestor; ancestor = ancestor.parent ?? undefined) {
      if (upperLimbs.includes(ancestor) && ancestor instanceof THREE.Bone) {
        attachedLimb = ancestor;
        break;
      }
    }
    obstacle.parent?.updateWorldMatrix(true, false);
    return {
      ...obstacle,
      inverse: obstacle.parent?.matrixWorld.clone().invert(),
      attachedLimb,
    };
  });
}

const delta = new THREE.Vector3();
const normal = new THREE.Vector3();

function obstacleContact(sample: Sample, obstacle: BoundObstacle): number {
  delta.copy(sample.point);
  if (obstacle.inverse) delta.applyMatrix4(obstacle.inverse);
  delta.sub(obstacle.center);
  const x = obstacle.radii.x + sample.radius;
  const y = obstacle.radii.y + sample.radius;
  const z = obstacle.radii.z + sample.radius;
  const level = Math.hypot(delta.x / x, delta.y / y, delta.z / z);
  if (level >= 1) return 0;
  normal.set(delta.x / (x * x), delta.y / (y * y), delta.z / (z * z));
  if (normal.lengthSq() < 1e-10) normal.set(sample.side, 0, 0);
  else normal.normalize();
  if (obstacle.parent) normal.transformDirection(obstacle.parent.matrixWorld);
  return (1 - level) * Math.min(x, y, z);
}

function correctContact(contact: Contact, correctionJoint: THREE.Bone, gain: number): boolean {
  const pivot = correctionJoint.getWorldPosition(new THREE.Vector3());
  const lever = contact.sample.point.clone().sub(pivot);
  const axis = new THREE.Vector3().crossVectors(lever, contact.normal);
  const leverage = axis.length();
  if (leverage < 1e-5) return false;
  const parentRotation = correctionJoint.parent?.getWorldQuaternion(new THREE.Quaternion());
  if (!parentRotation) return false;
  axis.divideScalar(leverage).applyQuaternion(parentRotation.invert());
  const angle = Math.min(0.185, contact.depth * gain * leverage / lever.lengthSq());
  correctionJoint.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)).normalize();
  return true;
}

/** Evaluates collision proxies in the requested pose and rotates the chain away from contacts. */
export function resolvePoseCollisions(rig: HumanoidRig, m: BodyMetrics, options: PoseCollisionSettings): void {
  if (!options.enabled || m.voxel) return;
  for (let pass = 0; pass < 10; pass++) {
    rig.root.updateMatrixWorld(true);
    const limbs = collectSamples(rig, m, options.clothing);
    const obstacles = collectObstacles(rig, m, options);
    const internals = 4;
    const contacts: Array<Contact | undefined> = limbs.map(() => undefined);
    const record = (limb: number, sample: Sample, depth: number, direction: THREE.Vector3) => {
      if (depth > (contacts[limb]?.depth ?? 0.0015)) {
        contacts[limb] = { sample, depth, normal: direction.clone() };
      }
    };
    limbs.forEach((samples, limb) => {
      for (const sample of samples) {
        obstacles.forEach((obstacle, index) => {
          if (obstacle.attachedLimb === sample.root) return;
          // The pelvis and thigh deliberately share skin at their articulation.
          if (sample.arm && sample.nearSocket && index === 2) return;
          if (!sample.arm && index === 0 && sample.joint === sample.root) return;
          if (!sample.arm && index > 0 && index < internals) return;
          const depth = obstacleContact(sample, obstacle);
          record(limb, sample, depth, normal);
        });
      }
    });
    const sideAxis = new THREE.Vector3(1, 0, 0).transformDirection(rig.hips.matrixWorld);
    for (let i = 0; i < limbs.length; i++) {
      for (let j = i + 1; j < limbs.length; j++) {
        for (const a of limbs[i]) {
          for (const b of limbs[j]) {
            delta.subVectors(a.point, b.point);
            const range = a.radius + b.radius;
            const limit = range - 0.003;
            const distanceSquared = delta.lengthSq();
            if (distanceSquared >= limit * limit) continue;
            const distance = Math.sqrt(distanceSquared);
            const depth = range - distance;
            const lowerBodyCrossing = !a.arm && !b.arm && delta.dot(sideAxis) * a.side <= 0;
            if (lowerBodyCrossing || distance < 1e-6) delta.copy(sideAxis).multiplyScalar(a.side);
            else delta.divideScalar(distance);
            record(i, a, depth * 0.54, delta);
            record(j, b, depth * 0.54, delta.negate());
          }
        }
      }
    }
    if (contacts.every((contact) => !contact)) return;
    for (const contact of contacts) {
      if (!contact) continue;
      const { sample } = contact;
      // Share correction with the parent so an elbow cannot absorb all of the movement.
      const movedRoot = correctContact(contact, sample.root, sample.joint === sample.root ? 2.1 : 1.45);
      if (!movedRoot || sample.joint !== sample.root) correctContact(contact, sample.joint, movedRoot ? 0.52 : 1.4);
    }
  }
}

import { getStyleRules } from '../../core/styleRules';

export function getPoseCollisionSettings(
  config: CharacterConfig, rig: HumanoidRig, extraObstacles: readonly PoseObstacle[] = []
): PoseCollisionSettings {
  if (!getStyleRules(config.artStyle).poseCollision) {
    return { enabled: false, clothing: false };
  }
  const satchel = config.accessories.back === 'satchel' && !config.rig.showBaseMesh
    ? rig.root.getObjectByName('satchel-bag') : undefined;
  return {
    enabled: config.rig.preventIntersections,
    clothing: !config.rig.showBaseMesh,
    obstacles: satchel
      ? [...extraObstacles, { parent: satchel, center: new THREE.Vector3(), radii: new THREE.Vector3(0.108, 0.111, 0.071) }]
      : extraObstacles,
  };
}
