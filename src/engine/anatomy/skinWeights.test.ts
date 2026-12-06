import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { computeBodyMetrics } from './bodyMetrics';
import {
  BONE_INDEX,
  computeLimbSkinWeight,
  createContinuousArmGeometry,
  createContinuousLegGeometry,
  validateSkinAttributes,
} from './skinWeights';
import { createHumanoidRig, resetRigToRestPose } from '../rigSystem';
import { prepareExportScene } from '../exporters';

function assertFiniteGeometry(geo: THREE.BufferGeometry, label: string): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const index = geo.index;
  assert.ok(pos && pos.count > 0, `${label}: empty position attribute`);
  assert.ok(norm && norm.count === pos.count, `${label}: missing normal attribute`);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(
      Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)),
      `${label}: non-finite position at ${i}`
    );
    const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Number.isFinite(nLen) && Math.abs(nLen - 1.0) < 1e-3, `${label}: bad normal length ${nLen} at ${i}`);
  }
  if (index) {
    assert.ok(index.count > 0 && index.count % 3 === 0, `${label}: invalid index count`);
    for (let i = 0; i < index.count; i++) {
      const v = index.getX(i);
      assert.ok(v >= 0 && v < pos.count, `${label}: out-of-range index ${v}`);
    }
  }
}

test('computeLimbSkinWeight transitions monotonically across elbow/knee and sums to 1', () => {
  const jointY = 1.0;
  const blendHalf = 0.05;
  let prevLower = -1;
  for (let i = 0; i <= 20; i++) {
    // Descend from above joint to below joint
    const y = jointY + 0.12 - (i / 20) * 0.24;
    const sample = computeLimbSkinWeight({
      y,
      jointY,
      jointBlendHalf: blendHalf,
      upperBoneIdx: BONE_INDEX.upperArmL,
      lowerBoneIdx: BONE_INDEX.forearmL,
    });
    const sum = sample.weights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1.0) < 1e-6, `weights must sum to 1 (got ${sum})`);
    assert.ok(sample.weights[1] >= prevLower - 1e-6, 'lower bone weight must increase monotonically down the limb');
    prevLower = sample.weights[1];
  }
  const mid = computeLimbSkinWeight({
    y: jointY,
    jointY,
    jointBlendHalf: blendHalf,
    upperBoneIdx: BONE_INDEX.upperArmL,
    lowerBoneIdx: BONE_INDEX.forearmL,
  });
  assert.ok(Math.abs(mid.weights[0] - 0.5) < 1e-5 && Math.abs(mid.weights[1] - 0.5) < 1e-5, 'exact joint center must split 50/50');
});

test('createContinuousArmGeometry & createContinuousLegGeometry produce valid skinned meshes for bare & clothed limbs', () => {
  const m = computeBodyMetrics(DEFAULT_CHARACTER_CONFIG);
  const rig = createHumanoidRig();
  resetRigToRestPose(rig, m);
  const boneCount = rig.allBones.length;

  for (const side of [-1, 1] as const) {
    const bareArm = createContinuousArmGeometry({
      style: 'makehuman',
      polyDensity: 1.25,
      side,
      shoulderX: m.shoulderX,
      shoulderY: m.shoulderY,
      upperArmLen: m.upperArmLen,
      forearmLen: m.forearmLen,
      armRadius: m.armRadius,
      musculature: 0.45,
    });
    assertFiniteGeometry(bareArm, `bareArm(${side})`);
    const armCheck = validateSkinAttributes(bareArm, boneCount);
    assert.equal(armCheck.valid, true, armCheck.reason);

    const sleeveArm = createContinuousArmGeometry({
      style: 'makehuman',
      polyDensity: 1.25,
      side,
      shoulderX: m.shoulderX,
      shoulderY: m.shoulderY,
      upperArmLen: m.upperArmLen,
      forearmLen: m.forearmLen,
      armRadius: m.armRadius,
      musculature: 0.45,
      isSleeve: true,
      sleevePad: 0.02,
      forearmFraction: 0.9,
    });
    assertFiniteGeometry(sleeveArm, `sleeveArm(${side})`);
    const sleeveCheck = validateSkinAttributes(sleeveArm, boneCount);
    assert.equal(sleeveCheck.valid, true, sleeveCheck.reason);

    const bareLeg = createContinuousLegGeometry({
      style: 'makehuman',
      polyDensity: 1.25,
      side,
      hipOffsetX: m.hipOffsetX,
      hipY: m.hipY,
      thighLen: m.thighLen,
      shinLen: m.shinLen,
      legRadius: m.legRadius,
    });
    assertFiniteGeometry(bareLeg, `bareLeg(${side})`);
    const legCheck = validateSkinAttributes(bareLeg, boneCount);
    assert.equal(legCheck.valid, true, legCheck.reason);

    const trouserLeg = createContinuousLegGeometry({
      style: 'makehuman',
      polyDensity: 1.25,
      side,
      hipOffsetX: m.hipOffsetX,
      hipY: m.hipY,
      thighLen: m.thighLen,
      shinLen: m.shinLen,
      legRadius: m.legRadius,
      isTrouser: true,
      trouserPad: 0.024,
      isBaggy: false,
      isJoggers: false,
      shinFraction: 0.92,
    });
    assertFiniteGeometry(trouserLeg, `trouserLeg(${side})`);
    const trouserCheck = validateSkinAttributes(trouserLeg, boneCount);
    assert.equal(trouserCheck.valid, true, trouserCheck.reason);
  }
});

test('SkinnedMesh bends smoothly on elbow/knee flexion and exports cleanly via prepareExportScene', () => {
  const m = computeBodyMetrics(DEFAULT_CHARACTER_CONFIG);
  const rig = createHumanoidRig();
  resetRigToRestPose(rig, m);

  const armGeo = createContinuousArmGeometry({
    style: 'makehuman',
    polyDensity: 1.0,
    side: 1,
    shoulderX: m.shoulderX,
    shoulderY: m.shoulderY,
    upperArmLen: m.upperArmLen,
    forearmLen: m.forearmLen,
    armRadius: m.armRadius,
    musculature: 0.4,
  });
  const mat = new THREE.MeshStandardMaterial({ color: '#e0b090' });
  const armMesh = new THREE.SkinnedMesh(armGeo, mat);
  armMesh.bind(rig.skeleton, new THREE.Matrix4());
  rig.root.add(armMesh);

  // Flex elbow 90 degrees forward (-PI/2 around X)
  rig.forearmL.rotation.x = -Math.PI / 2;
  rig.root.updateMatrixWorld(true);
  rig.skeleton.update();

  // Check distal wrist vertex moves forward (+Z) and upward toward elbowY
  const pos = armGeo.attributes.position;
  let lowestIdx = 0;
  let lowestY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < lowestY) {
      lowestY = pos.getY(i);
      lowestIdx = i;
    }
  }
  const restPt = new THREE.Vector3().fromBufferAttribute(pos, lowestIdx);
  const posedPt = restPt.clone();
  armMesh.applyBoneTransform(lowestIdx, posedPt);
  assert.ok(posedPt.z > 0.15, `elbow flexion should swing wrist forward (+Z), got z=${posedPt.z}`);
  assert.ok(posedPt.y > restPt.y + 0.15, `elbow flexion should lift wrist upward (+Y), got dy=${posedPt.y - restPt.y}`);

  // Verify rigged export preserves SkinnedMesh & cloned skeleton
  const riggedExport = prepareExportScene(rig.root, {
    format: 'glb',
    fileName: 'test-rigged',
    includeRig: true,
    includeAnimations: true,
    includeTextures: false,
    mergeMeshes: false,
    consolidateMaterials: false,
    optimizeGeometry: true,
    lodLevel: 'medium',
    scale: 1,
    targetEngine: 'generic',
    pngTransparent: true,
    pngResolution: 1024,
  });
  let clonedSkinned: THREE.SkinnedMesh | null = null;
  riggedExport.scene.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) clonedSkinned = o;
  });
  assert.ok(clonedSkinned !== null, 'rigged export must preserve SkinnedMesh');
  assert.notEqual(
    (clonedSkinned as THREE.SkinnedMesh).skeleton,
    rig.skeleton,
    'SkeletonUtils.clone must bind cloned SkinnedMesh to cloned skeleton'
  );

  // Verify static merged export bakes posed SkinnedMesh vertices into world space
  const mergedExport = prepareExportScene(rig.root, {
    format: 'glb',
    fileName: 'test-merged',
    includeRig: false,
    includeAnimations: false,
    includeTextures: false,
    mergeMeshes: true,
    consolidateMaterials: false,
    optimizeGeometry: false,
    lodLevel: 'high',
    scale: 1,
    targetEngine: 'generic',
    pngTransparent: true,
    pngResolution: 1024,
  });
  let mergedMesh: THREE.Mesh | null = null;
  mergedExport.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) mergedMesh = o;
  });
  assert.ok(mergedMesh !== null, 'static merged export must produce a baked Mesh');
  const box = new THREE.Box3().setFromObject(mergedExport.scene);
  assert.ok(box.max.z > 0.15, `static merged export must bake flexed forearm pose (max.z=${box.max.z})`);
});
