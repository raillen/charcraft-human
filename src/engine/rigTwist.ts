import * as THREE from 'three';
import type { HumanoidRig } from './rigSystem';

const _twistAxis = new THREE.Vector3();
const _twistQ = new THREE.Quaternion();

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

/**
 * Drives the roll helper bones from the current pose. Pure function of the primary
 * bones' local rotations, so it is idempotent and safe to call before every render.
 */
export function updateRigTwist(rig: HumanoidRig, updateWorld = true): void {
  for (const t of rig.twist) {
    _twistAxis.copy(t.axisChild.position);
    if (_twistAxis.lengthSq() < 1e-12) {
      t.bone.quaternion.identity();
    } else {
      _twistAxis.normalize();
      const angle = twistAngleAbout(t.driver.quaternion, _twistAxis);
      t.bone.quaternion.copy(_twistQ.setFromAxisAngle(_twistAxis, angle * t.factor));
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
