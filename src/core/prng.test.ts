import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SeededRandom,
  adaptCharacterToGender,
  applyArtStyleIdentity,
  enforceCompatibility,
  hashSeed,
  randomizeCharacter,
} from './prng';
import { ART_STYLES, DEFAULT_CHARACTER_CONFIG, GENDER_ITEM_POOLS, isArtStyleAvailable } from './catalog';

test('art styles expose mpfb2 (random pool) and lowpolyres', () => {
  const ids = ART_STYLES.map((s) => s.id);
  assert.deepEqual(ids, ['mpfb2', 'lowpolyres']);
  assert.equal(isArtStyleAvailable('mpfb2'), true);
  assert.equal(isArtStyleAvailable('lowpolyres'), true);
  assert.equal(ART_STYLES.find((s) => s.id === 'mpfb2')?.inRandomPool, true);
  assert.equal(ART_STYLES.find((s) => s.id === 'lowpolyres')?.inRandomPool, false);
});

test('random art-style generation selects mpfb2 from random pool', () => {
  for (let i = 0; i < 12; i++) {
    const config = randomizeCharacter(
      structuredClone(DEFAULT_CHARACTER_CONFIG),
      `ART-STYLE-QC-${i}`,
      {},
      'artStyle'
    );
    assert.equal(config.artStyle, 'mpfb2');
  }
});

test('hashSeed produces deterministic unsigned integers', () => {
  const a = hashSeed('PF-TEST-1234');
  const b = hashSeed('PF-TEST-1234');
  const c = hashSeed('PF-TEST-5678');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.ok(a >= 0);
});

test('SeededRandom reproduces identical sequences for identical seeds', () => {
  const r1 = new SeededRandom('SEED-ALPHA');
  const r2 = new SeededRandom('SEED-ALPHA');
  for (let i = 0; i < 12; i++) {
    assert.equal(r1.next(), r2.next());
  }
});

test('SeededRandom.pick rejects an empty pool', () => {
  const rng = new SeededRandom('EMPTY-POOL');
  assert.throws(() => rng.pick([]), /non-empty/);
});

test('randomizeCharacter is strictly deterministic for a given seed', () => {
  const c1 = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, 'PF-DETERMINISTIC-01');
  const c2 = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, 'PF-DETERMINISTIC-01');
  assert.deepEqual(c1, c2);
});

test('generating characters resets playback to idle', () => {
  for (let i = 0; i < 12; i++) {
    const current = structuredClone(DEFAULT_CHARACTER_CONFIG);
    current.rig.animation = 'run';
    current.rig.isPlaying = false;
    const generated = randomizeCharacter(current, `IDLE-RESET-QC-${i}`);
    assert.equal(generated.rig.animation, 'idle');
    assert.equal(generated.rig.isPlaying, true);
  }
});

test('randomizeCharacter respects section and property locks', () => {
  const locks = {
    hair: true,
    'body.skinColor': true,
    'top.primaryColor': true,
  };
  const randomized = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, 'PF-LOCKED-99', locks);
  assert.deepEqual(randomized.hair, DEFAULT_CHARACTER_CONFIG.hair);
  assert.equal(randomized.body.skinColor, DEFAULT_CHARACTER_CONFIG.body.skinColor);
  assert.equal(randomized.top.primaryColor, DEFAULT_CHARACTER_CONFIG.top.primaryColor);
  assert.equal(randomized.seed, 'PF-LOCKED-99');
});

test('locking one section does not shift the other module streams', () => {
  const seed = 'PF-STREAM-INDEPENDENCE';
  const full = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, seed);
  const hairLocked = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, seed, { hair: true });

  assert.deepEqual(full.head, hairLocked.head);
  // Face/eyes keep intentional color links to the locked hair color, so compare
  // the non-color features that must stay stream-independent.
  assert.equal(full.face.freckles, hairLocked.face.freckles);
  assert.equal(full.face.scar, hairLocked.face.scar);
  assert.equal(full.face.makeup, hairLocked.face.makeup);
  assert.equal(full.face.facialHair, hairLocked.face.facialHair);
  assert.equal(full.eyes.eyeStyle, hairLocked.eyes.eyeStyle);
  assert.equal(full.eyes.eyeScale, hairLocked.eyes.eyeScale);
  assert.equal(full.eyes.expression, hairLocked.eyes.expression);
  assert.deepEqual(full.top, hairLocked.top);
  assert.deepEqual(full.bottom, hairLocked.bottom);
  assert.deepEqual(full.footwear, hairLocked.footwear);
  // Headwear is intentionally constrained by hairstyle volume; the remaining
  // accessory slots must be stream-independent.
  assert.equal(full.accessories.eyewear, hairLocked.accessories.eyewear);
  assert.equal(full.accessories.neckwear, hairLocked.accessories.neckwear);
  assert.equal(full.accessories.back, hairLocked.accessories.back);
  assert.equal(full.accessories.hands, hairLocked.accessories.hands);
  assert.equal(full.accessories.facewear, hairLocked.accessories.facewear);
  assert.equal(full.accessories.earrings, hairLocked.accessories.earrings);
  assert.equal(full.accessories.belt, hairLocked.accessories.belt);
  assert.deepEqual(hairLocked.hair, DEFAULT_CHARACTER_CONFIG.hair);
});

test('section-only randomization matches the same section of a full randomization', () => {
  const seed = 'PF-SECTION-MATCH';
  const full = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, seed);
  const hairOnly = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, seed, {}, 'hair');
  const topOnly = randomizeCharacter(DEFAULT_CHARACTER_CONFIG, seed, {}, 'top');

  assert.deepEqual(full.hair, hairOnly.hair);
  assert.deepEqual(full.top, topOnly.top);
});

test('randomizeCharacter strictly aligns clothing and accessories to gender', () => {
  for (let i = 0; i < 20; i++) {
    const femBase = structuredClone(DEFAULT_CHARACTER_CONFIG);
    femBase.body.gender = 'feminine';
    const fem = randomizeCharacter(femBase, `PF-FEM-${i}`, { 'body.gender': true });
    assert.equal(fem.body.gender, 'feminine');
    assert.equal(fem.face.facialHair, 'none');
    assert.ok((GENDER_ITEM_POOLS.feminine.hair as readonly string[]).includes(fem.hair.style));
    assert.ok((GENDER_ITEM_POOLS.feminine.bottom as readonly string[]).includes(fem.bottom.style) || fem.bottom.style === 'overalls');
    assert.notEqual(fem.accessories.neckwear, 'tie');

    const mascBase = structuredClone(DEFAULT_CHARACTER_CONFIG);
    mascBase.body.gender = 'masculine';
    const masc = randomizeCharacter(mascBase, `PF-MASC-${i}`, { 'body.gender': true });
    assert.equal(masc.body.gender, 'masculine');
    assert.ok(!['skirt_short', 'skirt_long', 'dress_skirt'].includes(masc.bottom.style));
    assert.ok((GENDER_ITEM_POOLS.masculine.hair as readonly string[]).includes(masc.hair.style));
    assert.notEqual(masc.accessories.neckwear, 'choker');
  }
});

test('adaptCharacterToGender updates gender-incompatible clothing and accessories', () => {
  const fem = adaptCharacterToGender(DEFAULT_CHARACTER_CONFIG, 'feminine');
  assert.equal(fem.body.gender, 'feminine');
  assert.equal(fem.face.facialHair, 'none');
  assert.ok((GENDER_ITEM_POOLS.feminine.hair as readonly string[]).includes(fem.hair.style));

  fem.bottom.style = 'skirt_long';
  fem.accessories.earrings = 'drops';
  fem.accessories.neckwear = 'choker';

  const masc = adaptCharacterToGender(fem, 'masculine');
  assert.equal(masc.body.gender, 'masculine');
  assert.ok(!['skirt_short', 'skirt_long', 'dress_skirt'].includes(masc.bottom.style));
  assert.equal(masc.accessories.earrings, 'none');
  assert.notEqual(masc.accessories.neckwear, 'choker');
});

test('applyArtStyleIdentity applies MPFB2 and LowPolyRes texture and shader defaults', () => {
  const dirty = structuredClone(DEFAULT_CHARACTER_CONFIG);
  dirty.materials.textureResolution = 64;
  dirty.materials.textureFilter = 'nearest';
  dirty.eyes.eyeStyle = 'pixel';
  dirty.shader.activeShader = 'cel';

  const mpfb2 = applyArtStyleIdentity(dirty, 'mpfb2');
  assert.equal(mpfb2.artStyle, 'mpfb2');
  assert.equal(mpfb2.materials.textureResolution, 1024);
  assert.equal(mpfb2.materials.textureFilter, 'linear');
  assert.equal(mpfb2.shader.activeShader, 'standard');
  assert.equal(mpfb2.eyes.eyeStyle, 'expressive');

  const lowpoly = applyArtStyleIdentity(dirty, 'lowpolyres');
  assert.equal(lowpoly.artStyle, 'lowpolyres');
  assert.equal(lowpoly.materials.textureResolution, 512);
  assert.equal(lowpoly.materials.textureFilter, 'linear');
  assert.equal(lowpoly.shader.activeShader, 'standard');
  assert.equal(lowpoly.eyes.eyeStyle, 'expressive');
});

test('enforceCompatibility clamps extreme values and reconciles overall combinations', () => {
  const extreme = structuredClone(DEFAULT_CHARACTER_CONFIG);
  extreme.body.height = 5.0;
  extreme.body.weight = 0.05;
  extreme.top.style = 'overall_top';
  extreme.bottom.style = 'dress_skirt';

  const safe = enforceCompatibility(extreme);
  assert.equal(safe.body.height, 1.25);
  assert.equal(safe.body.weight, 0.7);
  assert.equal(safe.bottom.style, 'overalls');
});
