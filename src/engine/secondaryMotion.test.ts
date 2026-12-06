import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../core/catalog';
import { ModularCharacterAssembly } from './characterBuilder';
import { evaluateRigPose } from './rigSystem';
import { createMotionState, hairMotionTarget, stepHairMotion, applySecondaryMotion } from './secondaryMotion';
import { validateSkinAttributes } from './anatomy/skinWeights';

const neutralJoints = structuredClone(DEFAULT_CHARACTER_CONFIG.rig.customJoints);

test('top torso and chest stay in anatomical rest space', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.bottom.style = 'skirt_long';
  config.top.style = 'tshirt';
  const assembly = new ModularCharacterAssembly(config, false);
  try {
    const top = assembly.rig.root.getObjectByName('Top_OuterTorso');
    assert.ok(top instanceof THREE.Mesh);
    top.geometry.computeBoundingBox();
    const minY = top.geometry.boundingBox!.min.y;
    const maxY = top.geometry.boundingBox!.max.y;
    assert.ok(minY >= assembly.metrics.hipY * 0.95, 'top must begin at the hips, not at the feet');
    assert.ok(maxY <= assembly.metrics.hipY + assembly.metrics.torsoHeight * 1.1);
    assert.ok(maxY > assembly.metrics.hipY + assembly.metrics.torsoHeight * 0.8);
  } finally {
    assembly.dispose();
  }
});

test('skirt, torso and pelvis are skinned and follow their animated bones', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.bottom.style = 'skirt_long';
  config.top.style = 'tshirt';
  const assembly = new ModularCharacterAssembly(config, false);
  try {
    const skirt = assembly.rig.root.getObjectByName('Skirt_Skinned');
    assert.ok(skirt instanceof THREE.SkinnedMesh);
    assert.equal(validateSkinAttributes(skirt.geometry, assembly.rig.allBones.length).valid, true);
    const before = new THREE.Vector3().fromBufferAttribute(skirt.geometry.attributes.position, 0);
    evaluateRigPose(assembly.rig, assembly.metrics, 'neutral', 'walk', true, 0.25, 'upright', neutralJoints);
    assembly.rig.root.updateMatrixWorld(true);
    assembly.rig.skeleton.update();
    const after = before.clone();
    skirt.applyBoneTransform(0, after);
    assert.ok(after.distanceTo(before) > 0.001, 'skirt hem must move with the legs');

    assembly.rig.root.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh)) return;
      const result = validateSkinAttributes(object.geometry, assembly.rig.allBones.length);
      assert.equal(result.valid, true, `${object.name}: ${result.reason ?? ''}`);
    });
  } finally {
    assembly.dispose();
  }
});

test('hair secondary motion is bounded and responds to walk/run targets', () => {
  const state = createMotionState();
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.rig.animation = 'run';
  config.rig.isPlaying = true;
  for (let i = 0; i < 180; i++) {
    const target = hairMotionTarget(config, i / 60);
    stepHairMotion(state, target.x, target.z, 1 / 60);
    assert.ok(Math.abs(state.hairX) <= 0.22);
    assert.ok(Math.abs(state.hairZ) <= 0.16);
  }
  assert.ok(Math.abs(state.hairX) > 0.001);
  const walk = hairMotionTarget({ ...config, rig: { ...config.rig, animation: 'walk' } }, 0.25);
  const run = hairMotionTarget(config, 0.25);
  assert.ok(Math.abs(run.x) > Math.abs(walk.x));
});

test('long coat hem has secondary motion and leg collision', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.top.style = 'coat';
  config.rig.animation = 'walk';
  config.rig.isPlaying = true;
  const assembly = new ModularCharacterAssembly(config, false);
  try {
    const coat = assembly.rig.root.getObjectByName('Top_OuterTorso');
    assert.ok(coat instanceof THREE.SkinnedMesh);
    const material = Array.isArray(coat.material) ? coat.material[0] : coat.material;
    assert.equal(material.userData.clothLegCollision, true);
    assert.ok(coat.userData.secondaryFlex);
    assert.ok(coat.userData.secondaryRest);
  } finally {
    assembly.dispose();
  }
});

test('cape is skinned, collides with the legs and bends from the shoulders', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.accessories.back = 'cape';
  config.rig.animation = 'run';
  config.rig.isPlaying = true;
  const assembly = new ModularCharacterAssembly(config, false);
  try {
    const cape = assembly.rig.root.getObjectByName('Cape_Skinned');
    assert.ok(cape instanceof THREE.SkinnedMesh);
    assert.equal(validateSkinAttributes(cape.geometry, assembly.rig.allBones.length).valid, true);
    assert.ok(cape.material.userData.clothLegCollision);
    assert.ok(cape.userData.secondaryFlex);
    const position = cape.geometry.attributes.position;
    let rootIndex = 0;
    let tipIndex = 0;
    for (let i = 1; i < position.count; i++) {
      if (position.getY(i) > position.getY(rootIndex)) rootIndex = i;
      if (position.getY(i) < position.getY(tipIndex)) tipIndex = i;
    }
    const root = new THREE.Vector3().fromBufferAttribute(position, rootIndex);
    const tip = new THREE.Vector3().fromBufferAttribute(position, tipIndex);
    const state = createMotionState();
    for (let i = 0; i < 30; i++) {
      applySecondaryMotion(assembly.rig, config, assembly.metrics, state, i / 60, 1 / 60);
    }
    assert.ok(new THREE.Vector3().fromBufferAttribute(position, rootIndex).distanceTo(root) < 1e-5);
    assert.ok(new THREE.Vector3().fromBufferAttribute(position, tipIndex).distanceTo(tip) > 0.001);
  } finally {
    assembly.dispose();
  }
});

test('long hair bends at the tips while the rooted crown stays fixed', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.hair.style = 'long_straight';
  config.hair.length = 1.2;
  config.rig.animation = 'run';
  config.rig.isPlaying = true;
  const assembly = new ModularCharacterAssembly(config, false);
  try {
    let dynamic: THREE.Mesh | undefined;
    assembly.rig.root.traverse((object) => {
      if (!dynamic && object instanceof THREE.Mesh && object.userData.secondaryFlex) dynamic = object;
    });
    assert.ok(dynamic, 'long hair must register secondary-motion geometry');
    const mesh = dynamic as THREE.Mesh;
    const position = mesh.geometry.attributes.position;
    let rootIndex = 0;
    let tipIndex = 0;
    for (let i = 1; i < position.count; i++) {
      if (position.getY(i) > position.getY(rootIndex)) rootIndex = i;
      if (position.getY(i) < position.getY(tipIndex)) tipIndex = i;
    }
    const root = new THREE.Vector3().fromBufferAttribute(position, rootIndex);
    const tip = new THREE.Vector3().fromBufferAttribute(position, tipIndex);
    const state = createMotionState();
    for (let i = 0; i < 30; i++) {
      applySecondaryMotion(assembly.rig, config, assembly.metrics, state, i / 60, 1 / 60);
    }
    const rootAfter = new THREE.Vector3().fromBufferAttribute(position, rootIndex);
    const tipAfter = new THREE.Vector3().fromBufferAttribute(position, tipIndex);
    assert.ok(rootAfter.distanceTo(root) < 1e-5, 'crown/root must remain attached');
    assert.ok(tipAfter.distanceTo(tip) > 0.001, 'tips must lag and bend');
  } finally {
    assembly.dispose();
  }
});
