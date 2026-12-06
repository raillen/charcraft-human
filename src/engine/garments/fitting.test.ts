import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { CharacterConfig } from '../../types/character';
import { createTorsoGeometry } from '../geometryHelpers';
import {
  openFrontTorso,
  resolveSleeveEndY,
  resolveTopSilhouette,
} from './fitting';

function makeConfig(patch: (config: CharacterConfig) => void): CharacterConfig {
  const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
  patch(config);
  return config;
}

const METRICS = {
  totalHeight: 1.7,
  hipY: 0.9,
  torsoHeight: 0.5,
  neckHeight: 0.1,
  neckRadius: 0.05,
  headRadius: 0.18,
  chestW: 0.2,
  waistW: 0.17,
  hipW: 0.2,
  torsoDepth: 0.12,
  shoulderX: 0.18,
  shoulderY: 0.45,
  upperArmLen: 0.28,
  forearmLen: 0.24,
  armRadius: 0.05,
  hipOffsetX: 0.09,
  thighLen: 0.38,
  shinLen: 0.36,
  legRadius: 0.07,
  footHeight: 0.06,
  handSize: 1,
  fingerLength: 1,
  palmWidth: 1,
  fingerThickness: 1,
  voxel: false,
  footSize: 1,
};

test('per-garment silhouettes produce different torso clearances', () => {
  const tshirt = resolveTopSilhouette(makeConfig((c) => { c.top.style = 'tshirt'; }), METRICS);
  const hoodie = resolveTopSilhouette(makeConfig((c) => { c.top.style = 'hoodie'; }), METRICS);
  const coat = resolveTopSilhouette(makeConfig((c) => { c.top.style = 'coat'; }), METRICS);

  assert.ok(hoodie.chest > tshirt.chest);
  assert.ok(hoodie.depth > tshirt.depth);
  assert.ok(coat.bottomExtend > hoodie.bottomExtend);
});

test('sleeve end resolves lower for long sleeves and is absent for tank tops', () => {
  const short = resolveSleeveEndY(makeConfig((c) => { c.top.style = 'tshirt'; c.top.sleeveLength = 0.3; }), METRICS);
  const long = resolveSleeveEndY(makeConfig((c) => { c.top.style = 'shirt'; c.top.sleeveLength = 0.95; }), METRICS);
  const tank = resolveSleeveEndY(makeConfig((c) => { c.top.style = 'tank'; c.top.sleeveLength = 1; }), METRICS);

  assert.ok(short !== null && long !== null);
  assert.ok(long! < short!, 'long sleeve must extend further down the arm');
  assert.equal(tank, null);
});

test('openFrontTorso removes the front-center shell of a jacket', () => {
  const makeTorso = () =>
    createTorsoGeometry({
      style: 'makehuman',
      polyDensity: 1,
      height: METRICS.torsoHeight,
      chestW: METRICS.chestW,
      waistW: METRICS.waistW,
      hipW: METRICS.hipW,
      depth: METRICS.torsoDepth,
      neckRadius: METRICS.neckRadius,
      musculature: 0.4,
      torsoShape: 'balanced',
      gender: 'neutral',
      isClothing: true,
    });

  const closed = makeTorso();
  const opened = openFrontTorso(closed, {
    height: METRICS.torsoHeight,
    chestW: METRICS.chestW,
    openingScale: 0.14,
  });

  try {
    const closedIndex = closed.index;
    assert.ok(opened.index, 'opened shell must keep an index');
    assert.ok(closedIndex, 'closed shell must have an index');
    assert.ok(
      opened.index.count < closedIndex.count,
      'front opening must remove triangles'
    );
    assert.equal(opened.index.count % 3, 0);
    for (let i = 0; i < opened.index.count; i++) {
      assert.ok(opened.index.getX(i) < opened.attributes.position.count);
    }
  } finally {
    closed.dispose();
    if (opened !== closed) opened.dispose();
  }
});
