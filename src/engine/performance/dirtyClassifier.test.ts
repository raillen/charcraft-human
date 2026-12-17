import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import {
  commitDragHistory,
  createHistory,
  redoHistory,
  replacePresentHistory,
  undoHistory,
} from '../../core/history';
import {
  buildBodyGeometrySignature,
  buildHm08FaceMorphSignature,
  buildSkinAppearanceSignature,
  classifyConfigChange,
  detectSingleNumericMorphSliderDiff,
} from './dirtyClassifier';

function cloneDefault() {
  return structuredClone(DEFAULT_CHARACTER_CONFIG);
}

test('posture and rig pose tweaks classify as poseOnly with unchanged body geometry signature', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.body.posture = 'heroic';
  next.rig.pose = 'heroic';
  next.rig.showSkeleton = true;

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.poseOnly, true);
  assert.equal(cls.bodyGeometryChanged, false);
  assert.equal(cls.bodyGarmentsNeedRefit, false);
  assert.equal(buildBodyGeometrySignature(prev), buildBodyGeometrySignature(next));
});

test('shader uniform tweaks classify as shaderUniformOnly without rebuilding geometry', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.shader.lightIntensity = 1.45;
  next.shader.saturation = 1.25;
  next.shader.dithering = 0.35;

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.shaderUniformOnly, true);
  assert.equal(cls.poseOnly, false);
  assert.equal(cls.bodyGeometryChanged, false);
  assert.equal(cls.bodyGarmentsNeedRefit, false);
});

test('skinRoughness tweak classifies as skinRoughnessOnly with unchanged body geometry signature', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.materials.skinRoughness = 0.82;

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.skinRoughnessOnly, true);
  assert.equal(cls.bodyGeometryChanged, false);
  assert.equal(cls.bodyGarmentsNeedRefit, false);
  assert.equal(buildBodyGeometrySignature(prev), buildBodyGeometrySignature(next));
});

test('skinColor, basewear, and face makeup classify as skinAppearanceOnly without garment refit', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.body.skinColor = '#8d5524';
  next.body.basewearColor = '#223344';
  next.face.freckles = 0.6;

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.skinAppearanceOnly, true);
  assert.equal(cls.bodyGeometryChanged, false);
  assert.equal(cls.bodyGarmentsNeedRefit, false);
  assert.equal(buildBodyGeometrySignature(prev), buildBodyGeometrySignature(next));
  assert.notEqual(buildSkinAppearanceSignature(prev), buildSkinAppearanceSignature(next));
});

test('eyeColor and eyebrowColor classify as eyeColorOnly', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.eyes.eyeColor = '#1b8a5a';
  next.eyes.eyebrowColor = '#2a1a10';

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.eyeColorOnly, true);
  assert.equal(cls.bodyGeometryChanged, false);
  assert.equal(cls.bodyGarmentsNeedRefit, false);
});

test('face morph slider classifies as faceMorphOnly and skips body garment refit', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.head.noseWidth = 1.24;

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.faceMorphOnly, true);
  assert.equal(cls.bodyGeometryChanged, false);
  assert.equal(cls.bodyGarmentsNeedRefit, false);
  assert.deepEqual(cls.singleSliderDiff, {
    path: 'head.noseWidth',
    prevValue: prev.head.noseWidth,
    nextValue: 1.24,
  });
  assert.notEqual(buildHm08FaceMorphSignature(prev), buildHm08FaceMorphSignature(next));
});

test('single body morph slider sets bodyGeometryChanged, bodyGarmentsNeedRefit, and singleSliderDiff', () => {
  const prev = cloneDefault();
  const next = cloneDefault();
  next.body.shoulderWidth = 1.25;

  const cls = classifyConfigChange(prev, next);
  assert.equal(cls.poseOnly, false);
  assert.equal(cls.bodyGeometryChanged, true);
  assert.equal(cls.bodyGarmentsNeedRefit, true);
  assert.deepEqual(cls.singleSliderDiff, {
    path: 'body.shoulderWidth',
    prevValue: prev.body.shoulderWidth,
    nextValue: 1.25,
  });
});

test('single MH pack morphTarget slider is detected, while multiple slider changes return null', () => {
  const prev = cloneDefault();
  prev.mhpacks.enabled = true;
  prev.mhpacks.morphTargets = { 'torso/chest': 0.2 };

  const singleNext = structuredClone(prev);
  singleNext.mhpacks.morphTargets['torso/chest'] = 0.75;
  assert.deepEqual(detectSingleNumericMorphSliderDiff(prev, singleNext), {
    path: 'mhpacks.morphTargets.torso/chest',
    prevValue: 0.2,
    nextValue: 0.75,
  });

  const multiNext = structuredClone(singleNext);
  multiNext.body.waistWidth = 1.15;
  assert.equal(detectSingleNumericMorphSliderDiff(prev, multiNext), null);
});

test('interactive drag history coalesces many live updates into a single Undo/Redo step', () => {
  const initial = { value: 1.0 };
  let stack = createHistory(initial);
  const startSnapshot = structuredClone(stack.present);

  for (let i = 1; i <= 40; i++) {
    stack = replacePresentHistory(stack, { value: 1.0 + i * 0.01 });
  }
  assert.equal(stack.past.length, 0);
  assert.ok(Math.abs(stack.present.value - 1.4) < 1e-6);

  stack = commitDragHistory(stack, startSnapshot);
  assert.equal(stack.past.length, 1);
  assert.equal(stack.past[0].value, 1.0);
  assert.ok(Math.abs(stack.present.value - 1.4) < 1e-6);

  const undone = undoHistory(stack);
  assert.equal(undone.present.value, 1.0);
  assert.equal(undone.past.length, 0);

  const redone = redoHistory(undone);
  assert.ok(Math.abs(redone.present.value - 1.4) < 1e-6);
});
