import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import { CharacterConfig } from '../../types/character';
import { computeBodyLandmarks, computeBodyMetrics } from './bodyMetrics';
import { createHumanoidRig, resetRigToRestPose } from '../rigSystem';

function makeConfig(overrides: Partial<CharacterConfig['body']> = {}, artStyle: CharacterConfig['artStyle'] = 'highpoly'): CharacterConfig {
  return {
    ...DEFAULT_CHARACTER_CONFIG,
    artStyle,
    body: {
      ...DEFAULT_CHARACTER_CONFIG.body,
      ...overrides,
    },
  };
}

test('computeBodyMetrics preserves positive, finite, correlated anatomical bounds across extremes', () => {
  const cases: Array<{ label: string; cfg: CharacterConfig }> = [
    { label: 'default', cfg: makeConfig() },
    {
      label: 'child_slim_feminine',
      cfg: makeConfig({
        age: 'child',
        gender: 'feminine',
        height: 0.72,
        weight: 0.7,
        musculature: 0.0,
        build: 0.0,
        shoulderWidth: 0.78,
        hipWidth: 0.8,
        armLength: 0.8,
        legLength: 0.78,
        torsoShape: 'pear',
      }),
    },
    {
      label: 'tall_broad_muscular_masculine',
      cfg: makeConfig({
        age: 'adult',
        gender: 'masculine',
        height: 1.28,
        weight: 1.35,
        musculature: 1.0,
        build: 1.0,
        shoulderWidth: 1.28,
        hipWidth: 1.28,
        armLength: 1.24,
        legLength: 1.24,
        torsoShape: 'broad',
      }),
    },
    {
      label: 'contradictory_slim_wide_hips_high_musc',
      cfg: makeConfig({
        age: 'teen',
        gender: 'feminine',
        height: 0.95,
        weight: 0.72,
        musculature: 1.0,
        build: 0.1,
        shoulderWidth: 0.8,
        hipWidth: 1.28,
        torsoShape: 'athletic',
      }),
    },
    {
      label: 'elder_compact_voxel',
      cfg: makeConfig(
        {
          age: 'elder',
          gender: 'neutral',
          height: 0.92,
          weight: 1.15,
          torsoShape: 'compact',
        },
        'voxel'
      ),
    },
  ];

  for (const { label, cfg } of cases) {
    const m = computeBodyMetrics(cfg);
    assert.equal(m.voxel, cfg.artStyle === 'voxel');
    for (const [k, v] of Object.entries(m)) {
      if (typeof v === 'boolean') continue;
      assert.ok(Number.isFinite(v) && v > 0, `${label}: ${k} must be positive & finite (got ${v})`);
    }

    // Correlated proportion invariants
    assert.ok(m.waistW <= m.chestW * 0.941, `${label}: waistW (${m.waistW}) exceeds correlated max of chestW (${m.chestW})`);
    assert.ok(m.waistW >= m.chestW * 0.619, `${label}: waistW (${m.waistW}) collapsed below correlated min of chestW (${m.chestW})`);
    assert.ok(m.hipW >= m.waistW * 1.039, `${label}: hipW (${m.hipW}) narrower than waistW (${m.waistW})`);
    assert.ok(m.neckRadius <= m.chestW * 0.441 && m.neckRadius >= m.chestW * 0.219, `${label}: neckRadius out of correlated bounds`);

    // Non-overlapping thighs in HQ mode
    if (cfg.artStyle !== 'voxel') {
      assert.ok(
        m.hipOffsetX >= m.legRadius * 1.129,
        `${label}: hipOffsetX (${m.hipOffsetX}) too close to legRadius (${m.legRadius}) causing thigh interpenetration`
      );
    }

    // Total height ordering
    assert.ok(m.totalHeight > m.hipY + m.torsoHeight + m.neckHeight, `${label}: totalHeight inconsistent`);
  }
});

test('computeBodyLandmarks aligns exactly with HumanoidRig rest-pose world joint positions', () => {
  const cfg = makeConfig({
    gender: 'masculine',
    height: 1.12,
    weight: 1.08,
    musculature: 0.65,
    shoulderWidth: 1.15,
    hipWidth: 0.96,
  });
  const m = computeBodyMetrics(cfg);
  const lm = computeBodyLandmarks(m);

  const rig = createHumanoidRig();
  resetRigToRestPose(rig, m);

  const checkBone = (bone: typeof rig.hips, expected: typeof lm.pelvisCenter, name: string) => {
    const actual = bone.getWorldPosition(expected.clone());
    assert.ok(
      actual.distanceTo(expected) < 1e-5,
      `${name} mismatch: bone=${actual.toArray().join(',')} landmark=${expected.toArray().join(',')}`
    );
  };

  checkBone(rig.hips, lm.pelvisCenter, 'hips');
  checkBone(rig.neck, lm.neckBase, 'neck');
  checkBone(rig.head, lm.headBase, 'head');
  checkBone(rig.upperArmL, lm.shoulderL, 'upperArmL');
  checkBone(rig.upperArmR, lm.shoulderR, 'upperArmR');
  checkBone(rig.forearmL, lm.elbowL, 'forearmL');
  checkBone(rig.forearmR, lm.elbowR, 'forearmR');
  checkBone(rig.handL, lm.wristL, 'handL');
  checkBone(rig.handR, lm.wristR, 'handR');
  checkBone(rig.thighL, lm.hipL, 'thighL');
  checkBone(rig.thighR, lm.hipR, 'thighR');
  checkBone(rig.shinL, lm.kneeL, 'shinL');
  checkBone(rig.shinR, lm.kneeR, 'shinR');
  checkBone(rig.footL, lm.ankleL, 'footL');
  checkBone(rig.footR, lm.ankleR, 'footR');
});
