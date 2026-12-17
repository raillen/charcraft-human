import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CHARACTER_CONFIG } from '../../../core/catalog';
import { expandGarmentCompactWithMidpoints } from '../../mhpacks/garmentClearance';
import {
  computeTwoSidedMorphWeights,
  patchNumericSliderPath,
  readNumericSliderPath,
  resolveLazyMorphSide,
  resolveSliderSampleBounds,
} from './gpuMorphTargets';

test('patchNumericSliderPath and readNumericSliderPath handle body, head, eyes, mpfb2, and mhpacks', () => {
  const base = structuredClone(DEFAULT_CHARACTER_CONFIG);

  const patchedBody = patchNumericSliderPath(base, 'body.shoulderWidth', 1.28);
  assert.ok(patchedBody);
  assert.equal(readNumericSliderPath(patchedBody, 'body.shoulderWidth'), 1.28);
  assert.equal(readNumericSliderPath(base, 'body.shoulderWidth'), base.body.shoulderWidth);

  const patchedHead = patchNumericSliderPath(base, 'head.jawWidth', 0.85);
  assert.ok(patchedHead);
  assert.equal(readNumericSliderPath(patchedHead, 'head.jawWidth'), 0.85);

  const patchedMpfb2 = patchNumericSliderPath(base, 'mpfb2.proportions', 0.9);
  assert.ok(patchedMpfb2);
  assert.equal(readNumericSliderPath(patchedMpfb2, 'mpfb2.proportions'), 0.9);

  const patchedMh = patchNumericSliderPath(base, 'mhpacks.morphTargets.arm/bicep', 0.65);
  assert.ok(patchedMh);
  assert.equal(readNumericSliderPath(patchedMh, 'mhpacks.morphTargets.arm/bicep'), 0.65);

  assert.equal(patchNumericSliderPath(base, 'body.gender', 1), null);
  assert.equal(patchNumericSliderPath(base, 'invalid.path', 1), null);
});

test('resolveSliderSampleBounds stays within slider limits and produces valid spans', () => {
  const mid = resolveSliderSampleBounds('body.weight', 1.0);
  assert.ok(mid.loVal >= 0.7 && mid.loVal < 1.0);
  assert.ok(mid.hiVal <= 1.35 && mid.hiVal > 1.0);
  assert.ok(mid.spanNeg > 0.1 && mid.spanPos > 0.1);

  const atMin = resolveSliderSampleBounds('body.weight', 0.7);
  assert.equal(atMin.loVal, 0.7);
  assert.equal(atMin.spanNeg, 0);
  assert.ok(atMin.spanPos > 0.1);

  const atMax = resolveSliderSampleBounds('body.weight', 1.35);
  assert.equal(atMax.hiVal, 1.35);
  assert.equal(atMax.spanPos, 0);
  assert.ok(atMax.spanNeg > 0.1);
});

test('computeTwoSidedMorphWeights maps positive, negative, zero, and boundary values accurately', () => {
  assert.deepEqual(computeTwoSidedMorphWeights(0.5, 0.5, 0.45, 0.45), [0, 0]);

  const [posW, negW] = computeTwoSidedMorphWeights(0.5, 0.95, 0.45, 0.45);
  assert.ok(Math.abs(posW - 1) < 1e-6);
  assert.equal(negW, 0);

  const [posW2, negW2] = computeTwoSidedMorphWeights(0.5, 0.275, 0.45, 0.45);
  assert.equal(posW2, 0);
  assert.ok(Math.abs(negW2 - 0.5) < 1e-6);

  // Boundary fallback when anchored at min (spanNeg === 0)
  const [bPos, bNeg] = computeTwoSidedMorphWeights(0, 0.45, 0.45, 0);
  assert.ok(Math.abs(bPos - 1) < 1e-6);
  assert.equal(bNeg, 0);

  // Clamped extrapolation
  const [clampedPos] = computeTwoSidedMorphWeights(0.5, 5.0, 0.2, 0.2);
  assert.equal(clampedPos, 2.5);
});

test('expandGarmentCompactWithMidpoints linearly averages parent vertices for refined garments', () => {
  // 3 base vertices forming a triangle + 3 edge midpoints
  const baseCompact = new Float32Array([
    0, 0, 0,
    2, 0, 0,
    0, 4, 2,
  ]);
  const midpointParents = new Int32Array([
    0, 1,
    1, 2,
    2, 0,
  ]);

  const expanded = expandGarmentCompactWithMidpoints(baseCompact, midpointParents);
  assert.equal(expanded.length, (3 + 3) * 3);
  // Original vertices preserved
  assert.deepEqual(Array.from(expanded.slice(0, 9)), [0, 0, 0, 2, 0, 0, 0, 4, 2]);
  // Midpoint (0,1) = (1,0,0), (1,2) = (1,2,1), (2,0) = (0,2,1)
  assert.deepEqual(Array.from(expanded.slice(9, 18)), [1, 0, 0, 1, 2, 1, 0, 2, 1]);
});

test('resolveLazyMorphSide picks dragged side eagerly and falls back at slider boundaries', () => {
  assert.equal(resolveLazyMorphSide(0.05, 0.3, 0.3), 'pos');
  assert.equal(resolveLazyMorphSide(-0.05, 0.3, 0.3), 'neg');
  assert.equal(resolveLazyMorphSide(undefined, 0.3, 0.3), 'both');
  assert.equal(resolveLazyMorphSide(0, 0.3, 0.3), 'both');
  // At upper boundary (spanPos === 0), positive hint falls back to neg
  assert.equal(resolveLazyMorphSide(0.02, 0, 0.3), 'neg');
  // At lower boundary (spanNeg === 0), negative hint falls back to pos
  assert.equal(resolveLazyMorphSide(-0.02, 0.3, 0), 'pos');
});
