import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { DEFAULT_CHARACTER_CONFIG } from '../../../core/catalog';
import {
  AgeGroup,
  FaceExpression,
  HeadShape,
  Mpfb2RigPreset,
} from '../../../types/character';
import { validateSkinAttributes } from '../../anatomy/skinWeights';
import { ModularCharacterAssembly } from '../../characterBuilder';
import { evaluateRigPose, resetRigToRestPose } from '../../rigSystem';
import { getStyleModule } from '../registry';
import {
  getMpfb2BaseMesh,
  getMpfb2MacroConfig,
  getMpfb2RigWeights,
  getMpfb2TargetDeltas,
} from './data';
import { computeMpfb2MacroStack } from './macroStack';
import { getBakedMpfb2Body } from './morph';
import { buildMpfb2SkinWeights } from './skinWeights';
import { getUvAtlasLut } from './skinTexture';
import { getMpfb2SubdivisionData } from './subdivision';
import {
  collectCommonInteractiveTargets,
  computeMpfb2TargetStack,
} from './targetMapping';
import { ensureMpfb2TestProvider } from './testProvider';

ensureMpfb2TestProvider();

const TARGETS_ROOT = join(process.cwd(), 'public/assets/mpfb2/targets');
const RIG_PRESETS: readonly Mpfb2RigPreset[] = [
  'default',
  'game_engine',
  'game_engine_with_breast',
  'mixamo',
];

function maxPositionDiff(a: Float32Array, b: Float32Array): number {
  assert.equal(a.length, b.length);
  let best = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > best) best = d;
  }
  return best;
}

test('MPFB2 base mesh and Catmull-Clark level-1 subdivision produce expected exact counts and finite unit normals', () => {
  const baseCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  baseCfg.artStyle = 'mpfb2';
  baseCfg.mpfb2.subdivisionLevel = 0;
  const level0 = getBakedMpfb2Body(baseCfg);
  assert.equal(level0.compactPositions.length / 3, 13380);
  assert.equal(level0.indices.length / 3, 13378 * 2);

  const subCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  subCfg.artStyle = 'mpfb2';
  subCfg.mpfb2.subdivisionLevel = 1;
  const level1 = getBakedMpfb2Body(subCfg);
  assert.equal(level1.compactPositions.length / 3, 53514);
  assert.equal(level1.indices.length / 3, 107024);

  let min0Y = Infinity;
  let max0Y = -Infinity;
  for (let i = 1; i < level0.positions.length; i += 3) {
    min0Y = Math.min(min0Y, level0.positions[i]);
    max0Y = Math.max(max0Y, level0.positions[i]);
  }
  assert.ok(Math.abs(min0Y) < 1e-5, `expected L0 feet grounded at y=0, got ${min0Y}`);
  assert.ok(Math.abs(max0Y - level0.height) < 1e-4, `expected L0 maxY=${level0.height}, got ${max0Y}`);

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < level1.positions.length; i += 3) {
    const x = level1.positions[i];
    const y = level1.positions[i + 1];
    const z = level1.positions[i + 2];
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);

    const nx = level1.normals[i];
    const ny = level1.normals[i + 1];
    const nz = level1.normals[i + 2];
    const nLen = Math.hypot(nx, ny, nz);
    assert.ok(Number.isFinite(nLen) && Math.abs(nLen - 1) < 1e-3, `bad normal length ${nLen}`);
  }
  for (let i = 0; i < level1.uvs.length; i++) {
    assert.ok(level1.uvs[i] >= -1e-4 && level1.uvs[i] <= 1.0001);
  }
  assert.ok(Math.abs(minY) < 1e-3, `expected L1 feet grounded within 1mm, got ${minY}`);
  assert.ok(Math.abs(maxY - level1.height) < 1e-3, `expected L1 maxY=${level1.height}, got ${maxY}`);
});

test('MPFB2 macro stack resolves valid on-disk targets across baby/child/teen/adult/elder, ancestry, proportions, and female breast controls', () => {
  const macroConfig = getMpfb2MacroConfig();
  const ages: AgeGroup[] = ['baby', 'child', 'teen', 'adult', 'elder'];

  for (const age of ages) {
    const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    cfg.artStyle = 'mpfb2';
    cfg.body.age = age;
    cfg.body.gender = age === 'baby' ? 'neutral' : 'feminine';
    cfg.mpfb2.ancestryAfrican = 0.5;
    cfg.mpfb2.ancestryAsian = 0.3;
    cfg.mpfb2.ancestryCaucasian = 0.2;
    cfg.mpfb2.proportions = 0.85;
    cfg.mpfb2.breastCupSize = 0.8;
    cfg.mpfb2.breastFirmness = 0.2;

    const stack = computeMpfb2MacroStack(cfg, macroConfig);
    assert.ok(stack.length > 0, `macro stack empty for age=${age}`);
    let nonEmptyCount = 0;
    for (const entry of stack) {
      assert.ok(Number.isFinite(entry.weight) && entry.weight > 0);
      assert.ok(existsSync(join(TARGETS_ROOT, entry.path)), `missing macro target: ${entry.path}`);
      const deltas = getMpfb2TargetDeltas(entry.path);
      assert.ok(deltas instanceof Map, `invalid macro target: ${entry.path}`);
      if (deltas.size > 0) nonEmptyCount++;
    }
    assert.ok(nonEmptyCount > 0, `expected non-empty deltas for age=${age}`);
  }

  const babyCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  babyCfg.body.age = 'baby';
  const adultCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  adultCfg.body.age = 'adult';
  const babyBaked = getBakedMpfb2Body(babyCfg);
  const adultBaked = getBakedMpfb2Body(adultCfg);
  assert.ok(babyBaked.height < adultBaked.height * 0.65, 'baby stature is substantially shorter than adult');
  assert.ok(babyBaked.headRadius / babyBaked.height > adultBaked.headRadius / adultBaked.height, 'baby has larger head-to-body ratio');
});

test('MPFB2 interactive targets exist on disk and deform body, head shapes, and expressions distinctly', () => {
  const macroConfig = getMpfb2MacroConfig();

  // Check static interactive list
  const commonPaths = collectCommonInteractiveTargets();
  assert.ok(commonPaths.length > 40);
  for (const p of commonPaths) {
    assert.ok(existsSync(join(TARGETS_ROOT, p)), `missing interactive target: ${p}`);
    const deltas = getMpfb2TargetDeltas(p);
    assert.ok(deltas.size > 0, `empty interactive target: ${p}`);
  }

  // Head shapes produce distinct cranial/jaw geometry
  const baselineCfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
  baselineCfg.mpfb2.subdivisionLevel = 0;
  baselineCfg.head.headShape = 'oval';
  const baseline = getBakedMpfb2Body(baselineCfg);

  const testedShapes: HeadShape[] = ['round', 'square', 'diamond', 'heart', 'rectangle', 'triangle'];
  for (const shape of testedShapes) {
    const cfg = structuredClone(baselineCfg);
    cfg.head.headShape = shape;
    const stack = computeMpfb2TargetStack(cfg, macroConfig);
    for (const entry of stack) {
      assert.ok(existsSync(join(TARGETS_ROOT, entry.path)), `missing target ${entry.path} for shape=${shape}`);
    }
    const shaped = getBakedMpfb2Body(cfg);
    assert.ok(
      maxPositionDiff(baseline.compactPositions, shaped.compactPositions) > 0.002,
      `headShape=${shape} should visibly deform MPFB2 head`
    );
  }

  // Expression units load and deform face vertices when enabled
  const neutralFaceCfg = structuredClone(baselineCfg);
  neutralFaceCfg.mpfb2.facialMorphExpressions = true;
  neutralFaceCfg.eyes.expression = 'neutral';
  const neutralFace = getBakedMpfb2Body(neutralFaceCfg);

  const expressions: FaceExpression[] = ['happy', 'confident', 'surprised', 'angry', 'sad', 'playful'];
  for (const expr of expressions) {
    const cfg = structuredClone(neutralFaceCfg);
    cfg.eyes.expression = expr;
    const stack = computeMpfb2TargetStack(cfg, macroConfig);
    for (const entry of stack) {
      assert.ok(existsSync(join(TARGETS_ROOT, entry.path)), `missing target ${entry.path} for expression=${expr}`);
    }
    const exprBody = getBakedMpfb2Body(cfg);
    assert.ok(
      maxPositionDiff(neutralFace.compactPositions, exprBody.compactPositions) > 0.001,
      `expression=${expr} should visibly deform MPFB2 face`
    );
  }

  // Muscle & fat change geometry materially
  const muscularCfg = structuredClone(baselineCfg);
  muscularCfg.body.musculature = 0.95;
  muscularCfg.body.bodyFat = 0.05;
  const softCfg = structuredClone(baselineCfg);
  softCfg.body.musculature = 0.1;
  softCfg.body.bodyFat = 0.92;
  assert.ok(
    maxPositionDiff(getBakedMpfb2Body(muscularCfg).compactPositions, getBakedMpfb2Body(softCfg).compactPositions) > 0.01
  );
});

test('all 4 MPFB2 rig presets cover 100% of base and subdivided vertices cleanly and assemble without NaN or clipping', () => {
  const base = getMpfb2BaseMesh();
  const subdivision = getMpfb2SubdivisionData(base);
  const styleMod = getStyleModule('mpfb2');

  for (const preset of RIG_PRESETS) {
    const weights = getMpfb2RigWeights(preset);
    const rig = styleMod.createRig();
    const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    cfg.artStyle = 'mpfb2';
    cfg.mpfb2.rigPreset = preset;
    if (preset === 'game_engine_with_breast') cfg.body.gender = 'feminine';

    const l0Cfg = { ...cfg, mpfb2: { ...cfg.mpfb2, subdivisionLevel: 0 as const } };
    const baked0 = getBakedMpfb2Body(l0Cfg);
    const baked = getBakedMpfb2Body(cfg);
    const metrics = styleMod.computeMetrics(cfg);
    styleMod.placeRig?.(rig, metrics, cfg);
    const boneNames = rig.skeleton.bones.map((b) => b.name);

    // Level-0 skin weights
    const level0Weights = buildMpfb2SkinWeights(
      preset,
      base.globalToCompact,
      base.positions.length / 3,
      base.compactQuads,
      weights,
      boneNames,
      base.renderToCompact
    );
    const geo0 = new THREE.BufferGeometry();
    geo0.setAttribute('position', new THREE.BufferAttribute(baked0.positions, 3));
    geo0.setAttribute('skinIndex', new THREE.BufferAttribute(level0Weights.skinIndex, 4));
    geo0.setAttribute('skinWeight', new THREE.BufferAttribute(level0Weights.skinWeight, 4));
    const check0 = validateSkinAttributes(geo0, boneNames.length);
    assert.equal(check0.valid, true, `${preset} L0 weights invalid: ${check0.reason ?? ''}`);

    // Level-1 subdivided skin weights
    const level1Weights = buildMpfb2SkinWeights(
      preset,
      base.globalToCompact,
      base.positions.length / 3,
      base.compactQuads,
      weights,
      boneNames,
      base.renderToCompact,
      subdivision
    );
    const geo1 = new THREE.BufferGeometry();
    geo1.setAttribute('position', new THREE.BufferAttribute(baked.positions, 3));
    geo1.setAttribute('skinIndex', new THREE.BufferAttribute(level1Weights.skinIndex, 4));
    geo1.setAttribute('skinWeight', new THREE.BufferAttribute(level1Weights.skinWeight, 4));
    const check1 = validateSkinAttributes(geo1, boneNames.length);
    assert.equal(check1.valid, true, `${preset} L1 weights invalid: ${check1.reason ?? ''}`);

    assert.equal(level1Weights.skinWeight.length / 4, baked.positions.length / 3);
    assert.ok(rig.hips.position.y > 0.4 * baked.height && rig.hips.position.y < 0.7 * baked.height);

    // Evaluate rest and posed rig rotations
    resetRigToRestPose(rig, metrics);
    evaluateRigPose(rig, metrics, 'heroic', 'none', false, 0, cfg.body.posture, cfg.rig.customJoints);
    rig.root.updateMatrixWorld(true);
    const headPos = new THREE.Vector3();
    rig.head.getWorldPosition(headPos);
    assert.ok(Number.isFinite(headPos.x) && Number.isFinite(headPos.y) && Number.isFinite(headPos.z));
    assert.ok(headPos.y > rig.hips.position.y);
    rig.skeletonHelper.dispose();
  }

  // Full ModularCharacterAssembly check for both default and mixamo presets
  for (const preset of ['default', 'mixamo'] as const) {
    const cfg = structuredClone(DEFAULT_CHARACTER_CONFIG);
    cfg.artStyle = 'mpfb2';
    cfg.mpfb2.rigPreset = preset;
    cfg.mpfb2.subdivisionLevel = 1;
    cfg.rig.pose = 'wave';

    const assembly = new ModularCharacterAssembly(cfg, false);
    try {
      const bodyMesh = assembly.rig.root.getObjectByName('MPFB2_Body');
      assert.ok(bodyMesh instanceof THREE.SkinnedMesh, `${preset}: missing MPFB2_Body`);
      const check = validateSkinAttributes(bodyMesh.geometry, assembly.rig.skeleton.bones.length);
      assert.equal(check.valid, true, `${preset} assembly weights invalid: ${check.reason ?? ''}`);
      assert.ok(assembly.metrics.totalHeight > 1.4 && assembly.metrics.totalHeight < 2.2);
    } finally {
      assembly.dispose();
    }
  }
});

test('MPFB2 skin atlas carries coherent mottling and joint flush in body space', () => {
  const lut = getUvAtlasLut();
  const S = lut.size;
  let covered = 0, mean = 0, maxAbs = 0, flushPeak = 0;
  let kneeFlush = 0, headFlush = 0;
  let neighbourJump = 0, neighbourPairs = 0;
  for (let i = 0; i < S * S; i++) {
    if (!lut.mask[i]) continue;
    covered++;
    const m = lut.mottle[i];
    assert.ok(Number.isFinite(m));
    mean += m;
    maxAbs = Math.max(maxAbs, Math.abs(m));
    const f = lut.flush[i];
    assert.ok(f >= 0 && f <= 1);
    flushPeak = Math.max(flushPeak, f);
    const y = lut.coords[i * 3 + 1];
    if (y > 0.24 && y < 0.32) kneeFlush = Math.max(kneeFlush, f);
    if (y > 0.88) headFlush = Math.max(headFlush, f);
    // Mottling must be smooth texel-to-texel inside an island (no speckle).
    const right = i + 1;
    if ((i % S) < S - 1 && lut.mask[right]) {
      const dy = Math.abs(lut.coords[right * 3 + 1] - y);
      if (dy < 0.004) {
        neighbourJump += Math.abs(lut.mottle[right] - m);
        neighbourPairs++;
      }
    }
  }
  assert.ok(covered > S * S * 0.3, `atlas coverage ${covered}`);
  mean /= covered;
  assert.ok(Math.abs(mean) < 0.2, `mottle mean ${mean}`);
  assert.ok(maxAbs > 0.05 && maxAbs < 1.2, `mottle range ${maxAbs}`);
  assert.ok(neighbourJump / Math.max(1, neighbourPairs) < 0.05, 'mottle is not smooth');
  assert.ok(flushPeak > 0.5, `flush peak ${flushPeak}`);
  assert.ok(kneeFlush > 0.3, `knee flush ${kneeFlush}`);
  assert.equal(headFlush, 0, 'face must not receive joint flush');
});
