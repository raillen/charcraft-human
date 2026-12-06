import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { resolveHeadCenterY } from '../core/headProfiles';
import {
  BACK_ACCESSORY_OPTIONS,
  BELT_OPTIONS,
  DEFAULT_CHARACTER_CONFIG,
  EARRING_OPTIONS,
  EYEWEAR_OPTIONS,
  FACEWEAR_OPTIONS,
  HAND_ACCESSORY_OPTIONS,
  HEADWEAR_OPTIONS,
  NECKWEAR_OPTIONS,
} from '../core/catalog';
import { AccessoriesParams, CharacterConfig } from '../types/character';
import { computeBodyMetrics } from './anatomy/bodyMetrics';
import { computeFaceLandmarks } from './anatomy/landmarks';
import { buildHead } from './builders/head';
import { AccessoryBuildContext } from './builders/accessories/context';
import { buildHeadwear } from './builders/accessories/headwear';
import { buildEyewear } from './builders/accessories/eyewear';
import { buildFacewear } from './builders/accessories/facewear';
import { buildEarrings } from './builders/accessories/earrings';
import { buildNeckwear } from './builders/accessories/neckwear';
import { buildBack } from './builders/accessories/back';
import { buildBelt } from './builders/accessories/belt';
import { buildHands } from './builders/accessories/hands';
import { disposeObject3D } from './dispose';
import { createHumanoidRig, resetRigToRestPose } from './rigSystem';
import { computeMeshStats } from './sceneStats';
import { createStyledMaterial, DEFAULT_SCENE_LIGHT_STATE } from './shaderSystem';

type AccessoryKey = keyof Pick<
  AccessoriesParams,
  'headwear' | 'eyewear' | 'neckwear' | 'back' | 'hands' | 'facewear' | 'earrings' | 'belt'
>;

const ACCESSORY_CASES: Array<{ key: AccessoryKey; options: Array<{ id: string }> }> = [
  { key: 'headwear', options: HEADWEAR_OPTIONS },
  { key: 'eyewear', options: EYEWEAR_OPTIONS },
  { key: 'neckwear', options: NECKWEAR_OPTIONS },
  { key: 'back', options: BACK_ACCESSORY_OPTIONS },
  { key: 'hands', options: HAND_ACCESSORY_OPTIONS },
  { key: 'facewear', options: FACEWEAR_OPTIONS },
  { key: 'earrings', options: EARRING_OPTIONS },
  { key: 'belt', options: BELT_OPTIONS },
];

function buildAccessoriesRig(config: CharacterConfig, includeHead = false) {
  const rig = createHumanoidRig();
  const metrics = computeBodyMetrics(config);
  const landmarks = computeFaceLandmarks(config, metrics.headRadius);
  resetRigToRestPose(rig, metrics);

  const makeMat: AccessoryBuildContext['makeMat'] = (spec, matConfig, wireframe) =>
    createStyledMaterial(spec, matConfig.shader, wireframe, DEFAULT_SCENE_LIGHT_STATE);

  if (includeHead) {
    buildHead({
      config,
      wireframe: false,
      rig,
      metrics,
      landmarks,
      makeMat,
      addOutline: () => {},
      register: (_slot, parent, group) => parent.add(group),
      clear: () => {},
    });
  }

  const ctx: AccessoryBuildContext = {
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

  buildHeadwear(ctx);
  buildEyewear(ctx);
  buildFacewear(ctx);
  buildEarrings(ctx);
  buildNeckwear(ctx);
  buildBack(ctx);
  buildBelt(ctx);
  buildHands(ctx);

  return {
    rig,
    metrics,
    landmarks,
    dispose: () => {
      disposeObject3D(rig.root);
      rig.skeletonHelper.dispose();
    },
  };
}

function assertFiniteMeshes(root: THREE.Object3D, label: string): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.attributes.position;
    if (!position) return;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      assert.ok(
        Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z),
        `${label}: non-finite vertex at ${i}`
      );
    }
  });
}

test('every accessory option builds finite geometry without throwing', () => {
  for (const { key, options } of ACCESSORY_CASES) {
    for (const option of options) {
      const config: CharacterConfig = structuredClone(DEFAULT_CHARACTER_CONFIG);
      (config.accessories as AccessoriesParams)[key] = option.id as never;

      const label = `${key}:${option.id}`;
      const built = buildAccessoriesRig(config);
      try {
        assertFiniteMeshes(built.rig.root, label);
        const stats = computeMeshStats(built.rig.root, config.shader.outlineEnabled);
        if (option.id !== 'none') {
          assert.ok(stats.meshes > 0, `${label}: expected at least one mesh`);
          assert.ok(stats.vertices > 0, `${label}: expected vertices`);
        }
      } finally {
        built.dispose();
      }
    }
  }
});

test('mask surface stays in front of the sculpted nose and lips', () => {
  for (const [facewear, eyewear, landmark] of [
    ['bandana_mask', 'none', 'noseTip'],
    ['mask_surgical', 'round_glasses', 'mouthCenter'],
  ] as const) {
    const config: CharacterConfig = structuredClone(DEFAULT_CHARACTER_CONFIG);
    config.accessories.facewear = facewear;
    config.accessories.eyewear = eyewear;

    const built = buildAccessoriesRig(config, true);
    try {
      built.rig.root.updateMatrixWorld(true);
      const anchor = built.rig.head.localToWorld(
        built.landmarks[landmark].position.clone()
      );
      const raycaster = new THREE.Raycaster(
        new THREE.Vector3(anchor.x, anchor.y, anchor.z + 1),
        new THREE.Vector3(0, 0, -1)
      );
      const hits = raycaster
        .intersectObject(built.rig.root, true)
        .filter((hit) => !hit.object.userData.isOutline && hit.object.visible);

      assert.ok(hits.length > 0, `${facewear}: expected geometry in front of the face`);
      assert.equal(
        hits[0].object.userData.accessoryPart,
        'face-mask',
        `${facewear}: the mask must be the first surface in front of ${landmark}`
      );
    } finally {
      built.dispose();
    }
  }
});

test('a helmet suppresses eyewear and earrings', () => {
  const config: CharacterConfig = structuredClone(DEFAULT_CHARACTER_CONFIG);
  config.accessories.headwear = 'helmet';
  config.accessories.eyewear = 'goggles';
  config.accessories.earrings = 'drops';

  const built = buildAccessoriesRig(config);
  const parts = new Set<string>();
  try {
    built.rig.root.traverse((object) => {
      const part = object.userData.accessoryPart;
      if (typeof part === 'string') parts.add(part);
    });
  } finally {
    built.dispose();
  }

  assert.equal(parts.has('headwear'), true);
  assert.equal(parts.has('eyewear'), false);
  assert.equal(parts.has('earrings'), false);
});
