import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHumanoidRig, updateRigTwist, twistAngleAbout } from './rigSystem';

test('twistAngleAbout isolates the roll component of a swing+twist rotation', () => {
  const axis = new THREE.Vector3(0, -1, 0);
  const twist = new THREE.Quaternion().setFromAxisAngle(axis, 0.9);
  const swing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.7);
  const q = swing.clone().multiply(twist);
  assert.ok(Math.abs(twistAngleAbout(q, axis) - 0.9) < 1e-6);
  assert.ok(Math.abs(twistAngleAbout(swing, axis)) < 1e-9);
  // q and -q are the same rotation.
  const neg = new THREE.Quaternion(-q.x, -q.y, -q.z, -q.w);
  assert.ok(Math.abs(twistAngleAbout(neg, axis) - 0.9) < 1e-6);
});

test('roll helpers sit after allBones in the skeleton and spread limb twist', () => {
  const rig = createHumanoidRig();
  rig.forearmL.position.set(0, -0.3, 0);
  rig.handL.position.set(0, -0.25, 0);
  rig.footL.position.set(0, -0.4, 0);
  assert.equal(rig.skeleton.bones.length, rig.allBones.length + rig.twist.length);
  assert.deepEqual(rig.skeleton.bones.slice(0, rig.allBones.length), rig.allBones);
  assert.equal(rig.twist.length, 8);

  const down = new THREE.Vector3(0, -1, 0);
  rig.forearmL.quaternion.setFromAxisAngle(down, Math.PI / 2);
  rig.handL.quaternion.setFromAxisAngle(down, 1.0);
  updateRigTwist(rig);
  const roll = (name: string) => {
    const t = rig.twist.find((x) => x.bone.name === name)!;
    return twistAngleAbout(t.bone.quaternion, down);
  };
  assert.ok(Math.abs(roll('ElbowRoll_L') + 0.6 * Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(roll('WristRoll_L') - 0.5) < 1e-6);
  assert.ok(Math.abs(roll('UpperArmRoll_L')) < 1e-9);
  // Idempotent: a second update does not accumulate.
  updateRigTwist(rig);
  assert.ok(Math.abs(roll('WristRoll_L') - 0.5) < 1e-6);
});
