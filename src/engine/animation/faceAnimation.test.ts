import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { computeBlink, updateBlinkLids } from './faceAnimation';

test('blink curve closes fully and reopens deterministically', () => {
  assert.ok(computeBlink(0.11, 1, 1) > 0.99);
  assert.ok(computeBlink(0.4, 1, 1) < 0.05);
  assert.equal(computeBlink(0.11, 1, 0), 0);
  assert.equal(computeBlink(0.11, 1, 1), computeBlink(0.11, 1, 1));
});

test('universal blink lids animate textured and sculpted eyes', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.rig.animation = 'idle';
  config.rig.isPlaying = true;
  config.eyes.blinkAmount = 1;
  const root = new THREE.Group();
  const lids: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const lid = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6));
    lid.userData.blinkLid = true;
    lid.userData.blinkBaseY = 0.1;
    lid.userData.blinkTopY = 0.09;
    lid.userData.blinkPhase = i * 0.065;
    root.add(lid);
    lids.push(lid);
  }

  updateBlinkLids(root, config, 0.11);
  assert.equal(lids[0].visible, true);
  assert.ok(lids[0].scale.y > 0.09);
  updateBlinkLids(root, config, 0.4);
  assert.equal(lids[0].visible, false);

  config.rig.isPlaying = false;
  updateBlinkLids(root, config, 0.11);
  assert.equal(lids[0].visible, false);
});
