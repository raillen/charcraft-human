import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG } from './catalog';
import { applyArtStyleIdentity } from './prng';
import { getStyleRules, LOWPOLYRES_RULES, MPFB2_RULES } from './styleRules';

test('MPFB2 and LowPolyRes style pools stay valid across gender presentations', () => {
  assert.ok(MPFB2_RULES.headShapePool('feminine').includes('oval'));
  assert.ok(MPFB2_RULES.headShapePool('feminine').length >= 3);
  assert.deepEqual(LOWPOLYRES_RULES.headShapePool('feminine'), ['oval']);
  assert.deepEqual(MPFB2_RULES.eyeStylePool('masculine'), ['expressive', 'minimal', 'determined']);
  assert.deepEqual(MPFB2_RULES.eyebrowStylePool('feminine'), ['arched', 'natural', 'thin']);
  assert.deepEqual(MPFB2_RULES.eyebrowStylePool('masculine'), ['natural', 'thick', 'arched']);
});

test('applyArtStyleIdentity restores MPFB2 and LowPolyRes texture, shader, and eye defaults', () => {
  const dirty = structuredClone(DEFAULT_CHARACTER_CONFIG);
  dirty.materials.textureResolution = 64;
  dirty.materials.textureFilter = 'nearest';
  dirty.materials.polyDensity = 0.7;
  dirty.shader.activeShader = 'retro_ps1';
  dirty.eyes.eyeStyle = 'pixel';
  dirty.eyes.eyebrowStyle = 'pixel';

  const mpfb2 = applyArtStyleIdentity(dirty, 'mpfb2');
  assert.equal(mpfb2.artStyle, 'mpfb2');
  assert.equal(mpfb2.materials.textureResolution, 1024);
  assert.equal(mpfb2.materials.textureFilter, 'linear');
  assert.equal(mpfb2.materials.polyDensity, 1.0);
  assert.equal(mpfb2.shader.activeShader, 'standard');
  assert.equal(mpfb2.shader.aoStrength, 0.5);
  assert.equal(mpfb2.eyes.eyeStyle, 'expressive');
  assert.equal(mpfb2.eyes.eyebrowStyle, 'natural');

  const lowpolyres = applyArtStyleIdentity(dirty, 'lowpolyres');
  assert.equal(lowpolyres.artStyle, 'lowpolyres');
  assert.equal(lowpolyres.materials.textureResolution, 512);
  assert.equal(lowpolyres.materials.textureFilter, 'linear');
  assert.equal(lowpolyres.shader.activeShader, 'standard');
});

test('MPFB2 and LowPolyRes capability flags match style pack contract', () => {
  for (const id of ['mpfb2', 'lowpolyres'] as const) {
    const rules = getStyleRules(id);
    assert.equal(rules.baseMeshPreview, true);
    assert.equal(rules.restoreHiResOnLeaveRetro, true);
    assert.equal(rules.blocky, false);
    assert.equal(rules.showWardrobe, false);
    assert.equal(rules.poseCollision, false);
  }
});
