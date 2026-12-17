import * as THREE from 'three';
import type { HumanoidRig } from './rigSystem';

const _twistAxis = new THREE.Vector3();
const _twistQ = new THREE.Quaternion();
const _arcQ = new THREE.Quaternion();
const _hingeAxis = new THREE.Vector3(1, 0, 0);

/** Signed twist angle of `q` about the unit `axis` (swing-twist decomposition). */
export function twistAngleAbout(q: THREE.Quaternion, axis: THREE.Vector3): number {
  let p = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  let w = q.w;
  if (w < 0) {
    p = -p;
    w = -w;
  }
  if (Math.abs(p) < 1e-9 && w < 1e-9) return 0;
  return 2 * Math.atan2(p, w);
}

function softClampTwist(angle: number, maxAbs: number): number {
  if (maxAbs <= 1e-4) return 0;
  return maxAbs * Math.tanh(angle / maxAbs);
}

/**
 * Drives the roll/ribbon helper bones from the current pose. Pure function of the primary
 * bones' local rotations, so it is idempotent and safe to call before every render.
 *
 * Applies smooth anatomical twist saturation (preventing candy-wrapper collapse or ±180°
 * branch-cut pops at overhead/high-kick angles) and, when `bendyStrength > 0`, adds a
 * smooth bend-gated Ribbon arc cushion on elbow/knee helpers so joints crease organically
 * without exceeding the 4-bone WebGL skinning budget.
 */
export function updateRigTwist(rig: HumanoidRig, updateWorld = true, bendyStrength = 0): void {
  const bendy = THREE.MathUtils.clamp(bendyStrength, 0, 1);
  for (const t of rig.twist) {
    _twistAxis.copy(t.axisChild.position);
    if (_twistAxis.lengthSq() < 1e-12) {
      t.bone.quaternion.identity();
    } else {
      _twistAxis.normalize();
      const rawAngle = twistAngleAbout(t.driver.quaternion, _twistAxis);
      const isUpperArm = t.bone.name.startsWith('UpperArmRoll_');
      const isWrist = t.bone.name.startsWith('WristRoll_');
      const isElbow = t.bone.name.startsWith('ElbowRoll_');
      const isKnee = t.bone.name.startsWith('KneeRoll_');

      // Soft anatomical twist ceiling per joint avoids candy-wrapper skinning pinches
      const maxTwist = isUpperArm ? 1.48 : isWrist ? 1.25 : 0.72;
      const safeAngle = softClampTwist(rawAngle, maxTwist);
      t.bone.quaternion.copy(_twistQ.setFromAxisAngle(_twistAxis, safeAngle * t.factor));

      if (bendy > 1e-4 && (isElbow || isKnee)) {
        // Smooth bend-gated ribbon arc cushion: 0° at straight limbs, smooth curve up to ~5.2° at deep flexion
        const hingeBend = twistAngleAbout(t.parent.quaternion, _hingeAxis);
        const absBend = Math.abs(hingeBend);
        const ramp = THREE.MathUtils.smoothstep(absBend, 0.08, 1.95);
        const arcAngle = THREE.MathUtils.clamp(hingeBend * -0.058 * bendy * ramp, -0.092, 0.092);
        if (Math.abs(arcAngle) > 1e-5) {
          _arcQ.setFromAxisAngle(_hingeAxis, arcAngle);
          t.bone.quaternion.multiply(_arcQ);
        }
      }
    }
    if (updateWorld) t.bone.updateMatrixWorld(true);
  }
}

/** Twist helpers bind exactly like the limb bone they ride on (same head and basis). */
export function bindTwistBonesToParents(
  rig: HumanoidRig,
  source: Map<THREE.Bone, THREE.Vector3>,
  sourceRotations: Map<THREE.Bone, THREE.Quaternion>
): void {
  for (const t of rig.twist) {
    t.bone.position.set(0, 0, 0);
    t.bone.quaternion.identity();
    const p = source.get(t.parent);
    if (p) source.set(t.bone, p.clone());
    const r = sourceRotations.get(t.parent);
    if (r) sourceRotations.set(t.bone, r.clone());
  }
}

/**
 * Skeleton index of each roll helper -> index of the limb bone it rides on. Every
 * canonical rig is built with the same bone order, so one registry serves all rigs.
 */
const rollParentByIndex = new Map<number, number>();

export function registerRollParents(rig: HumanoidRig): void {
  if (rollParentByIndex.size > 0) return;
  const bones = rig.skeleton.bones;
  for (const t of rig.twist) {
    const i = bones.indexOf(t.bone);
    const p = bones.indexOf(t.parent);
    if (i >= 0 && p >= 0) rollParentByIndex.set(i, p);
  }
}

/**
 * Strongest four skin influences of one vertex. Roll helpers split a limb's weight
 * into extra entries; when that would push a real neighbour (clavicle, chest, hip)
 * out of the top four, the roll weight folds back into its limb bone instead.
 */
export function topFourInfluences(weights: Map<number, number>): Array<[number, number]> {
  let entries = [...weights.entries()].filter(([, w]) => w > 1e-6);
  if (entries.length > 4 && rollParentByIndex.size > 0) {
    const merged = new Map<number, number>();
    for (const [bone, w] of entries) {
      const target = rollParentByIndex.get(bone) ?? bone;
      merged.set(target, (merged.get(target) ?? 0) + w);
    }
    entries = [...merged.entries()];
  }
  return entries.sort((a, b) => b[1] - a[1]).slice(0, 4);
}
