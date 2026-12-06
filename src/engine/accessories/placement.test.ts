import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { computeBodyMetrics } from '../anatomy/bodyMetrics';
import { createHumanoidRig, resetRigToRestPose } from '../rigSystem';
import {
  areEarringsVisible,
  areEyewearVisible,
  helmetHasBuiltInVisor,
  resolveClearance,
  resolveMaskTopY,
  resolveSatchelPlacement,
} from './placement';

test('resolveClearance pushes an accessory out of a body obstacle', () => {
  const obstacle = { position: new THREE.Vector3(0, 0, 0), radius: 0.1, label: 'hand' };
  const desired = new THREE.Vector3(0.05, 0, 0);
  const result = resolveClearance(
    desired,
    new THREE.Vector3(0, 0, -1),
    [obstacle],
    0.12
  );

  assert.equal(result.clear, true);
  assert.ok(result.pushedBy > 0);
  assert.ok(result.position.distanceTo(obstacle.position) >= 0.22);
});

test('satchel placement sits behind the hip and clear of both hands', () => {
  const metrics = computeBodyMetrics(DEFAULT_CHARACTER_CONFIG);
  const rig = createHumanoidRig();
  resetRigToRestPose(rig, metrics);
  rig.root.updateMatrixWorld(true);

  const placement = resolveSatchelPlacement(metrics, rig);
  assert.equal(placement.clear, true);
  assert.ok(placement.position.z < 0, 'satchel must sit behind the body');

  const hipsInverse = new THREE.Matrix4().copy(rig.hips.matrixWorld).invert();
  for (const bone of [rig.handL, rig.handR, rig.forearmL, rig.forearmR]) {
    const local = bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(hipsInverse);
    assert.ok(
      placement.position.distanceTo(local) >= 0.17,
      `satchel must clear ${bone.name}`
    );
  }
});

test('mask top edge drops below the nose when glasses are worn', () => {
  const withoutGlasses = resolveMaskTopY('none', 0.2, 0.18, 0.18);
  const withGlasses = resolveMaskTopY('round_glasses', 0.2, 0.18, 0.18);
  assert.ok(withGlasses < withoutGlasses);
  assert.ok(withGlasses < 0.18, 'glasses mask must stay below the nose tip');
  assert.ok(withoutGlasses > 0.18, 'a mask without glasses may cover the nose');
});

test('a closed helmet hides every eyewear layer and keeps its own visor', () => {
  assert.equal(areEyewearVisible('helmet'), false);
  assert.equal(helmetHasBuiltInVisor('helmet'), true);
  for (const headwear of ['none', 'cap', 'beanie', 'fedora', 'crown', 'headband', 'beret'] as const) {
    assert.equal(areEyewearVisible(headwear), true, headwear);
    assert.equal(helmetHasBuiltInVisor(headwear), false, headwear);
  }
});

test('helmets hide earrings while open headwear keeps them visible', () => {
  assert.equal(areEarringsVisible('helmet'), false);
  for (const headwear of ['none', 'cap', 'beanie', 'fedora', 'crown', 'headband'] as const) {
    assert.equal(areEarringsVisible(headwear), true, headwear);
  }
});
