import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultExportOptions,
  createQuickExportOptions,
  resolveExportFileName,
} from './exportDefaults';

test('default export options enable rig and animations for GLB', () => {
  const options = createDefaultExportOptions('hero');
  assert.equal(options.format, 'glb');
  assert.equal(options.includeRig, true);
  assert.equal(options.includeAnimations, true);
  assert.equal(options.fileName, 'hero');
});

test('quick exports only carry the rig for GLB', () => {
  for (const format of ['obj', 'json', 'png', 'atlas'] as const) {
    const options = createQuickExportOptions(format, 'hero');
    assert.equal(options.format, format);
    assert.equal(options.includeRig, false);
    assert.equal(options.includeAnimations, false);
  }
  const glb = createQuickExportOptions('glb', 'hero');
  assert.equal(glb.includeRig, true);
});

test('export file name falls back from name to seed to constant', () => {
  assert.equal(resolveExportFileName('custom', 'PF-1'), 'custom');
  assert.equal(resolveExportFileName(undefined, 'PF-1'), 'PF-1');
  assert.equal(resolveExportFileName(undefined, ''), 'polyforge-character');
});
