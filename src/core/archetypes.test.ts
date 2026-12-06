import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOTTOM_OPTIONS,
  COLOR_PALETTES,
  DEFAULT_CHARACTER_CONFIG,
  HAIR_OPTIONS,
  HEADWEAR_OPTIONS,
  SHOE_OPTIONS,
  TOP_OPTIONS,
} from './catalog';
import {
  ARCHETYPE_LABELS,
  ARCHETYPE_POOL,
  ARCHETYPE_PROFILES,
  OUTFIT_THEMES,
  THEME_POOL,
} from './archetypes';
import { enforceCompatibility, randomizeCharacter, resolveCharacterDna, SeededRandom } from './prng';

test('archetype profiles stay within sane additive bounds', () => {
  for (const profile of Object.values(ARCHETYPE_PROFILES)) {
    for (const key of ['height', 'weight', 'musculature', 'build', 'shoulder', 'hip', 'limb', 'head'] as const) {
      assert.ok(Math.abs(profile[key]) <= 0.2, `${key} offset out of bounds: ${profile[key]}`);
    }
    assert.ok(profile.torsos.length > 0);
    assert.ok(profile.postures.length > 0);
  }
});

test('every outfit theme references existing palettes', () => {
  const paletteIds = new Set(COLOR_PALETTES.map((palette) => palette.id));
  for (const theme of OUTFIT_THEMES) {
    assert.ok(theme.paletteIds.length > 0);
    for (const paletteId of theme.paletteIds) {
      assert.ok(paletteIds.has(paletteId), `unknown palette: ${paletteId}`);
    }
  }
});

test('silhouette archetypes produce distinguishable body averages', () => {
  const samples = new Map<string, Array<{ weight: number; shoulder: number; build: number }>>();

  for (let index = 0; index < 80; index++) {
    const seed = `PF-ARCH-${index}`;
    const archetype = new SeededRandom(`${seed}:archetype`).pick(ARCHETYPE_POOL);
    const body = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, seed).body;
    const list = samples.get(archetype) ?? [];
    list.push({ weight: body.weight, shoulder: body.shoulderWidth, build: body.build });
    samples.set(archetype, list);
  }

  const average = (archetype: string, key: 'weight' | 'shoulder' | 'build'): number => {
    const list = samples.get(archetype) ?? [];
    assert.ok(list.length > 0, `no samples for archetype ${archetype}`);
    return list.reduce((total, item) => total + item[key], 0) / list.length;
  };

  assert.ok(average('stocky', 'weight') > average('slender', 'weight'));
  assert.ok(average('stocky', 'build') > average('slender', 'build'));
  assert.ok(average('heroic', 'shoulder') > average('slender', 'shoulder'));

  // Every seed still resolves to a known theme.
  for (let index = 0; index < 20; index++) {
    const theme = new SeededRandom(`PF-THEME-${index}:theme`).pick(THEME_POOL);
    assert.ok(OUTFIT_THEMES.some((entry) => entry.id === theme.id));
  }
});

test('randomization batch stays inside catalog options and compatibility rules', () => {
  const hairIds = new Set(HAIR_OPTIONS.map((option) => option.id));
  const topIds = new Set(TOP_OPTIONS.map((option) => option.id));
  const bottomIds = new Set(BOTTOM_OPTIONS.map((option) => option.id));
  const shoeIds = new Set(SHOE_OPTIONS.map((option) => option.id));
  const headwearIds = new Set(HEADWEAR_OPTIONS.map((option) => option.id));

  for (let index = 0; index < 150; index++) {
    const config = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, `PF-BATCH-${index}`);
    const { body, hair, top, bottom, footwear, accessories } = config;

    assert.ok(hairIds.has(hair.style), `invalid hair: ${hair.style}`);
    assert.ok(topIds.has(top.style), `invalid top: ${top.style}`);
    assert.ok(bottomIds.has(bottom.style), `invalid bottom: ${bottom.style}`);
    assert.ok(shoeIds.has(footwear.style), `invalid footwear: ${footwear.style}`);
    assert.ok(headwearIds.has(accessories.headwear), `invalid headwear: ${accessories.headwear}`);

    assert.ok(body.height >= 0.72 && body.height <= 1.25, `height: ${body.height}`);
    assert.ok(body.weight >= 0.7 && body.weight <= 1.35, `weight: ${body.weight}`);
    assert.ok(body.musculature >= 0 && body.musculature <= 1, `musculature: ${body.musculature}`);
    assert.ok(body.build >= 0 && body.build <= 1, `build: ${body.build}`);
    assert.ok(body.armLength >= 0.8 && body.armLength <= 1.2, `armLength: ${body.armLength}`);
    assert.ok(body.legLength >= 0.8 && body.legLength <= 1.25, `legLength: ${body.legLength}`);
    assert.ok(body.shoulderWidth >= 0.75 && body.shoulderWidth <= 1.35, `shoulder: ${body.shoulderWidth}`);
    assert.ok(body.hipWidth >= 0.75 && body.hipWidth <= 1.35, `hip: ${body.hipWidth}`);

    if (body.gender === 'feminine') {
      assert.equal(config.face.facialHair, 'none');
    }
    assert.ok(
      !(top.style === 'overall_top' && bottom.style === 'dress_skirt'),
      'overalls must not be paired with a dress skirt'
    );
  }
});

test('resolveCharacterDna is deterministic and exposes labeled DNA', () => {
  const first = resolveCharacterDna('PF-DNA-42');
  const second = resolveCharacterDna('PF-DNA-42');
  assert.deepEqual(first, second);
  assert.ok(ARCHETYPE_PROFILES[first.archetype]);
  assert.equal(first.archetypeLabel, ARCHETYPE_LABELS[first.archetype]);
  assert.ok(OUTFIT_THEMES.some((theme) => theme.id === first.theme.id));
});

test('every top/bottom style combination is normalized by enforceCompatibility', () => {
  for (const top of TOP_OPTIONS) {
    for (const bottom of BOTTOM_OPTIONS) {
      const config = structuredClone(DEFAULT_CHARACTER_CONFIG);
      config.top.style = top.id;
      config.bottom.style = bottom.id;
      config.body.gender = 'feminine';

      const normalized = enforceCompatibility(config);
      assert.ok(
        !(normalized.top.style === 'overall_top' && normalized.bottom.style === 'dress_skirt'),
        `invalid overalls/dress combo: ${top.id}/${bottom.id}`
      );
      assert.equal(normalized.face.facialHair, 'none');
      assert.ok(normalized.body.height >= 0.72 && normalized.body.height <= 1.25);
    }
  }
});
