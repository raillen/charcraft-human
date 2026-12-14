import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../core/catalog';
import { resolveHeadCenterY } from '../core/headProfiles';
import { randomizeCharacter } from '../core/prng';
import { CharacterConfig } from '../types/character';
import { computeBodyMetrics } from './anatomy/bodyMetrics';
import { computeFaceLandmarks } from './anatomy/landmarks';
import { BONE_INDEX, validateSkinAttributes } from './anatomy/skinWeights';
import { buildBack } from './builders/accessories/back';
import { buildBelt } from './builders/accessories/belt';
import { AccessoryBuildContext } from './builders/accessories/context';
import { buildHeadwear } from './builders/accessories/headwear';
import { buildBody } from './builders/body';
import { buildBottom } from './builders/bottom';
import { ModuleBuildContext } from './builders/context';
import { buildTop } from './builders/top';
import { ModularCharacterAssembly } from './characterBuilder';
import { disposeObject3D } from './dispose';
import { isLegsCoveredByBottom } from './garments/coverage';
import { resolveBottomLegCutoff } from './garments/fitting';
import { createHumanoidRig, resetRigToRestPose } from './rigSystem';
import { createStyledMaterial, DEFAULT_SCENE_LIGHT_STATE } from './shaderSystem';
import { ensureLowPolyResTestProvider } from './styles/lowpolyres/testProvider';
import { ensureMpfb2TestProvider } from './styles/mpfb2/testProvider';

ensureMpfb2TestProvider();
ensureLowPolyResTestProvider();

const BOTTOMS: CharacterConfig['bottom']['style'][] = [
  'skirt_short',
  'skirt_long',
  'dress_skirt',
  'pants',
  'cargo_pants',
  'shorts',
];

function assertFinite(root: THREE.Object3D, label: string): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.attributes.position;
    if (!position) return;
    for (let i = 0; i < position.count; i++) {
      assert.ok(Number.isFinite(position.getX(i)), `${label}: X`);
      assert.ok(Number.isFinite(position.getY(i)), `${label}: Y`);
      assert.ok(Number.isFinite(position.getZ(i)), `${label}: Z`);
    }
  });
}

test('randomized MPFB2 assembly builds finite skinned body and hair across seeds', () => {
  for (let i = 0; i < 48; i++) {
    const seed = `MOTION-QC-${String(i + 1).padStart(2, '0')}`;
    const config = randomizeCharacter(structuredClone(DEFAULT_CHARACTER_CONFIG), seed, {});
    config.bottom.style = BOTTOMS[i % BOTTOMS.length];
    config.rig.animation = i % 2 === 0 ? 'walk' : 'run';
    config.rig.isPlaying = true;
    const assembly = new ModularCharacterAssembly(config, false);
    try {
      assert.equal(config.artStyle, 'mpfb2');
      assertFinite(assembly.rig.root, seed);
      const mpfb2Body = assembly.rig.root.getObjectByName('MPFB2_Body');
      assert.ok(mpfb2Body instanceof THREE.SkinnedMesh, `${seed}: missing MPFB2_Body`);
      assembly.rig.root.traverse((object) => {
        if (!(object instanceof THREE.SkinnedMesh)) return;
        const result = validateSkinAttributes(object.geometry, assembly.rig.skeleton.bones.length);
        assert.equal(result.valid, true, `${seed}: ${object.name}: ${result.reason ?? ''}`);
      });
    } finally {
      assembly.dispose();
    }
  }
});

test('randomized garment and accessory builders stay coherent and skin-weighted', () => {
  for (let i = 0; i < 48; i++) {
    const seed = `MOTION-QC-${String(i + 1).padStart(2, '0')}`;
    const config = randomizeCharacter(structuredClone(DEFAULT_CHARACTER_CONFIG), seed, {});
    config.bottom.style = BOTTOMS[i % BOTTOMS.length];
    config.rig.animation = i % 2 === 0 ? 'walk' : 'run';
    config.rig.isPlaying = true;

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

    try {
      buildBody(ctx);
      buildTop(ctx);
      buildBottom(ctx);
      buildHeadwear(accCtx);
      buildBack(accCtx);
      buildBelt(accCtx);

      assertFinite(rig.root, seed);
      rig.root.traverse((object) => {
        if (!(object instanceof THREE.SkinnedMesh)) return;
        const result = validateSkinAttributes(object.geometry, rig.skeleton.bones.length);
        assert.equal(result.valid, true, `${seed}: ${object.name}: ${result.reason ?? ''}`);
      });

      const top = rig.root.getObjectByName('Top_OuterTorso');
      if (top instanceof THREE.Mesh) {
        top.geometry.computeBoundingBox();
        assert.ok(
          top.geometry.boundingBox!.min.y >= metrics.hipY * 0.9,
          `${seed}: top torso escaped the chest/hip region`
        );
      }

      if (['skirt_short', 'skirt_long', 'dress_skirt'].includes(config.bottom.style)) {
        const skirt = rig.root.getObjectByName('Skirt_Skinned');
        assert.ok(skirt instanceof THREE.SkinnedMesh, `${seed}: missing skinned skirt`);
        const skirtMaterial = Array.isArray(skirt.material) ? skirt.material[0] : skirt.material;
        assert.equal(skirtMaterial.userData.clothLegCollision, true, `${seed}: skirt collision missing`);
      }

      const cutoffY = resolveBottomLegCutoff(config, metrics);
      if (cutoffY !== null) {
        const body = rig.root.getObjectByName('Body_Skinned');
        assert.ok(body instanceof THREE.SkinnedMesh, `${seed}: missing body surface`);
        const index = body.geometry.index!;
        const { position, skinIndex, skinWeight } = body.geometry.attributes;
        const isLegVertex = (vertex: number) => {
          for (let k = 0; k < 4; k++) {
            const bone = skinIndex.getComponent(vertex, k);
            if (bone >= BONE_INDEX.thighL && bone <= BONE_INDEX.footR && skinWeight.getComponent(vertex, k) > 0.25) {
              return true;
            }
          }
          return false;
        };
        let legTriangles = 0;
        for (let tri = 0; tri < index.count; tri += 3) {
          const vertices = [index.getX(tri), index.getX(tri + 1), index.getX(tri + 2)];
          if (!vertices.every(isLegVertex)) continue;
          legTriangles++;
          const centroidY = vertices.reduce((y, vertex) => y + position.getY(vertex), 0) / 3;
          assert.ok(centroidY <= cutoffY + 0.037, `${seed}: exposed skin above the garment hem`);
        }
        assert.equal(legTriangles === 0, isLegsCoveredByBottom(config), `${seed}: incorrect leg coverage`);
      }

      if (config.accessories.back === 'cape') {
        const cape = rig.root.getObjectByName('Cape_Skinned');
        assert.ok(cape instanceof THREE.SkinnedMesh, `${seed}: cape must be skinned`);
        cape.geometry.computeBoundingBox();
        const box = cape.geometry.boundingBox!;
        assert.ok(box.min.z < -metrics.torsoDepth, `${seed}: cape must drape behind the body`);
        assert.ok(box.max.x - box.min.x > metrics.chestW, `${seed}: cape width collapsed`);
      }

      if (config.accessories.belt !== 'none') {
        const belt = rig.root.getObjectByName('Belt');
        assert.ok(belt, `${seed}: missing fitted belt`);
        let skinnedParts = 0;
        belt.traverse((object) => {
          if (object instanceof THREE.SkinnedMesh) skinnedParts++;
        });
        assert.ok(skinnedParts > 0, `${seed}: belt must follow the torso`);
      }

      if (config.accessories.headwear !== 'none') {
        assert.ok(rig.root.getObjectByName('Headwear'), `${seed}: missing headwear`);
      }

      const satchel = rig.root.getObjectByName('satchel-bag');
      if (satchel) {
        assert.equal(satchel.userData.clearance, true, `${seed}: satchel intersects the rig`);
      }
    } finally {
      disposeObject3D(rig.root);
      rig.skeletonHelper.dispose();
    }
  }
});
