import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BONE_WEIGHT_GROUPS,
  computeAdjustedSkinWeights,
  resolveBoneGroupIndices,
  weightToHeatmapRgb,
} from './boneWeightTools';

const SAMPLE_BONES = [
  'Hips',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'Shoulder_L',
  'UpperArm_L',
  'UpperArmRoll_L',
  'Forearm_L',
  'ElbowRoll_L',
  'WristRoll_L',
  'Hand_L',
  'Thumb_L_1',
  'Index_L_1',
  'Shoulder_R',
  'UpperArm_R',
  'UpperArmRoll_R',
  'Forearm_R',
  'Hand_R',
  'Index_R_1',
  'Thigh_L',
  'Shin_L',
  'KneeRoll_L',
  'Foot_L',
  'Thigh_R',
  'Shin_R',
  'Foot_R',
] as const;

describe('boneWeightTools', () => {
  it('resolves axial, bilateral, twist, and finger bone groups accurately', () => {
    assert.equal(BONE_WEIGHT_GROUPS.length, 12);

    const spine = resolveBoneGroupIndices(SAMPLE_BONES, 'spine', 'both');
    assert.deepEqual(spine.names, ['Spine']);

    const upperArmsL = resolveBoneGroupIndices(SAMPLE_BONES, 'upperArms', 'L');
    assert.deepEqual(upperArmsL.names, ['UpperArm_L', 'UpperArmRoll_L']);

    const upperArmsR = resolveBoneGroupIndices(SAMPLE_BONES, 'upperArms', 'R');
    assert.deepEqual(upperArmsR.names, ['UpperArm_R', 'UpperArmRoll_R']);

    const forearmsL = resolveBoneGroupIndices(SAMPLE_BONES, 'forearms', 'L');
    assert.deepEqual(forearmsL.names, ['Forearm_L', 'ElbowRoll_L', 'WristRoll_L']);

    const handsL = resolveBoneGroupIndices(SAMPLE_BONES, 'hands', 'L');
    assert.deepEqual(handsL.names, ['Hand_L', 'Thumb_L_1', 'Index_L_1']);

    const shinsAll = resolveBoneGroupIndices(SAMPLE_BONES, 'shins', 'both');
    assert.deepEqual(shinsAll.names, ['Shin_L', 'KneeRoll_L', 'Shin_R']);
  });

  it('maps heatmap weights from deep navy (0) to emerald (0.5) to crimson (1.0)', () => {
    const low = weightToHeatmapRgb(0);
    const mid = weightToHeatmapRgb(0.5);
    const high = weightToHeatmapRgb(1);

    for (const rgb of [low, mid, high]) {
      for (const c of rgb) {
        assert.ok(Number.isFinite(c) && c >= 0 && c <= 1);
      }
    }
    // 0.0 is navy (blue dominant)
    assert.ok(low[2] > low[0] && low[2] > low[1]);
    // 0.5 is green dominant
    assert.ok(mid[1] > mid[0] && mid[1] > mid[2]);
    // 1.0 is crimson red dominant
    assert.ok(high[0] > high[1] && high[0] > high[2]);
  });

  it('adjusts gain and contrast while strictly preserving normalized weight sums = 1.0', () => {
    // 2 vertices: v0 has 50% Spine (idx 1) + 50% Chest (idx 2); v1 is 100% Hips (idx 0)
    const baseIdx = new Uint16Array([1, 2, 0, 0, 0, 0, 0, 0]);
    const baseWgt = new Float32Array([0.5, 0.5, 0, 0, 1.0, 0, 0, 0]);

    const noop = computeAdjustedSkinWeights(baseIdx, baseWgt, SAMPLE_BONES, {});
    assert.equal(noop.modified, false);
    assert.deepEqual(Array.from(noop.skinWeight), Array.from(baseWgt));

    const boosted = computeAdjustedSkinWeights(baseIdx, baseWgt, SAMPLE_BONES, {
      spine: { gain: 2.0, smooth: 0, contrast: 1.0 },
    });
    assert.equal(boosted.modified, true);
    // Spine weight on v0 should increase above 0.5 while v0 sum stays 1.0
    assert.ok(boosted.skinWeight[0] > 0.65, `Expected boosted spine weight > 0.65, got ${boosted.skinWeight[0]}`);
    const v0Sum =
      boosted.skinWeight[0] + boosted.skinWeight[1] + boosted.skinWeight[2] + boosted.skinWeight[3];
    assert.ok(Math.abs(v0Sum - 1.0) < 1e-5, `v0 weight sum must be 1.0, got ${v0Sum}`);
    // v1 (not touched by Spine) stays 100% Hips
    assert.ok(Math.abs(boosted.skinWeight[4] - 1.0) < 1e-5);

    const reduced = computeAdjustedSkinWeights(baseIdx, baseWgt, SAMPLE_BONES, {
      spine: { gain: 0.35, smooth: 0, contrast: 1.0 },
    });
    assert.ok(reduced.skinWeight[0] < 0.35, `Expected reduced spine weight < 0.35, got ${reduced.skinWeight[0]}`);
    const redSum =
      reduced.skinWeight[0] + reduced.skinWeight[1] + reduced.skinWeight[2] + reduced.skinWeight[3];
    assert.ok(Math.abs(redSum - 1.0) < 1e-5);
  });

  it('Laplacian smooth blends sharp transitions across connected mesh vertices', () => {
    // Line of 3 vertices: v0 (100% Spine) -- v1 (100% Spine) -- v2 (100% Chest)
    const baseIdx = new Uint16Array([
      1, 0, 0, 0,
      1, 0, 0, 0,
      2, 0, 0, 0,
    ]);
    const baseWgt = new Float32Array([
      1, 0, 0, 0,
      1, 0, 0, 0,
      1, 0, 0, 0,
    ]);
    // Adjacency: 0 <-> 1 <-> 2
    const adjacency = {
      offsets: new Uint32Array([0, 1, 3, 4]),
      neighbors: new Uint32Array([1, 0, 2, 1]),
    };

    const smoothed = computeAdjustedSkinWeights(
      baseIdx,
      baseWgt,
      SAMPLE_BONES,
      { spine: { gain: 1.0, smooth: 3, contrast: 1.0 } },
      adjacency
    );
    assert.equal(smoothed.modified, true);

    // Helper to sum Spine (idx 1) weight on vertex v
    const spineWeightOf = (v: number) => {
      let s = 0;
      for (let k = 0; k < 4; k++) {
        if (smoothed.skinIndex[v * 4 + k] === 1) s += smoothed.skinWeight[v * 4 + k];
      }
      return s;
    };

    const w0 = spineWeightOf(0);
    const w1 = spineWeightOf(1);
    const w2 = spineWeightOf(2);
    // Smooth diffusion should bleed Spine weight into v2 (> 0) and soften v1 (< 1) monotonically: w0 >= w1 >= w2 > 0
    assert.ok(w2 > 0.05, `Expected v2 to receive diffused Spine weight, got ${w2}`);
    assert.ok(w1 < 0.98 && w1 > w2, `Expected monotonic gradient w0(${w0}) >= w1(${w1}) > w2(${w2})`);
    assert.ok(w0 >= w1);

    // Every vertex must stay normalized to 1.0
    for (let v = 0; v < 3; v++) {
      const sum =
        smoothed.skinWeight[v * 4] +
        smoothed.skinWeight[v * 4 + 1] +
        smoothed.skinWeight[v * 4 + 2] +
        smoothed.skinWeight[v * 4 + 3];
      assert.ok(Math.abs(sum - 1.0) < 1e-5, `Vertex ${v} weight sum must be 1.0, got ${sum}`);
    }
  });
});
