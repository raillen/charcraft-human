import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../../core/catalog';
import { getStyleModule } from '../registry';
import { setRawProvider, getWeights, getBaseMesh } from './data';
import { bakeBody, computeSkinWeights, getBakedBody } from './morph';
import { buildRealSkinWeights } from './skinWeights';

setRawProvider({
  base: () => readFileSync(join(process.cwd(), 'assets/makehuman/base.obj'), 'utf8'),
  target: (suffix) => {
    try {
      return readFileSync(join(process.cwd(), 'assets/makehuman/targets', suffix), 'utf8');
    } catch {
      return null;
    }
  },
  weights: () => readFileSync(join(process.cwd(), 'assets/makehuman/default_weights.mhw'), 'utf8'),
  skel: () => readFileSync(join(process.cwd(), 'assets/makehuman/default.mhskel'), 'utf8'),
});

test('makehuman bake normalizes height to metrics and stays finite', () => {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = 'lowpolyres';
  const m = getStyleModule('lowpolyres').computeMetrics(cfg);
  const b = bakeBody(cfg, m.totalHeight);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < b.positions.length; i += 3) {
    assert.ok(Number.isFinite(b.positions[i]) && Number.isFinite(b.positions[i + 1]) && Number.isFinite(b.positions[i + 2]));
    minY = Math.min(minY, b.positions[i + 1]);
    maxY = Math.max(maxY, b.positions[i + 1]);
  }
  assert.ok(Math.abs(minY) < 1e-6, 'feet on ground');
  assert.ok(Math.abs(maxY - m.totalHeight) < 1e-4, 'height matches semantic metrics');
  assert.ok(b.chestW > 0 && b.headRadius > 0 && b.shoulderX > 0);
  assert.ok(b.indices.length > 0);
});

test('makehuman morphs respond to muscle and fat semantics', () => {
  const lean = structuredClone(DEFAULT_CHARACTER_CONFIG);
  lean.artStyle = 'lowpolyres';
  lean.body.musculature = 1;
  lean.body.bodyFat = 0.05;
  const plus = structuredClone(DEFAULT_CHARACTER_CONFIG);
  plus.artStyle = 'lowpolyres';
  plus.body.musculature = 0.1;
  plus.body.bodyFat = 0.95;
  const a = bakeBody(lean, 1.6);
  const b = bakeBody(plus, 1.6);
  const bellyFront = (p: Float32Array) => {
    let mz = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1];
      if (y > 0.5 * 1.6 && y < 0.62 * 1.6 && Math.abs(p[i]) < 0.2) mz = Math.max(mz, p[i + 2]);
    }
    return mz;
  };
  assert.ok(bellyFront(b.positions) > bellyFront(a.positions), 'plus-size belly protrudes more than lean');
  let diff = 0;
  for (let i = 0; i < a.positions.length; i++) diff = Math.max(diff, Math.abs(a.positions[i] - b.positions[i]));
  assert.ok(diff > 1e-3, 'muscle/fat semantics change the mesh');
});

test('real MakeHuman weights bind leg verts to leg bones and joints exist', () => {
  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = 'lowpolyres';
  const mod = getStyleModule('lowpolyres');
  const m = mod.computeMetrics(cfg);
  const b = getBakedBody(cfg, m.totalHeight);
  const base = getBaseMesh();
  const weights = getWeights();
  assert.ok(weights, 'official weights loaded');
  assert.ok(Object.keys(b.joints).length > 50, 'joint cubes transformed');
  const rig = mod.createRig();
  const names = rig.skeleton.bones.map((x) => x.name);
  const real = buildRealSkinWeights(base.map, base.positions.length / 3, weights!, names, base.renderToCompact);
  assert.ok(real, 'real weights cover every render vertex');
  assert.equal(real!.skinIndex.length / 4, b.positions.length / 3);
  const H = m.totalHeight;
  let checked = 0;
  for (let v = 0; v < b.positions.length / 3; v++) {
    const x = b.positions[v * 3], y = b.positions[v * 3 + 1];
    if (y > 0.2 * H && y < 0.3 * H && Math.abs(Math.abs(x) - m.hipOffsetX) < 0.05 * H) {
      const top = names[real!.skinIndex[v * 4]];
      assert.ok(/^(Thigh|Shin|Foot)_[LR]$/.test(top), `shin vert bound to ${top}`);
      checked++;
      if (checked > 40) break;
    }
  }
  assert.ok(checked > 0, 'found shin verts to check');
});

test('skin weights normalize to 1 per vertex', () => {
  const positions = new Float32Array([0, 0.5, 0, 0.1, 0.8, 0]);
  const segments: Array<[THREE.Vector3, THREE.Vector3]> = [
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)],
  ];
  const { skinWeight, skinIndex } = computeSkinWeights(positions, segments);
  for (let v = 0; v < 2; v++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      sum += skinWeight[v * 4 + k];
      assert.ok(skinIndex[v * 4 + k] === 0);
    }
    assert.ok(Math.abs(sum - 1) < 1e-5);
  }
});

test('modular assembly skins cleanly across poses and hand grip without floor or finger spikes', async () => {
  const { ModularCharacterAssembly } = await import('../../characterBuilder');
  const { evaluateRigPose } = await import('../../rigSystem');
  const { DEFAULT_CUSTOM_JOINTS } = await import('../../../core/catalog');

  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = 'lowpolyres';
  const assembly = new ModularCharacterAssembly(cfg);

  let foundBody: THREE.SkinnedMesh | undefined;
  assembly.rig.root.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh && o.name === 'LowPolyRes_Body') {
      foundBody = o;
    }
  });
  assert.ok(foundBody, 'LowPolyRes_Body skinned mesh exists');
  const mesh: THREE.SkinnedMesh = foundBody;
  const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const uvAttr = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
  const normAttr = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
  assert.ok(uvAttr && uvAttr.count === posAttr.count, 'UVs match render vertices');
  assert.ok(normAttr && normAttr.count === posAttr.count, 'normals match render vertices');

  for (let i = 0; i < normAttr.count; i++) {
    const len = Math.hypot(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    assert.ok(Number.isFinite(len) && len > 0.9, `valid unit normal at ${i}`);
    assert.ok(Number.isFinite(uvAttr.getX(i)) && Number.isFinite(uvAttr.getY(i)));
  }

  const evalPoseBounds = (
    pose: 'apose' | 'tpose' | 'neutral',
    anim: 'none' | 'walk' | 'run' | 'wave',
    grip: number
  ) => {
    evaluateRigPose(
      assembly.rig,
      assembly.metrics,
      pose,
      anim,
      anim !== 'none',
      0.35,
      'upright',
      DEFAULT_CUSTOM_JOINTS,
      0,
      { gripLeft: grip, gripRight: grip }
    );
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    const v = new THREE.Vector3();
    let minY = Infinity;
    let maxY = -Infinity;
    const handLPos = assembly.rig.handL.getWorldPosition(new THREE.Vector3());
    let maxHandDelta = 0;

    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i);
      mesh.applyBoneTransform(i, v);
      assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), 'skinned vert finite');
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
      if (posAttr.getX(i) > handLPos.x + 0.03 && Math.abs(posAttr.getY(i) - handLPos.y) < 0.25) {
        maxHandDelta = Math.max(maxHandDelta, v.distanceTo(handLPos));
      }
    }
    return { minY, maxY, maxHandDelta };
  };

  for (const pose of ['apose', 'tpose', 'neutral'] as const) {
    const b = evalPoseBounds(pose, 'none', 0);
    assert.ok(b.minY > -0.015 && b.minY < 0.015, `${pose} grounded (minY=${b.minY})`);
    assert.ok(b.maxY > assembly.metrics.totalHeight * 0.94, `${pose} upright height`);
  }

  const gripBounds = evalPoseBounds('neutral', 'none', 1);
  assert.ok(gripBounds.maxHandDelta < 0.26, `curled hand stays compact (maxHandDelta=${gripBounds.maxHandDelta})`);

  for (const anim of ['walk', 'run', 'wave'] as const) {
    const b = evalPoseBounds('neutral', anim, 0.2);
    const maxAllowed = anim === 'wave' ? assembly.metrics.totalHeight + 0.55 : assembly.metrics.totalHeight + 0.25;
    assert.ok(b.minY > -0.15 && b.maxY < maxAllowed, `${anim} stays within plausible height bounds (maxY=${b.maxY})`);
  }
});

test('regional body and facial sculpting parameters deform anatomical targets', () => {
  const baseCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  baseCfg.artStyle = 'lowpolyres';
  baseCfg.body.gender = 'feminine';
  const baseBake = getBakedBody(baseCfg);

  const sculptedCfg = structuredClone(baseCfg);
  sculptedCfg.body.bustVolume = 0.95;
  sculptedCfg.body.gluteVolume = 0.95;
  sculptedCfg.body.thighThickness = 0.95;
  sculptedCfg.body.armThickness = 0.95;
  sculptedCfg.head.jawWidth = 1.24;
  sculptedCfg.head.noseProjection = 1.35;
  const sculpted = getBakedBody(sculptedCfg);

  assert.ok(Math.abs(sculpted.facePoints.jawL[0]) > Math.abs(baseBake.facePoints.jawL[0]) + 0.002, 'jawWidth widens jaw');
  assert.ok(sculpted.facePoints.noseTip[2] > baseBake.facePoints.noseTip[2] + 0.002, 'noseProjection projects nose tip');

  let maxChestZBase = -Infinity;
  let maxChestZSculpted = -Infinity;
  let minGluteZBase = Infinity;
  let minGluteZSculpted = Infinity;
  const H = baseBake.height;

  for (let i = 0; i < baseBake.positions.length; i += 3) {
    const yb = baseBake.positions[i + 1];
    const zb = baseBake.positions[i + 2];
    const ys = sculpted.positions[i + 1];
    const zs = sculpted.positions[i + 2];
    if (yb > H * 0.68 && yb < H * 0.78 && Math.abs(baseBake.positions[i]) < 0.18) {
      maxChestZBase = Math.max(maxChestZBase, zb);
    }
    if (ys > H * 0.68 && ys < H * 0.78 && Math.abs(sculpted.positions[i]) < 0.18) {
      maxChestZSculpted = Math.max(maxChestZSculpted, zs);
    }
    if (yb > H * 0.48 && yb < H * 0.56 && Math.abs(baseBake.positions[i]) < 0.18) {
      minGluteZBase = Math.min(minGluteZBase, zb);
    }
    if (ys > H * 0.48 && ys < H * 0.56 && Math.abs(sculpted.positions[i]) < 0.18) {
      minGluteZSculpted = Math.min(minGluteZSculpted, zs);
    }
  }
  assert.ok(maxChestZSculpted > maxChestZBase + 0.005, 'bustVolume increases anterior chest projection');
  assert.ok(minGluteZSculpted < minGluteZBase - 0.005, 'gluteVolume increases posterior glute projection');
});

test('hair aligns around MakeHuman neurocranium fit and legacy configs merge cleanly', async () => {
  const { ModularCharacterAssembly } = await import('../../characterBuilder');
  const { mergeCharacterConfig } = await import('../../../core/schema');

  const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  cfg.artStyle = 'lowpolyres';
  cfg.hair.style = 'side_part';

  const baked = getBakedBody(cfg);
  assert.ok(baked.cranium.center[2] > 0.02, 'cranium center accounts for MakeHuman forward head offset');

  const assembly = new ModularCharacterAssembly(cfg);
  try {
    assembly.rig.root.updateMatrixWorld(true);
    const hairGroup = assembly.rig.root.getObjectByName('MHPack_hair');
    assert.ok(hairGroup, 'MakeHuman pack hair group mounted for lowpolyres');
    const hairBox = new THREE.Box3();
    let hairMeshes = 0;
    hairGroup.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh && !o.userData.isOutline) {
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          hairBox.expandByPoint(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
        }
        hairMeshes++;
      }
    });
    assert.ok(hairMeshes > 0, 'MakeHuman pack hair skinned mesh mounted cleanly');
    const hairCenter = hairBox.getCenter(new THREE.Vector3());
    assert.ok(hairCenter.z > 0.01, `hair sits forward over MakeHuman skull (centerZ=${hairCenter.z})`);
    assert.ok(
      hairCenter.y > baked.headBaseY * 0.85 && hairCenter.y < baked.height + 0.15,
      `hair aligns vertically with MakeHuman head (centerY=${hairCenter.y})`
    );

    const baldCfg = structuredClone(cfg);
    baldCfg.mhpacks.hairId = 'none';
    assembly.syncConfig(baldCfg, false);
    assert.equal(assembly.rig.root.getObjectByName('MHPack_hair'), undefined, 'hairId=none clears pack hair');
  } finally {
    assembly.dispose();
  }

  // Legacy config missing new anatomical body fields
  const legacy = mergeCharacterConfig({
    artStyle: 'makehuman',
    body: {
      gender: 'neutral',
      age: 'adult',
      height: 1.0,
      weight: 0.5,
      musculature: 0.5,
      bodyFat: 0.3,
    },
  });
  assert.equal(legacy.artStyle, 'lowpolyres');
  assert.equal(legacy.body.muscleDefinition, DEFAULT_CHARACTER_CONFIG.body.muscleDefinition);
  assert.equal(legacy.body.gluteVolume, DEFAULT_CHARACTER_CONFIG.body.gluteVolume);
  assert.equal(legacy.body.thighThickness, DEFAULT_CHARACTER_CONFIG.body.thighThickness);
  assert.equal(legacy.body.bustVolume, DEFAULT_CHARACTER_CONFIG.body.bustVolume);
});

