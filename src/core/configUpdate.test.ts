import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG } from './catalog';
import { applyColorPalette, patchCharacterSection, resolveShaderSelection } from './configUpdate';

test('patchCharacterSection applies a shallow patch without mutating the input', () => {
  const original = structuredClone(DEFAULT_CHARACTER_CONFIG);
  const patched = patchCharacterSection(original, 'body', { height: 1.2 });

  assert.equal(patched.body.height, 1.2);
  assert.notEqual(patched, original);
  assert.equal(original.body.height, DEFAULT_CHARACTER_CONFIG.body.height);
  assert.equal(patched.head, original.head);
});

test('applyColorPalette only touches color-bearing fields', () => {
  const original = structuredClone(DEFAULT_CHARACTER_CONFIG);
  const palette = {
    id: 'test',
    name: 'Test',
    colors: {
      skin: '#111111',
      hair: '#222222',
      hairSecondary: '#333333',
      topPrimary: '#444444',
      topSecondary: '#555555',
      topAccent: '#666666',
      bottomPrimary: '#777777',
      shoePrimary: '#888888',
      accessory: '#999999',
    },
  };

  const result = applyColorPalette(original, palette);
  assert.equal(result.body.skinColor, '#111111');
  assert.equal(result.hair.primaryColor, '#222222');
  assert.equal(result.top.accentColor, '#666666');
  assert.equal(result.head, original.head);
  assert.equal(result.body.gender, original.body.gender);
});

test('resolveShaderSelection keeps PS1 values when leaving retro shaders', () => {
  const base = structuredClone(DEFAULT_CHARACTER_CONFIG);
  base.artStyle = 'mpfb2';
  base.shader = {
    ...base.shader,
    activeShader: 'retro_ps1',
    ps1VertexSnap: 0.8,
    ps1AffineWarp: 0.7,
  };

  const result = resolveShaderSelection(base, 'standard');
  assert.equal(result.shader.activeShader, 'standard');
  assert.equal(result.shader.ps1VertexSnap, 0.8);
  assert.equal(result.shader.ps1AffineWarp, 0.7);
  assert.equal(result.materials.textureResolution, 1024);
  assert.equal(result.materials.textureFilter, 'linear');

  const lowpolyBase = structuredClone(DEFAULT_CHARACTER_CONFIG);
  lowpolyBase.artStyle = 'lowpolyres';
  lowpolyBase.shader = { ...base.shader };
  const lowpolyResult = resolveShaderSelection(lowpolyBase, 'standard');
  assert.equal(lowpolyResult.materials.textureResolution, 512);
});

test('resolveShaderSelection applies retro texture defaults', () => {
  const base = structuredClone(DEFAULT_CHARACTER_CONFIG);
  const ps1 = resolveShaderSelection(base, 'retro_ps1');
  assert.equal(ps1.materials.textureResolution, 128);
  assert.equal(ps1.materials.textureFilter, 'nearest');
  assert.equal(ps1.shader.posterize, 12);
  assert.equal(ps1.shader.dithering >= 0.5, true);

  const n64 = resolveShaderSelection(base, 'retro_n64');
  assert.equal(n64.materials.textureFilter, 'linear');
  assert.equal(n64.shader.outlineEnabled, false);
});
