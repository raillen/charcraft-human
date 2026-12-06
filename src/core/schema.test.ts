import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG, DEFAULT_VIEWPORT_SETTINGS } from './catalog';
import {
  mergeCharacterConfig,
  parseCharacterConfig,
  parseCharacterJson,
  parseCharacterPreset,
  parseLocksMap,
  parseShortcutMap,
  parseViewportSettings,
} from './schema';

test('mergeCharacterConfig fills missing sections with defaults', () => {
  const merged = mergeCharacterConfig({ seed: 'IMPORT-1', body: { height: 1.1 } });
  assert.equal(merged.seed, 'IMPORT-1');
  assert.equal(merged.body.height, 1.1);
  assert.deepEqual(merged.head, DEFAULT_CHARACTER_CONFIG.head);
  assert.deepEqual(merged.rig.customJoints, DEFAULT_CHARACTER_CONFIG.rig.customJoints);
});

test('new characters default to a playing idle animation', () => {
  const merged = mergeCharacterConfig({ seed: 'IDLE-DEFAULT' });
  assert.equal(merged.rig.animation, 'idle');
  assert.equal(merged.rig.isPlaying, true);
});

test('legacy highpoly and voxel payloads migrate cleanly to makehuman', () => {
  assert.equal(mergeCharacterConfig({ artStyle: 'voxel' }).artStyle, 'makehuman');
  assert.equal(mergeCharacterConfig({ artStyle: 'highpoly' }).artStyle, 'makehuman');
});

test('legacy hair textures receive matching wave/curl defaults', () => {
  const merged = mergeCharacterConfig({ hair: { texture: 'curly' } });
  assert.equal(merged.hair.waveAmount, 0.18);
  assert.equal(merged.hair.curlAmount, 0.76);
});

test('mergeCharacterConfig survives corrupt values and clamps NaN', () => {
  const merged = mergeCharacterConfig({
    body: { height: Number.NaN, weight: 'huge' },
    top: 'not-an-object',
    rig: { customJoints: null },
  });
  assert.equal(merged.body.height, DEFAULT_CHARACTER_CONFIG.body.height);
  assert.equal(merged.body.weight, DEFAULT_CHARACTER_CONFIG.body.weight);
  assert.deepEqual(merged.top, DEFAULT_CHARACTER_CONFIG.top);
  assert.deepEqual(merged.rig.customJoints, DEFAULT_CHARACTER_CONFIG.rig.customJoints);
});

test('legacy retro art style migrates safely to makehuman', () => {
  const merged = mergeCharacterConfig({ artStyle: 'retro' });
  assert.equal(merged.artStyle, 'makehuman');
});

test('parseCharacterConfig rejects payloads without any character section', () => {
  assert.equal(parseCharacterConfig(null), null);
  assert.equal(parseCharacterConfig({ hello: 'world' }), null);
  assert.equal(parseCharacterConfig([1, 2, 3]), null);
});

test('parseCharacterConfig accepts a bare config and a config envelope', () => {
  const bare = parseCharacterConfig({ body: { height: 0.9 }, head: {} });
  assert.ok(bare);
  assert.equal(bare.body.height, 0.9);

  const envelope = parseCharacterJson(JSON.stringify({ config: { body: {}, head: {} } }));
  assert.ok(envelope);
  assert.equal(envelope.body.height, DEFAULT_CHARACTER_CONFIG.body.height);
});

test('parseCharacterPreset rejects presets without a valid config', () => {
  assert.equal(parseCharacterPreset({ id: 'p1', name: 'Corrupt' }), null);
  assert.equal(
    parseCharacterPreset({ id: 'p2', name: 'Empty', config: { seed: 'x' } }),
    null
  );
});

test('parseCharacterPreset normalizes a valid preset', () => {
  const preset = parseCharacterPreset({
    id: 'p3',
    name: '  Explorador  ',
    config: { body: {}, head: {} },
    isCustom: true,
  });
  assert.ok(preset);
  assert.equal(preset.id, 'p3');
  assert.equal(preset.name, 'Explorador');
  assert.equal(preset.isCustom, true);
});

test('storage parsers reject invalid fields instead of trusting them', () => {
  assert.deepEqual(parseLocksMap({ body: true, bad: 'yes' }), { body: true });
  assert.equal(parseShortcutMap({ frame: 'x', randomize: 'too-long' }).randomize, 'r');
  const viewport = parseViewportSettings({
    projection: 'bogus',
    gridSize: Number.NaN,
    autoRotate: 'yes',
    lightingPreset: 'neon',
  });
  assert.equal(viewport.projection, 'perspective');
  assert.equal(viewport.gridSize, DEFAULT_VIEWPORT_SETTINGS.gridSize);
  assert.equal(viewport.autoRotate, false);
  assert.equal(viewport.lightingPreset, 'studio');
});
