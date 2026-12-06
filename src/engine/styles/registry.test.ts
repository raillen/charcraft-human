import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ART_STYLES, DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { getStyleRules } from '../../core/styleRules';
import { setRawProvider } from './makehuman/data';
import { getStyleModule, listStyleModules } from './registry';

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

test('every catalog art style has a style module with matching rules', () => {
  const moduleIds = listStyleModules().map((m) => m.id).sort();
  const catalogIds = ART_STYLES.map((s) => s.id).sort();
  assert.deepEqual(moduleIds, catalogIds);
  for (const id of catalogIds) {
    const mod = getStyleModule(id);
    assert.equal(mod.id, id);
    assert.equal(mod.rules, getStyleRules(id));
  }
});

test('style modules expose a canonical humanoid rig and finite metrics', () => {
  for (const mod of listStyleModules()) {
    const rig = mod.createRig();
    const names = rig.allBones.map((b) => b.name);
    for (const expected of ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'UpperArm_L', 'Thigh_R']) {
      assert.ok(names.includes(expected), `${mod.id} rig missing ${expected}`);
    }
    const metrics = mod.computeMetrics(structuredClone(DEFAULT_CHARACTER_CONFIG));
    assert.ok(Number.isFinite(metrics.hipY) && metrics.hipY > 0);
    assert.ok(Number.isFinite(metrics.headRadius) && metrics.headRadius > 0);
    const landmarks = mod.computeFaceLandmarks(
      structuredClone(DEFAULT_CHARACTER_CONFIG),
      metrics.headRadius
    );
    assert.equal(typeof landmarks, 'object');
    rig.skeletonHelper.dispose();
  }
});
