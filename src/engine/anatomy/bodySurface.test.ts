import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG, DEFAULT_CUSTOM_JOINTS } from '../../core/catalog';
import { createBodySurface } from '../geometry/bodySurface';
import { createArticulatedGlove, createFingernails } from '../geometry/articulatedHand';
import { applyHandGrip, buildExportAnimationClips, computeBodyMetrics, createHumanoidRig, evaluateRigPose, resetRigToRestPose } from '../rigSystem';
import { BONE_INDEX, validateSkinAttributes } from './skinWeights';

test('the complete skin is a single closed oriented surface at all mesh densities', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.rig.showBaseMesh = true;
  const metrics = computeBodyMetrics(config);
  const rig = createHumanoidRig();
  for (const density of [0.6, 1, 1.5]) {
    config.materials.polyDensity = density;
    const geometry = createBodySurface(config, metrics, true);
    const indices = geometry.index!.array;
    const edges = new Map<string, { count: number; winding: number }>();
    const neighbors = new Map<number, Set<number>>();
    for (let offset = 0; offset < indices.length; offset += 3) {
      for (let j = 0; j < 3; j++) {
        const a = indices[offset + j];
        const b = indices[offset + (j + 1) % 3];
        const key = a < b ? `${a}/${b}` : `${b}/${a}`;
        assert.notEqual(a, b);
        const edge = edges.get(key) ?? { count: 0, winding: 0 };
        edge.count++;
        edge.winding += a < b ? 1 : -1;
        edges.set(key, edge);
        const adjacent = neighbors.get(a) ?? new Set();
        adjacent.add(b);
        neighbors.set(a, adjacent);
      }
    }
    for (const edge of edges.values()) assert.deepEqual(edge, { count: 2, winding: 0 });
    const connected = new Set([indices[0]]);
    for (const vertex of connected) {
      for (const next of neighbors.get(vertex)!) connected.add(next);
    }
    assert.equal(connected.size, geometry.attributes.position.count);
    assert.equal(validateSkinAttributes(geometry, rig.skeleton.bones.length).valid, true);
    geometry.dispose();
  }
});

test('articulated hands and gloves share skin joints, with independent grip and exported tracks', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  const metrics = computeBodyMetrics(config);
  const rig = createHumanoidRig();
  resetRigToRestPose(rig, metrics);
  const handGeometry = createBodySurface(config, metrics, true);
  const gloveGeometry = createArticulatedGlove(metrics, 1);
  assert.equal(validateSkinAttributes(gloveGeometry, rig.skeleton.bones.length).valid, true);
  const indexTip = rig.root.getObjectByName('Index_03_L')!;
  const rightTip = rig.root.getObjectByName('Index_03_R')!;
  const openTip = indexTip.getWorldPosition(new THREE.Vector3());
  const rightOpen = rightTip.getWorldPosition(new THREE.Vector3());
  const thirdJoint = rig.allBones.findIndex((bone) => bone === indexTip);
  assert.ok(thirdJoint > BONE_INDEX.footR);

  const attribute = handGeometry.attributes.skinIndex;
  let weighted = false;
  for (let i = 0; i < attribute.count; i++) {
    if (attribute.getX(i) === thirdJoint && handGeometry.attributes.skinWeight.getX(i) > 0.9) weighted = true;
  }
  assert.ok(weighted);
  applyHandGrip(rig, 1, 0);
  const closedTip = indexTip.getWorldPosition(new THREE.Vector3());
  assert.ok(closedTip.distanceTo(openTip) > metrics.handSize * 0.3);
  assert.ok(rightTip.getWorldPosition(new THREE.Vector3()).distanceTo(rightOpen) < 1e-7);

  const clips = buildExportAnimationClips(rig, metrics, { collision: { enabled: false, clothing: false } });
  const grip = clips.find((clip) => clip.name === 'Grip');
  assert.equal(grip?.tracks.length, 30);
  assert.ok(grip?.tracks.some((track) => track.name === 'Index_03_L.quaternion'));
  assert.ok(indexTip.getWorldPosition(new THREE.Vector3()).distanceTo(closedTip) < 1e-7);
  gloveGeometry.dispose();
  handGeometry.dispose();
});

test('pose collision opens arms from the torso, separates crossed legs and clears an external obstacle', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  const m = computeBodyMetrics(config);
  const rig = createHumanoidRig();
  resetRigToRestPose(rig, m);
  const joints = structuredClone(DEFAULT_CUSTOM_JOINTS);
  joints.upperArmL.z = -20;
  joints.upperArmR.z = 20;
  joints.thighL.z = -25;
  joints.thighR.z = 25;
  evaluateRigPose(rig, m, 'custom', 'none', false, 0, 'upright', joints);
  const position = (bone: THREE.Bone) => bone.getWorldPosition(new THREE.Vector3());
  assert.ok(position(rig.handL).x > m.waistW + m.armRadius);
  assert.ok(position(rig.handR).x < -m.waistW - m.armRadius);
  assert.ok(position(rig.shinL).x - position(rig.shinR).x > m.legRadius * 1.5);

  evaluateRigPose(rig, m, 'apose', 'none', false, 0, 'upright', joints, 0, {
    collision: { enabled: false, clothing: false },
  });
  const center = position(rig.handL).add(new THREE.Vector3(-0.036, 0, 0));
  const radius = 0.08;
  evaluateRigPose(rig, m, 'apose', 'none', false, 0, 'upright', joints, 0, {
    collision: { enabled: true, clothing: false, obstacles: [{ center, radii: new THREE.Vector3().setScalar(radius) }] },
  });
  assert.ok(position(rig.handL).distanceTo(center) > radius + m.armRadius * 0.5);
});

test('each nail is bound to its distal finger and fingerless gloves leave distal joints exposed', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.body.palmWidth = 0.82;
  config.body.fingerThickness = 1.24;
  const metrics = computeBodyMetrics(config);
  const rig = createHumanoidRig();
  const nails = createFingernails(metrics);
  assert.equal(validateSkinAttributes(nails, rig.skeleton.bones.length).valid, true);
  const linked = new Set<number>();
  for (let i = 0; i < nails.attributes.skinIndex.count; i++) linked.add(nails.attributes.skinIndex.getX(i));
  assert.equal(linked.size, 10);
  assert.ok([...linked].every((index) => rig.allBones[index].name.includes('_03_')));
  const glove = createArticulatedGlove(metrics, 1, true);
  assert.equal(validateSkinAttributes(glove, rig.skeleton.bones.length).valid, true);
  for (let i = 0; i < glove.attributes.skinIndex.count; i++) {
    assert.ok(!linked.has(glove.attributes.skinIndex.getX(i)));
  }
  nails.dispose();
  glove.dispose();
});
