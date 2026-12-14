import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../core/catalog';
import { resolveHeadCenterY } from '../core/headProfiles';
import { CharacterConfig } from '../types/character';
import { computeBodyMetrics } from './anatomy/bodyMetrics';
import { computeFaceLandmarks } from './anatomy/landmarks';
import { validateSkinAttributes } from './anatomy/skinWeights';
import { buildBack } from './builders/accessories/back';
import { AccessoryBuildContext } from './builders/accessories/context';
import { buildBottom } from './builders/bottom';
import { ModuleBuildContext } from './builders/context';
import { buildTop } from './builders/top';
import { ModularCharacterAssembly } from './characterBuilder';
import { disposeObject3D } from './dispose';
import { createHumanoidRig, evaluateRigPose, resetRigToRestPose } from './rigSystem';
import { applySecondaryMotion, createMotionState, hairMotionTarget, stepHairMotion } from './secondaryMotion';
import { createStyledMaterial, DEFAULT_SCENE_LIGHT_STATE } from './shaderSystem';
import { ensureLowPolyResTestProvider } from './styles/lowpolyres/testProvider';
import { ensureMpfb2TestProvider } from './styles/mpfb2/testProvider';

ensureMpfb2TestProvider();
ensureLowPolyResTestProvider();

const neutralJoints = structuredClone(DEFAULT_CHARACTER_CONFIG.rig.customJoints);

function buildClothRig(config: CharacterConfig) {
  const rig = createHumanoidRig();
  const metrics = computeBodyMetrics(config);
  const landmarks = computeFaceLandmarks(config, metrics.headRadius);
  resetRigToRestPose(rig, metrics);

  const makeMat: ModuleBuildContext['makeMat'] = (spec, matConfig, wireframe) =>
    createStyledMaterial(spec, matConfig.shader, wireframe, DEFAULT_SCENE_LIGHT_STATE);

  const ctx: ModuleBuildContext = {
    config,
    wireframe: false,
    rig,
    metrics,
    landmarks,
    makeMat,
    addOutline: () => {},
    register: (_slot, parent, group) => parent.add(group),
    clear: () => {},
  };

  const accCtx: AccessoryBuildContext = {
    config,
    rig,
    metrics,
    landmarks,
    style: config.artStyle,
    poly: config.materials.polyDensity,
    radius: metrics.headRadius,
    faceWidth: config.head.faceWidth * (config.body.gender === 'feminine' ? 0.96 : 1),
    crownY: resolveHeadCenterY(config.head, metrics.headRadius),
    wireframe: false,
    goldMetalMat: makeMat({ color: '#E2B857', roughness: 0.24, metalness: 0.82 }, config, false),
    makeMat,
    addOutline: () => {},
    register: (parent, group) => parent.add(group),
  };

  buildTop(ctx);
  buildBottom(ctx);
  buildBack(accCtx);

  return {
    rig,
    metrics,
    dispose: () => {
      disposeObject3D(rig.root);
      rig.skeletonHelper.dispose();
    },
  };
}

test('top torso and chest stay in anatomical rest space', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.bottom.style = 'skirt_long';
  config.top.style = 'tshirt';
  const built = buildClothRig(config);
  try {
    const top = built.rig.root.getObjectByName('Top_OuterTorso');
    assert.ok(top instanceof THREE.Mesh);
    top.geometry.computeBoundingBox();
    const minY = top.geometry.boundingBox!.min.y;
    const maxY = top.geometry.boundingBox!.max.y;
    assert.ok(minY >= built.metrics.hipY * 0.95, 'top must begin at the hips, not at the feet');
    assert.ok(maxY <= built.metrics.hipY + built.metrics.torsoHeight * 1.1);
    assert.ok(maxY > built.metrics.hipY + built.metrics.torsoHeight * 0.8);
  } finally {
    built.dispose();
  }
});

test('skirt, torso and pelvis are skinned and follow their animated bones', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.bottom.style = 'skirt_long';
  config.top.style = 'tshirt';
  const built = buildClothRig(config);
  try {
    const skirt = built.rig.root.getObjectByName('Skirt_Skinned');
    assert.ok(skirt instanceof THREE.SkinnedMesh);
    assert.equal(validateSkinAttributes(skirt.geometry, built.rig.skeleton.bones.length).valid, true);
    const before = new THREE.Vector3().fromBufferAttribute(skirt.geometry.attributes.position, 0);
    evaluateRigPose(built.rig, built.metrics, 'neutral', 'walk', true, 0.25, 'upright', neutralJoints);
    built.rig.root.updateMatrixWorld(true);
    built.rig.skeleton.update();
    const after = before.clone();
    skirt.applyBoneTransform(0, after);
    assert.ok(after.distanceTo(before) > 0.001, 'skirt hem must move with the legs');

    built.rig.root.traverse((object) => {
      if (!(object instanceof THREE.SkinnedMesh)) return;
      const result = validateSkinAttributes(object.geometry, built.rig.skeleton.bones.length);
      assert.equal(result.valid, true, `${object.name}: ${result.reason ?? ''}`);
    });
  } finally {
    built.dispose();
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
  const built = buildClothRig(config);
  try {
    const coat = built.rig.root.getObjectByName('Top_OuterTorso');
    assert.ok(coat instanceof THREE.SkinnedMesh);
    const material = Array.isArray(coat.material) ? coat.material[0] : coat.material;
    assert.equal(material.userData.clothLegCollision, true);
    assert.ok(coat.userData.secondaryFlex);
    assert.ok(coat.userData.secondaryRest);
  } finally {
    built.dispose();
  }
});

test('cape is skinned, collides with the legs and bends from the shoulders', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.accessories.back = 'cape';
  config.rig.animation = 'run';
  config.rig.isPlaying = true;
  const built = buildClothRig(config);
  try {
    const cape = built.rig.root.getObjectByName('Cape_Skinned');
    assert.ok(cape instanceof THREE.SkinnedMesh);
    assert.equal(validateSkinAttributes(cape.geometry, built.rig.skeleton.bones.length).valid, true);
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
      applySecondaryMotion(built.rig, config, built.metrics, state, i / 60, 1 / 60);
    }
    assert.ok(new THREE.Vector3().fromBufferAttribute(position, rootIndex).distanceTo(root) < 1e-5);
    assert.ok(new THREE.Vector3().fromBufferAttribute(position, tipIndex).distanceTo(tip) > 0.001);
  } finally {
    built.dispose();
  }
});

test('long hair bends at the tips while the rooted crown stays fixed', () => {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.mhpacks.enabled = false;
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
