import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG } from './catalog';
import { applyArtStyleIdentity } from './prng';
import { getStyleRules, HIGH_POLY_RULES, VOXEL_RULES } from './styleRules';

test('head/eye/brow pools preserve legacy per-style randomness', () => {
  assert.deepEqual(VOXEL_RULES.headShapePool('feminine'), ['blocky', 'square']);
  assert.deepEqual(VOXEL_RULES.eyeStylePool('masculine'), ['pixel', 'minimal', 'expressive']);
  assert.deepEqual(VOXEL_RULES.eyebrowStylePool('neutral'), ['pixel']);
  assert.deepEqual(HIGH_POLY_RULES.headShapePool('feminine'), ['oval', 'heart', 'round', 'diamond', 'oblong']);
  assert.deepEqual(HIGH_POLY_RULES.headShapePool('masculine'), ['oval', 'square', 'diamond', 'rectangle', 'triangle', 'oblong']);
  assert.deepEqual(HIGH_POLY_RULES.headShapePool('neutral'), ['oval', 'round', 'square', 'diamond', 'heart', 'oblong', 'rectangle', 'triangle']);
  assert.deepEqual(HIGH_POLY_RULES.eyeStylePool('feminine'), ['expressive', 'anime', 'large_cartoon']);
  assert.deepEqual(HIGH_POLY_RULES.eyeStylePool('masculine'), ['expressive', 'determined', 'minimal', 'half_closed', 'large_cartoon']);
  assert.deepEqual(HIGH_POLY_RULES.eyebrowStylePool('feminine'), ['arched', 'natural', 'thin']);
  assert.deepEqual(HIGH_POLY_RULES.eyebrowStylePool('masculine'), ['natural', 'thick', 'angry', 'arched']);
});

test('style identity defaults match legacy applyArtStyleIdentity behavior', () => {
  const toVoxel = applyArtStyleIdentity(structuredClone(DEFAULT_CHARACTER_CONFIG), 'voxel');
  assert.equal(toVoxel.materials.textureResolution, 64);
  assert.equal(toVoxel.materials.textureFilter, 'nearest');
  assert.equal(toVoxel.materials.polyDensity, 0.85);
  assert.equal(toVoxel.shader.activeShader, 'standard');
  assert.equal(toVoxel.shader.outlineEnabled, false);
  assert.equal(toVoxel.eyes.eyeStyle, 'pixel');
  assert.equal(toVoxel.eyes.eyebrowStyle, 'pixel');

  const back = applyArtStyleIdentity(toVoxel, 'highpoly');
  assert.equal(back.materials.textureResolution, 512);
  assert.equal(back.materials.textureFilter, 'linear');
  assert.equal(back.materials.polyDensity, 1.25);
  assert.equal(back.shader.activeShader, 'hand_painted');
  assert.equal(back.shader.aoStrength, 0.48);
  assert.equal(back.eyes.eyeStyle, 'expressive');
  assert.equal(back.eyes.eyebrowStyle, 'natural');
});

test('capability flags split base-mesh preview and retro restore per style', () => {
  assert.equal(getStyleRules('highpoly').baseMeshPreview, true);
  assert.equal(getStyleRules('voxel').baseMeshPreview, false);
  assert.equal(getStyleRules('highpoly').restoreHiResOnLeaveRetro, true);
  assert.equal(getStyleRules('voxel').restoreHiResOnLeaveRetro, false);
  assert.equal(getStyleRules('highpoly').blocky, false);
  assert.equal(getStyleRules('voxel').blocky, true);
  assert.equal(getStyleRules('makehuman').showWardrobe, false);
  assert.equal(getStyleRules('makehuman').poseCollision, false);
  assert.equal(getStyleRules('highpoly').showWardrobe, true);
});
