import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG } from './catalog';
import { applyArtStyleIdentity } from './prng';
import { getStyleRules, MAKEHUMAN_RULES } from './styleRules';

test('MakeHuman style pools stay valid across gender presentations', () => {
  assert.deepEqual(MAKEHUMAN_RULES.headShapePool('feminine'), ['oval']);
  assert.deepEqual(MAKEHUMAN_RULES.eyeStylePool('masculine'), ['expressive', 'minimal', 'determined']);
  assert.deepEqual(MAKEHUMAN_RULES.eyebrowStylePool('feminine'), ['arched', 'natural', 'thin']);
  assert.deepEqual(MAKEHUMAN_RULES.eyebrowStylePool('masculine'), ['natural', 'thick', 'arched']);
});

test('applyArtStyleIdentity restores MakeHuman texture, shader, and eye defaults', () => {
  const dirty = structuredClone(DEFAULT_CHARACTER_CONFIG);
  dirty.materials.textureResolution = 64;
  dirty.materials.textureFilter = 'nearest';
  dirty.materials.polyDensity = 0.7;
  dirty.shader.activeShader = 'retro_ps1';
  dirty.eyes.eyeStyle = 'pixel';
  dirty.eyes.eyebrowStyle = 'pixel';

  const mh = applyArtStyleIdentity(dirty, 'makehuman');
  assert.equal(mh.artStyle, 'makehuman');
  assert.equal(mh.materials.textureResolution, 512);
  assert.equal(mh.materials.textureFilter, 'linear');
  assert.equal(mh.materials.polyDensity, 1.0);
  assert.equal(mh.shader.activeShader, 'standard');
  assert.equal(mh.shader.aoStrength, 0.5);
  assert.equal(mh.eyes.eyeStyle, 'expressive');
  assert.equal(mh.eyes.eyebrowStyle, 'natural');
});

test('MakeHuman capability flags match realistic style pack contract', () => {
  const rules = getStyleRules('makehuman');
  assert.equal(rules.baseMeshPreview, true);
  assert.equal(rules.restoreHiResOnLeaveRetro, true);
  assert.equal(rules.blocky, false);
  assert.equal(rules.showWardrobe, false);
  assert.equal(rules.poseCollision, false);
});
