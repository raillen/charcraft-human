import { HEAD_SHAPES } from './headProfiles';
import {
  AgeGroup,
  ArtStyleId,
  BackAccessoryId,
  BangsStyle,
  BeltStyleId,
  BottomStyleId,
  CharacterConfig,
  EarringId,
  EarStyle,
  EyewearId,
  FaceExpression,
  FacewearId,
  FabricPatternId,
  FacialHairStyle,
  GenderPresentation,
  HairStyleId,
  HairTextureType,
  HandAccessoryId,
  HeadwearId,
  LockableSection,
  LocksMap,
  MakeupStyle,
  MouthStyle,
  NeckwearId,
  NoseStyle,
  PostureType,
  ScarStyle,
  ShoeStyleId,
  TopStyleId,
} from '../types/character';
import { ART_STYLES, COLOR_PALETTES, GENDER_ITEM_POOLS, HAIR_TEXTURE_CONTROLS, LEGACY_HAIR_TO_MHPACK, SKIN_TONES } from './catalog';
import { ARCHETYPE_LABELS, ARCHETYPE_POOL, ARCHETYPE_PROFILES, THEME_POOL } from './archetypes';
import type { OutfitTheme, SilhouetteArchetype } from './archetypes';
import { clamp, round2 } from './math';
import { getStyleRules } from './styleRules';
import { normalizeCreatureParams } from '../engine/creature/creatureConfig';

/**
 * Version of the procedural generator. Seed reproducibility is guaranteed only
 * within the same version.
 *
 * v2 introduced independent per-module PRNG streams; v3 adds silhouette
 * archetypes and coordinated outfit themes; v4 adds sculpted hair clumps,
 * real wave/curl fibers and expanded facial controls.
 */
export const GENERATOR_VERSION = 4;

export interface CharacterDna {
  archetype: SilhouetteArchetype;
  archetypeLabel: string;
  theme: OutfitTheme;
}

/** Resolves the silhouette archetype and outfit theme encoded by a seed. */
export function resolveCharacterDna(seed: string): CharacterDna {
  const archetype = new SeededRandom(`${seed}:archetype`).pick(ARCHETYPE_POOL);
  const theme = new SeededRandom(`${seed}:theme`).pick(THEME_POOL);
  return {
    archetype,
    archetypeLabel: ARCHETYPE_LABELS[archetype],
    theme,
  };
}

/**
 * Deterministic FNV-1a 32-bit string hash -> unsigned integer seed.
 */
export function hashSeed(seedStr: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic Mulberry32 PRNG.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: string | number) {
    this.state = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    if (this.state === 0) this.state = 0x6d2b79f5;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRandom.pick requires a non-empty array');
    }
    return items[Math.floor(this.next() * items.length)];
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }
}

export function generateSeedCode(rng?: SeededRandom): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = rng ?? new SeededRandom(Date.now() ^ Math.floor(Math.random() * 0xffffffff));
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += chars[r.int(0, chars.length - 1)];
    part2 += chars[r.int(0, chars.length - 1)];
  }
  return `PF-${part1}-${part2}`;
}

const HAIR_COLORS = [
  '#1C1B1A',
  '#3B2314',
  '#5A3522',
  '#8C5A34',
  '#C4924B',
  '#A63A2B',
  '#D9D5CE',
  '#4B5563',
  '#2E3B6E',
  '#5E3A6B',
  '#2F6659',
];

const EYE_COLORS = ['#2E6F95', '#3B2820', '#4A7C59', '#6B4E71', '#C98A2E', '#253237', '#3A86FF'];

function isLocked(locks: LocksMap, key: string, section: LockableSection): boolean {
  return Boolean(locks[section] || locks[`${section}.${key}`]);
}

function pickOrKeep<T>(locks: LocksMap, section: LockableSection, key: string, current: T, nextVal: T): T {
  return isLocked(locks, key, section) ? current : nextVal;
}

/**
 * Adapts a character's anatomy, hairstyle, clothing, makeup, facial hair, and accessories
 * to match the chosen gender presentation while preserving colors and unlocked details.
 */
export function adaptCharacterToGender(
  config: CharacterConfig,
  gender: GenderPresentation
): CharacterConfig {
  const next = structuredClone(config);
  next.body.gender = gender;
  const pool = GENDER_ITEM_POOLS[gender];
  const rng = new SeededRandom(`${config.seed}:gender:${gender}`);

  if (gender === 'feminine') {
    next.body.shoulderWidth = round2(Math.min(next.body.shoulderWidth, 0.96));
    next.body.hipWidth = round2(Math.max(next.body.hipWidth, 1.05));
    next.body.musculature = round2(Math.min(next.body.musculature, 0.3));
    if (next.body.torsoShape === 'broad') next.body.torsoShape = 'pear';
    next.head.jawWidth = round2(Math.min(next.head.jawWidth, 0.9));
    next.face.facialHair = 'none';
    if (next.face.makeup === 'none' || next.face.makeup === 'warrior_paint') {
      next.face.makeup = 'blush';
    }
    if (next.eyes.eyebrowStyle === 'thick' || next.eyes.eyebrowStyle === 'angry') {
      next.eyes.eyebrowStyle = 'arched';
    }
    if (!(pool.hair as readonly string[]).includes(next.hair.style)) {
      next.hair.style = rng.pick(pool.hair) as HairStyleId;
    }
    if (!(pool.top as readonly string[]).includes(next.top.style)) {
      next.top.style = rng.pick(pool.top) as TopStyleId;
    }
    if (!(pool.bottom as readonly string[]).includes(next.bottom.style)) {
      next.bottom.style = rng.pick(['skirt_short', 'skirt_long', 'dress_skirt', 'jeans'] as const);
    }
    if (!(pool.footwear as readonly string[]).includes(next.footwear.style)) {
      next.footwear.style = rng.pick(pool.footwear) as ShoeStyleId;
    }
    if (!(pool.headwear as readonly string[]).includes(next.accessories.headwear)) {
      next.accessories.headwear = next.accessories.headwear === 'none' ? 'none' : 'beret';
    }
    if (!(pool.eyewear as readonly string[]).includes(next.accessories.eyewear)) {
      next.accessories.eyewear = next.accessories.eyewear === 'none' ? 'none' : 'round_glasses';
    }
    if (!(pool.neckwear as readonly string[]).includes(next.accessories.neckwear)) {
      next.accessories.neckwear = 'necklace';
    }
    if (!(pool.back as readonly string[]).includes(next.accessories.back)) {
      next.accessories.back = 'satchel';
    }
    if (!(pool.hands as readonly string[]).includes(next.accessories.hands)) {
      next.accessories.hands = 'bracelets';
    }
    if (next.accessories.earrings === 'none') {
      next.accessories.earrings = rng.pick(['studs', 'hoops', 'drops'] as const);
    }
    if (!(pool.belt as readonly string[]).includes(next.accessories.belt)) {
      next.accessories.belt = 'sash';
    }
    next.mhpacks.facialhairId = null;
  } else if (gender === 'masculine') {
    next.body.shoulderWidth = round2(Math.max(next.body.shoulderWidth, 1.04));
    next.body.hipWidth = round2(Math.min(next.body.hipWidth, 1.0));
    next.body.musculature = round2(Math.max(next.body.musculature, 0.35));
    if (next.body.torsoShape === 'pear') next.body.torsoShape = 'athletic';
    next.head.jawWidth = round2(Math.max(next.head.jawWidth, 0.94));
    if (['blush', 'eyeliner', 'lipstick', 'star_cheek'].includes(next.face.makeup)) {
      next.face.makeup = 'none';
    }
    if (!(pool.hair as readonly string[]).includes(next.hair.style)) {
      next.hair.style = rng.pick(pool.hair) as HairStyleId;
    }
    if (!(pool.top as readonly string[]).includes(next.top.style)) {
      next.top.style = rng.pick(pool.top) as TopStyleId;
    }
    if (!(pool.bottom as readonly string[]).includes(next.bottom.style)) {
      next.bottom.style = rng.pick(pool.bottom) as BottomStyleId;
    }
    if (!(pool.footwear as readonly string[]).includes(next.footwear.style)) {
      next.footwear.style = rng.pick(pool.footwear) as ShoeStyleId;
    }
    if (!(pool.headwear as readonly string[]).includes(next.accessories.headwear)) {
      next.accessories.headwear = next.accessories.headwear === 'none' ? 'none' : 'cap';
    }
    if (!(pool.eyewear as readonly string[]).includes(next.accessories.eyewear)) {
      next.accessories.eyewear = next.accessories.eyewear === 'none' ? 'none' : 'square_glasses';
    }
    if (!(pool.neckwear as readonly string[]).includes(next.accessories.neckwear)) {
      next.accessories.neckwear = next.accessories.neckwear === 'none' ? 'none' : 'scarf';
    }
    if (!(pool.back as readonly string[]).includes(next.accessories.back)) {
      next.accessories.back = next.accessories.back === 'none' ? 'none' : 'backpack';
    }
    if (!(pool.hands as readonly string[]).includes(next.accessories.hands)) {
      next.accessories.hands = next.accessories.hands === 'none' ? 'none' : 'watch';
    }
    if (next.accessories.earrings === 'drops' || next.accessories.earrings === 'hoops') {
      next.accessories.earrings = 'none';
    }
    if (!(pool.belt as readonly string[]).includes(next.accessories.belt)) {
      next.accessories.belt = 'classic';
    }
  }

  return enforceCompatibility(next);
}

/**
 * Generates a deterministic character configuration from a seed while honoring
 * locked sections/fields and strictly aligning clothing/hair/accessories with gender.
 */
export function randomizeCharacter(
  current: CharacterConfig,
  seed: string,
  locks: LocksMap = {},
  onlySection?: LockableSection
): CharacterConfig {
  // Independent PRNG streams per module: changing hair draws can no longer
  // shift clothing/accessory values for the same seed.
  const paletteRng = new SeededRandom(`${seed}:palette`);
  const styleRng = new SeededRandom(`${seed}:artStyle`);
  const bodyRng = new SeededRandom(`${seed}:body`);
  const headRng = new SeededRandom(`${seed}:head`);
  const faceRng = new SeededRandom(`${seed}:face`);
  const eyesRng = new SeededRandom(`${seed}:eyes`);
  const hairRng = new SeededRandom(`${seed}:hair`);
  const topRng = new SeededRandom(`${seed}:top`);
  const bottomRng = new SeededRandom(`${seed}:bottom`);
  const footwearRng = new SeededRandom(`${seed}:footwear`);
  const accessoriesRng = new SeededRandom(`${seed}:accessories`);
  const mpfb2Rng = new SeededRandom(`${seed}:mpfb2`);
  const mhpacksRng = new SeededRandom(`${seed}:mhpacks`);

  const { archetype, theme } = resolveCharacterDna(seed);
  const profile = ARCHETYPE_PROFILES[archetype];
  const themePalettes = COLOR_PALETTES.filter((palette) => theme.paletteIds.includes(palette.id));
  const palette = paletteRng.pick(themePalettes.length > 0 ? themePalettes : COLOR_PALETTES);

  const shouldUpdate = (section: LockableSection) =>
    (!onlySection || onlySection === section) && !locks[section];

  const next: CharacterConfig = structuredClone(current);
  if (!onlySection) {
    next.seed = seed;
    next.rig.animation = 'idle';
    next.rig.isPlaying = true;
  }

  // 1. Art style
  if (shouldUpdate('artStyle') && onlySection === 'artStyle') {
    const style = styleRng.pick(ART_STYLES.filter((entry) => entry.available && entry.inRandomPool));
    next.artStyle = style.id;
  }

  // 2. Body
  if (shouldUpdate('body')) {
    const rng = bodyRng;
    const gender = rng.pick<GenderPresentation>(['feminine', 'masculine', 'feminine', 'masculine', 'neutral']);
    const age =
      profile.ageBias === 'youthful'
        ? rng.pick<AgeGroup>(['child', 'teen'])
        : profile.ageBias === 'elder'
          ? 'elder'
          : rng.pick<AgeGroup>(['teen', 'adult', 'adult', 'adult', 'elder']);
    const ageHeightBase = age === 'child' ? 0.78 : age === 'teen' ? 0.93 : age === 'elder' ? 0.96 : 1.02;
    const ageHeadBase = age === 'child' ? 1.24 : age === 'teen' ? 1.1 : 1.03;

    const effectiveGender = pickOrKeep(locks, 'body', 'gender', current.body.gender, gender);
    next.body.gender = effectiveGender;
    next.body.age = pickOrKeep(locks, 'body', 'age', current.body.age, age);
    next.body.height = pickOrKeep(locks, 'body', 'height', current.body.height, round2(ageHeightBase + profile.height + rng.range(-0.05, 0.1)));
    next.body.weight = pickOrKeep(locks, 'body', 'weight', current.body.weight, round2((effectiveGender === 'feminine' ? rng.range(0.84, 1.08) : rng.range(0.88, 1.18)) + profile.weight));
    next.body.musculature = pickOrKeep(locks, 'body', 'musculature', current.body.musculature, round2((effectiveGender === 'masculine' ? rng.range(0.35, 0.85) : effectiveGender === 'feminine' ? rng.range(0.1, 0.32) : rng.range(0.2, 0.5)) + profile.musculature));
    next.body.build = pickOrKeep(locks, 'body', 'build', current.body.build, round2(rng.range(0.28, 0.72) + profile.build));
    // Occasionally produce clearly plus-size or lean/muscular builds so the random
    // population spans the full silhouette range, not just average bodies.
    const fatRoll = rng.range(0, 1);
    const bodyFatBase = fatRoll > 0.82 ? rng.range(0.7, 1.0) : fatRoll < 0.2 ? rng.range(0.02, 0.2) : rng.range(0.2, 0.5);
    next.body.bodyFat = pickOrKeep(locks, 'body', 'bodyFat', current.body.bodyFat, round2(bodyFatBase));
    next.body.headRatio = pickOrKeep(locks, 'body', 'headRatio', current.body.headRatio, round2(ageHeadBase + profile.head + rng.range(-0.05, 0.08)));
    next.body.armLength = pickOrKeep(locks, 'body', 'armLength', current.body.armLength, round2(rng.range(0.94, 1.06) + profile.limb));
    next.body.legLength = pickOrKeep(locks, 'body', 'legLength', current.body.legLength, round2(rng.range(0.94, 1.1) + profile.limb));
    next.body.shoulderWidth = pickOrKeep(locks, 'body', 'shoulderWidth', current.body.shoulderWidth, round2((effectiveGender === 'masculine' ? rng.range(1.04, 1.22) : effectiveGender === 'feminine' ? rng.range(0.84, 0.96) : rng.range(0.94, 1.08)) + profile.shoulder));
    next.body.hipWidth = pickOrKeep(locks, 'body', 'hipWidth', current.body.hipWidth, round2((effectiveGender === 'feminine' ? rng.range(1.04, 1.18) : effectiveGender === 'masculine' ? rng.range(0.88, 1.0) : rng.range(0.94, 1.06)) + profile.hip));
    next.body.handSize = pickOrKeep(locks, 'body', 'handSize', current.body.handSize, round2(effectiveGender === 'feminine' ? rng.range(0.88, 1.0) : rng.range(0.94, 1.12)));
    next.body.footSize = pickOrKeep(locks, 'body', 'footSize', current.body.footSize, round2(effectiveGender === 'feminine' ? rng.range(0.88, 1.0) : rng.range(0.96, 1.12)));
    next.body.torsoShape = pickOrKeep(locks, 'body', 'torsoShape', current.body.torsoShape, rng.pick(profile.torsos));
    next.body.posture = pickOrKeep(locks, 'body', 'posture', current.body.posture, rng.pick<PostureType>(profile.postures));
    next.body.skinColor = pickOrKeep(locks, 'body', 'skinColor', current.body.skinColor, rng.pick(SKIN_TONES));
    next.body.neckLength = pickOrKeep(locks, 'body', 'neckLength', current.body.neckLength, round2(rng.range(0.91, 1.13)));
    next.body.neckWidth = pickOrKeep(locks, 'body', 'neckWidth', current.body.neckWidth, round2(rng.range(0.90, 1.12)));
    next.body.neckDefinition = pickOrKeep(locks, 'body', 'neckDefinition', current.body.neckDefinition, round2(rng.range(0.3, 0.75)));
    next.body.palmWidth = pickOrKeep(locks, 'body', 'palmWidth', current.body.palmWidth, round2(rng.range(0.91, 1.09)));
    next.body.fingerThickness = pickOrKeep(locks, 'body', 'fingerThickness', current.body.fingerThickness, round2(rng.range(0.89, 1.10)));
    next.body.fingerLength = pickOrKeep(locks, 'body', 'fingerLength', current.body.fingerLength, round2(rng.range(0.91, 1.13)));
    next.body.muscleDefinition = pickOrKeep(locks, 'body', 'muscleDefinition', current.body.muscleDefinition, round2(clamp(next.body.musculature * 0.78 + (1 - next.body.bodyFat) * 0.25 + rng.range(-0.1, 0.12), 0.05, 1)));
    next.body.torsoLength = pickOrKeep(locks, 'body', 'torsoLength', current.body.torsoLength, round2(rng.range(0.93, 1.08)));
    next.body.shoulderSlope = pickOrKeep(locks, 'body', 'shoulderSlope', current.body.shoulderSlope, round2(effectiveGender === 'feminine' ? rng.range(0.45, 0.72) : rng.range(0.28, 0.58)));
    next.body.chestDepth = pickOrKeep(locks, 'body', 'chestDepth', current.body.chestDepth, round2(rng.range(0.9, 1.14)));
    next.body.bustVolume = pickOrKeep(locks, 'body', 'bustVolume', current.body.bustVolume, round2(effectiveGender === 'feminine' ? rng.range(0.35, 0.82) : rng.range(0.18, 0.5)));
    next.body.waistWidth = pickOrKeep(locks, 'body', 'waistWidth', current.body.waistWidth, round2(effectiveGender === 'feminine' ? rng.range(0.82, 1.04) : rng.range(0.88, 1.12)));
    next.body.abdomenVolume = pickOrKeep(locks, 'body', 'abdomenVolume', current.body.abdomenVolume, round2(clamp(next.body.bodyFat * 0.72 + rng.range(-0.08, 0.15), 0.05, 0.95)));
    next.body.gluteVolume = pickOrKeep(locks, 'body', 'gluteVolume', current.body.gluteVolume, round2(effectiveGender === 'feminine' ? rng.range(0.42, 0.82) : rng.range(0.28, 0.62)));
    next.body.thighThickness = pickOrKeep(locks, 'body', 'thighThickness', current.body.thighThickness, round2(rng.range(0.88, 1.15)));
    next.body.calfThickness = pickOrKeep(locks, 'body', 'calfThickness', current.body.calfThickness, round2(rng.range(0.88, 1.15)));
    next.body.armThickness = pickOrKeep(locks, 'body', 'armThickness', current.body.armThickness, round2(rng.range(0.88, 1.16)));

    const rawAfr = mpfb2Rng.range(0.05, 0.95);
    const rawAsn = mpfb2Rng.range(0.05, 0.95);
    const rawCau = mpfb2Rng.range(0.05, 0.95);
    const raceSum = rawAfr + rawAsn + rawCau;
    next.mpfb2.ancestryAfrican = pickOrKeep(locks, 'body', 'ancestryAfrican', current.mpfb2.ancestryAfrican, round2(rawAfr / raceSum));
    next.mpfb2.ancestryAsian = pickOrKeep(locks, 'body', 'ancestryAsian', current.mpfb2.ancestryAsian, round2(rawAsn / raceSum));
    next.mpfb2.ancestryCaucasian = pickOrKeep(locks, 'body', 'ancestryCaucasian', current.mpfb2.ancestryCaucasian, round2(rawCau / raceSum));
    next.mpfb2.proportions = pickOrKeep(locks, 'body', 'proportions', current.mpfb2.proportions, round2(mpfb2Rng.range(0.35, 0.88)));
    next.mpfb2.breastCupSize = pickOrKeep(locks, 'body', 'breastCupSize', current.mpfb2.breastCupSize, round2(effectiveGender === 'feminine' ? mpfb2Rng.range(0.2, 0.85) : 0.5));
    next.mpfb2.breastFirmness = pickOrKeep(locks, 'body', 'breastFirmness', current.mpfb2.breastFirmness, round2(mpfb2Rng.range(0.35, 0.85)));
    next.mpfb2.asymmetry = pickOrKeep(locks, 'body', 'asymmetry', current.mpfb2.asymmetry, round2(mpfb2Rng.range(0.05, 0.25)));
  }

  const genderPool = GENDER_ITEM_POOLS[next.body.gender];

  // 3. Head
  if (shouldUpdate('head')) {
    const rng = headRng;
    const shapes = getStyleRules(next.artStyle).headShapePool(next.body.gender);
    next.head.headShape = pickOrKeep(locks, 'head', 'headShape', current.head.headShape, rng.pick(shapes));
    next.head.faceWidth = pickOrKeep(locks, 'head', 'faceWidth', current.head.faceWidth, round2(rng.range(0.92, 1.08)));
    next.head.jawWidth = pickOrKeep(locks, 'head', 'jawWidth', current.head.jawWidth, round2(next.body.gender === 'feminine' ? rng.range(0.8, 0.92) : rng.range(0.92, 1.12)));
    next.head.chinLength = pickOrKeep(locks, 'head', 'chinLength', current.head.chinLength, round2(rng.range(0.9, 1.08)));
    next.head.cheekFullness = pickOrKeep(locks, 'head', 'cheekFullness', current.head.cheekFullness, round2(next.body.gender === 'feminine' ? rng.range(0.38, 0.7) : rng.range(0.2, 0.55)));
    next.head.cheekbone = pickOrKeep(locks, 'head', 'cheekbone', current.head.cheekbone, round2(rng.range(0.25, 0.75)));
    next.head.faceDepth = pickOrKeep(locks, 'head', 'faceDepth', current.head.faceDepth, round2(rng.range(0.92, 1.08)));
    next.head.browProminence = pickOrKeep(locks, 'head', 'browProminence', current.head.browProminence, round2(rng.range(0.25, 0.75)));
    next.head.eyeSocketDepth = pickOrKeep(locks, 'head', 'eyeSocketDepth', current.head.eyeSocketDepth, round2(rng.range(0.3, 0.7)));
    next.head.philtrum = pickOrKeep(locks, 'head', 'philtrum', current.head.philtrum, round2(rng.range(0.25, 0.7)));
    next.head.noseStyle = pickOrKeep(locks, 'head', 'noseStyle', current.head.noseStyle, rng.pick<NoseStyle>(next.body.gender === 'feminine' ? ['button', 'straight'] : ['straight', 'pointed', 'wide', 'button']));
    next.head.noseSize = pickOrKeep(locks, 'head', 'noseSize', current.head.noseSize, round2(next.body.gender === 'feminine' ? rng.range(0.78, 1.0) : rng.range(0.9, 1.16)));
    next.head.earStyle = pickOrKeep(locks, 'head', 'earStyle', current.head.earStyle, rng.pick<EarStyle>(['normal', 'round', 'pointed', 'minimal']));
    next.head.earSize = pickOrKeep(locks, 'head', 'earSize', current.head.earSize, round2(rng.range(0.85, 1.12)));
    next.head.earTilt = pickOrKeep(locks, 'head', 'earTilt', current.head.earTilt, Math.round(rng.range(-8, 8)));
    next.head.earForward = pickOrKeep(locks, 'head', 'earForward', current.head.earForward, round2(rng.range(-0.5, 0.5)));
    next.head.chinProjection = pickOrKeep(locks, 'head', 'chinProjection', current.head.chinProjection, round2(rng.range(0.25, 0.75)));
    next.head.faceHeight = pickOrKeep(locks, 'head', 'faceHeight', current.head.faceHeight, round2(rng.range(0.95, 1.07)));
    next.head.foreheadWidth = pickOrKeep(locks, 'head', 'foreheadWidth', current.head.foreheadWidth, round2(rng.range(0.94, 1.07)));
    next.head.jawAngle = pickOrKeep(locks, 'head', 'jawAngle', current.head.jawAngle, round2(rng.range(0.30, 0.68)));
    next.head.chinWidth = pickOrKeep(locks, 'head', 'chinWidth', current.head.chinWidth, round2(rng.range(0.90, 1.10)));
    next.head.noseWidth = pickOrKeep(locks, 'head', 'noseWidth', current.head.noseWidth, round2(rng.range(0.88, 1.13)));
    next.head.noseProjection = pickOrKeep(locks, 'head', 'noseProjection', current.head.noseProjection, round2(rng.range(0.83, 1.17)));
    next.head.noseBridge = pickOrKeep(locks, 'head', 'noseBridge', current.head.noseBridge, round2(rng.range(0.25, 0.75)));
  }

  const randomHairColor = next.body.age === 'elder' ? '#D6D8DE' : hairRng.pick(HAIR_COLORS);
  const chosenHairColor = locks.hair || locks['hair.primaryColor']
    ? current.hair.primaryColor
    : randomHairColor;

  // 4. Face Details
  if (shouldUpdate('face')) {
    const rng = faceRng;
    const canHaveBeard = next.body.age !== 'baby' && next.body.age !== 'child' && next.body.gender === 'masculine';
    const facialHair: FacialHairStyle = canHaveBeard
      ? (rng.pick(genderPool.facialHair) as FacialHairStyle)
      : 'none';
    const makeup = rng.pick(genderPool.makeup) as MakeupStyle;
    next.face.freckles = pickOrKeep(locks, 'face', 'freckles', current.face.freckles, rng.chance(0.32) ? round2(rng.range(0.2, 0.7)) : 0);
    next.face.freckleDensity = pickOrKeep(locks, 'face', 'freckleDensity', current.face.freckleDensity, round2(rng.range(0.7, 1.3)));
    next.face.scarIntensity = pickOrKeep(locks, 'face', 'scarIntensity', current.face.scarIntensity, round2(rng.range(0.45, 0.95)));
    next.face.makeupIntensity = pickOrKeep(locks, 'face', 'makeupIntensity', current.face.makeupIntensity, round2(rng.range(0.45, 0.9)));
    next.face.scar = pickOrKeep(locks, 'face', 'scar', current.face.scar, next.body.gender === 'masculine' && rng.chance(0.22) ? rng.pick<ScarStyle>(['eye_slash', 'cheek_cross', 'nose_bridge', 'chin_nick', 'diagonal', 'lip_cut', 'temple']) : 'none');
    next.face.makeup = pickOrKeep(locks, 'face', 'makeup', current.face.makeup, makeup);
    next.face.makeupColor = pickOrKeep(locks, 'face', 'makeupColor', current.face.makeupColor, rng.pick(['#E58A7E', '#C95D63', '#8B3A62', '#B84A58', '#D97706']));
    next.face.facialHair = pickOrKeep(locks, 'face', 'facialHair', current.face.facialHair, facialHair);
    next.face.facialHairColor = pickOrKeep(locks, 'face', 'facialHairColor', current.face.facialHairColor, chosenHairColor);
  }

  // 5. Eyes & Expressions
  if (shouldUpdate('eyes')) {
    const rng = eyesRng;
    const eyePool = getStyleRules(next.artStyle).eyeStylePool(next.body.gender);
    const browPool = getStyleRules(next.artStyle).eyebrowStylePool(next.body.gender);
    next.eyes.eyeStyle = pickOrKeep(locks, 'eyes', 'eyeStyle', current.eyes.eyeStyle, rng.pick(eyePool));
    next.eyes.eyeColor = pickOrKeep(locks, 'eyes', 'eyeColor', current.eyes.eyeColor, rng.pick(EYE_COLORS));
    next.eyes.eyeScale = pickOrKeep(locks, 'eyes', 'eyeScale', current.eyes.eyeScale, round2(next.body.gender === 'feminine' ? rng.range(1.0, 1.2) : rng.range(0.9, 1.12)));
    next.eyes.eyeSpacing = pickOrKeep(locks, 'eyes', 'eyeSpacing', current.eyes.eyeSpacing, round2(rng.range(0.92, 1.08)));
    next.eyes.eyeHeight = pickOrKeep(locks, 'eyes', 'eyeHeight', current.eyes.eyeHeight, round2(rng.range(-0.04, 0.05)));
    next.eyes.eyeRotation = pickOrKeep(locks, 'eyes', 'eyeRotation', current.eyes.eyeRotation, Math.round(rng.range(-5, 5)));
    next.eyes.irisSize = pickOrKeep(locks, 'eyes', 'irisSize', current.eyes.irisSize, round2(rng.range(0.85, 1.15)));
    next.eyes.pupilSize = pickOrKeep(locks, 'eyes', 'pupilSize', current.eyes.pupilSize, round2(rng.range(0.85, 1.15)));
    next.eyes.eyeRoundness = pickOrKeep(locks, 'eyes', 'eyeRoundness', current.eyes.eyeRoundness, round2(rng.range(0.85, 1.15)));
    next.eyes.lashLength = pickOrKeep(locks, 'eyes', 'lashLength', current.eyes.lashLength, round2(rng.range(0.2, 0.8)));
    next.eyes.blinkSpeed = pickOrKeep(locks, 'eyes', 'blinkSpeed', current.eyes.blinkSpeed, round2(rng.range(0.8, 1.25)));
    next.eyes.blinkAmount = pickOrKeep(locks, 'eyes', 'blinkAmount', current.eyes.blinkAmount, round2(rng.range(0.75, 1)));
    next.eyes.eyebrowStyle = pickOrKeep(locks, 'eyes', 'eyebrowStyle', current.eyes.eyebrowStyle, rng.pick(browPool));
    next.eyes.eyebrowColor = pickOrKeep(locks, 'eyes', 'eyebrowColor', current.eyes.eyebrowColor, chosenHairColor);
    next.eyes.eyebrowThickness = pickOrKeep(locks, 'eyes', 'eyebrowThickness', current.eyes.eyebrowThickness, round2(next.body.gender === 'feminine' ? rng.range(0.75, 1.05) : rng.range(0.95, 1.3)));
    next.eyes.eyebrowArch = pickOrKeep(locks, 'eyes', 'eyebrowArch', current.eyes.eyebrowArch, round2(rng.range(0.25, 0.8)));
    next.eyes.eyebrowLength = pickOrKeep(locks, 'eyes', 'eyebrowLength', current.eyes.eyebrowLength, round2(rng.range(0.9, 1.1)));
    next.eyes.mouthStyle = pickOrKeep(locks, 'eyes', 'mouthStyle', current.eyes.mouthStyle, rng.pick<MouthStyle>(['smile', 'grin', 'neutral', 'smirk', 'open_happy']));
    next.eyes.mouthScale = pickOrKeep(locks, 'eyes', 'mouthScale', current.eyes.mouthScale, round2(rng.range(0.88, 1.12)));
    next.eyes.mouthHeight = pickOrKeep(locks, 'eyes', 'mouthHeight', current.eyes.mouthHeight, round2(rng.range(-0.03, 0.04)));
    next.eyes.mouthWidth = pickOrKeep(locks, 'eyes', 'mouthWidth', current.eyes.mouthWidth, round2(rng.range(0.9, 1.1)));
    next.eyes.lipFullness = pickOrKeep(locks, 'eyes', 'lipFullness', current.eyes.lipFullness, round2(rng.range(0.25, 0.75)));
    next.eyes.expression = pickOrKeep(locks, 'eyes', 'expression', current.eyes.expression, rng.pick<FaceExpression>(['neutral', 'happy', 'confident', 'playful']));
  }

  // 6. Hair (gender-aligned!)
  if (shouldUpdate('hair')) {
    const rng = hairRng;
    next.hair.style = pickOrKeep(locks, 'hair', 'style', current.hair.style, rng.pick(genderPool.hair) as HairStyleId);
    const hairTexture = pickOrKeep(locks, 'hair', 'texture', current.hair.texture, rng.pick<HairTextureType>(['straight', 'wavy', 'curly', 'coily']));
    const textureControls = HAIR_TEXTURE_CONTROLS[hairTexture];
    next.hair.texture = hairTexture;
    next.hair.bangs = pickOrKeep(locks, 'hair', 'bangs', current.hair.bangs, rng.pick(genderPool.bangs) as BangsStyle);
    next.hair.sidePart = pickOrKeep(locks, 'hair', 'sidePart', current.hair.sidePart, round2(rng.range(-0.65, 0.65)));
    next.hair.length = pickOrKeep(locks, 'hair', 'length', current.hair.length, round2(rng.range(0.88, 1.2)));
    next.hair.volume = pickOrKeep(locks, 'hair', 'volume', current.hair.volume, round2(rng.range(0.92, 1.15)));
    next.hair.waveAmount = pickOrKeep(locks, 'hair', 'waveAmount', current.hair.waveAmount, round2(clamp(textureControls.waveAmount + rng.range(-0.08, 0.08), 0, 1)));
    next.hair.curlAmount = pickOrKeep(locks, 'hair', 'curlAmount', current.hair.curlAmount, round2(clamp(textureControls.curlAmount + rng.range(-0.08, 0.08), 0, 1)));
    next.hair.strandThickness = pickOrKeep(locks, 'hair', 'strandThickness', current.hair.strandThickness, round2(rng.range(0.82, 1.18)));
    next.hair.strandDensity = pickOrKeep(locks, 'hair', 'strandDensity', current.hair.strandDensity, round2(rng.range(0.82, 1.2)));
    next.hair.bangsLength = pickOrKeep(locks, 'hair', 'bangsLength', current.hair.bangsLength, round2(rng.range(0.4, 0.9)));
    next.hair.bangsSweep = pickOrKeep(locks, 'hair', 'bangsSweep', current.hair.bangsSweep, round2(rng.range(-0.8, 0.8)));
    next.hair.flyaways = pickOrKeep(locks, 'hair', 'flyaways', current.hair.flyaways, round2(rng.chance(0.55) ? rng.range(0.15, 0.65) : 0));
    next.hair.primaryColor = pickOrKeep(locks, 'hair', 'primaryColor', current.hair.primaryColor, chosenHairColor);
    next.hair.secondaryColor = pickOrKeep(locks, 'hair', 'secondaryColor', current.hair.secondaryColor, palette.colors.hairSecondary);
    next.hair.highlights = pickOrKeep(locks, 'hair', 'highlights', current.hair.highlights, round2(rng.chance(0.5) ? rng.range(0.28, 0.65) : 0));
  }

  // 7. Top Clothing (gender-aligned!)
  if (shouldUpdate('top')) {
    const rng = topRng;
    next.top.style = pickOrKeep(locks, 'top', 'style', current.top.style, rng.pick(genderPool.top) as TopStyleId);
    next.top.primaryColor = pickOrKeep(locks, 'top', 'primaryColor', current.top.primaryColor, palette.colors.topPrimary);
    next.top.secondaryColor = pickOrKeep(locks, 'top', 'secondaryColor', current.top.secondaryColor, palette.colors.topSecondary);
    next.top.accentColor = pickOrKeep(locks, 'top', 'accentColor', current.top.accentColor, palette.colors.topAccent);
    next.top.pattern = pickOrKeep(locks, 'top', 'pattern', current.top.pattern, rng.pick<FabricPatternId>(['solid', 'stripes_h', 'plaid', 'denim', 'knit', 'emblem', 'handpainted']));
    next.top.sleeveLength = pickOrKeep(locks, 'top', 'sleeveLength', current.top.sleeveLength, round2(rng.range(0.3, 1.0)));
    next.top.fit = pickOrKeep(locks, 'top', 'fit', current.top.fit, round2(next.body.gender === 'feminine' ? rng.range(0.18, 0.5) : rng.range(0.28, 0.68)));
    next.top.collarDetail = pickOrKeep(locks, 'top', 'collarDetail', current.top.collarDetail, rng.chance(0.7));
    next.top.pocketDetail = pickOrKeep(locks, 'top', 'pocketDetail', current.top.pocketDetail, rng.chance(0.55));
  }

  // 8. Bottom Clothing (strictly gender-aligned + outfit compatibility!)
  if (shouldUpdate('bottom')) {
    const rng = bottomRng;
    let bottomPool: readonly BottomStyleId[] = genderPool.bottom;
    if (next.top.style === 'overall_top') {
      bottomPool = ['overalls'];
    } else if (next.top.style === 'armor_chest') {
      bottomPool = ['pants', 'cargo_pants'];
    }
    next.bottom.style = pickOrKeep(locks, 'bottom', 'style', current.bottom.style, rng.pick(bottomPool));
    next.bottom.primaryColor = pickOrKeep(locks, 'bottom', 'primaryColor', current.bottom.primaryColor, palette.colors.bottomPrimary);
    next.bottom.secondaryColor = pickOrKeep(locks, 'bottom', 'secondaryColor', current.bottom.secondaryColor, palette.colors.topAccent);
    next.bottom.pattern = pickOrKeep(locks, 'bottom', 'pattern', current.bottom.pattern, rng.pick<FabricPatternId>(['solid', 'denim', 'plaid', 'stripes_v', 'handpainted']));
    next.bottom.length = pickOrKeep(locks, 'bottom', 'length', current.bottom.length, round2(rng.range(0.8, 1.0)));
    next.bottom.volume = pickOrKeep(locks, 'bottom', 'volume', current.bottom.volume, round2(rng.range(0.95, 1.15)));
    next.bottom.cuffDetail = pickOrKeep(locks, 'bottom', 'cuffDetail', current.bottom.cuffDetail, rng.chance(0.6));
  }

  // 9. Footwear (gender-aligned!)
  if (shouldUpdate('footwear')) {
    const rng = footwearRng;
    next.footwear.style = pickOrKeep(locks, 'footwear', 'style', current.footwear.style, rng.pick(genderPool.footwear) as ShoeStyleId);
    next.footwear.primaryColor = pickOrKeep(locks, 'footwear', 'primaryColor', current.footwear.primaryColor, palette.colors.shoePrimary);
    next.footwear.secondaryColor = pickOrKeep(locks, 'footwear', 'secondaryColor', current.footwear.secondaryColor, palette.colors.topSecondary);
    next.footwear.soleColor = pickOrKeep(locks, 'footwear', 'soleColor', current.footwear.soleColor, rng.pick(['#23252A', '#E8EAEE', '#47362A']));
    next.footwear.soleHeight = pickOrKeep(locks, 'footwear', 'soleHeight', current.footwear.soleHeight, round2(rng.range(0.9, 1.18)));
    next.footwear.laces = pickOrKeep(locks, 'footwear', 'laces', current.footwear.laces, rng.chance(0.7));
  }

  // 10. Accessories (strictly gender-aligned + clipping-avoidance constraints!)
  if (shouldUpdate('accessories')) {
    const rng = accessoriesRng;
    const tallHair = ['high_bun', 'twin_buns', 'space_buns', 'mohawk', 'fauxhawk', 'quiff', 'curly_afro', 'pompadour', 'afro_puffs', 'messy_bun'].includes(next.hair.style);
    const headwearCandidates = tallHair
      ? (genderPool.headwear as readonly HeadwearId[]).filter((h) => h === 'none' || h === 'headband' || h === 'crown')
      : genderPool.headwear;
    const headwearPool: readonly HeadwearId[] = headwearCandidates.length > 0 ? headwearCandidates : ['none'];

    next.accessories.headwear = pickOrKeep(locks, 'accessories', 'headwear', current.accessories.headwear, rng.pick(headwearPool));
    next.accessories.headwearColor = pickOrKeep(locks, 'accessories', 'headwearColor', current.accessories.headwearColor, palette.colors.accessory);

    next.accessories.eyewear = pickOrKeep(locks, 'accessories', 'eyewear', current.accessories.eyewear, rng.chance(0.38) ? (rng.pick(genderPool.eyewear) as EyewearId) : 'none');
    next.accessories.eyewearColor = pickOrKeep(locks, 'accessories', 'eyewearColor', current.accessories.eyewearColor, rng.pick(['#1F242D', '#D4A373', '#8C3141', '#2563EB']));

    next.accessories.neckwear = pickOrKeep(locks, 'accessories', 'neckwear', current.accessories.neckwear, rng.chance(0.55) ? (rng.pick(genderPool.neckwear) as NeckwearId) : 'none');
    next.accessories.neckwearColor = pickOrKeep(locks, 'accessories', 'neckwearColor', current.accessories.neckwearColor, palette.colors.topAccent);

    next.accessories.back = pickOrKeep(locks, 'accessories', 'back', current.accessories.back, rng.chance(0.5) ? (rng.pick(genderPool.back) as BackAccessoryId) : 'none');
    next.accessories.backColor = pickOrKeep(locks, 'accessories', 'backColor', current.accessories.backColor, palette.colors.shoePrimary);

    next.accessories.hands = pickOrKeep(locks, 'accessories', 'hands', current.accessories.hands, rng.chance(0.48) ? (rng.pick(genderPool.hands) as HandAccessoryId) : 'none');
    next.accessories.handsColor = pickOrKeep(locks, 'accessories', 'handsColor', current.accessories.handsColor, next.body.gender === 'feminine' ? '#E9C46A' : palette.colors.bottomPrimary);

    next.accessories.facewear = pickOrKeep(locks, 'accessories', 'facewear', current.accessories.facewear, rng.chance(0.1) ? rng.pick<FacewearId>(['mask_surgical', 'bandana_mask', 'cyber_mask']) : 'none');
    next.accessories.facewearColor = pickOrKeep(locks, 'accessories', 'facewearColor', current.accessories.facewearColor, palette.colors.bottomPrimary);

    next.accessories.earrings = pickOrKeep(locks, 'accessories', 'earrings', current.accessories.earrings, rng.pick(genderPool.earrings) as EarringId);
    next.accessories.earringsColor = pickOrKeep(locks, 'accessories', 'earringsColor', current.accessories.earringsColor, '#E9C46A');

    next.accessories.belt = pickOrKeep(locks, 'accessories', 'belt', current.accessories.belt, rng.pick(genderPool.belt) as BeltStyleId);
    next.accessories.beltColor = pickOrKeep(locks, 'accessories', 'beltColor', current.accessories.beltColor, '#4A3123');
  }

  // 11. MakeHuman Asset Packs (hair, clothing, footwear, eyebrows, eyelashes)
  if (shouldUpdate('mhpacks')) {
    const rng = mhpacksRng;
    const femHair = ['hair/ponytail01', 'hair/long01', 'hair/bob01', 'hair/bob02', 'hair/braid01', 'hair/afro01'];
    const mascHair = ['hair/short01', 'hair/short02', 'hair/short03', 'hair/short04', 'hair/afro01'];
    const neutHair = [...femHair, ...mascHair];
    const hPool = next.body.gender === 'feminine' ? femHair : next.body.gender === 'masculine' ? mascHair : neutHair;
    next.mhpacks.hairId = pickOrKeep(locks, 'mhpacks', 'hairId', current.mhpacks.hairId, rng.pick(hPool));
    next.mhpacks.hairMaterialId = null;

    if (!isLocked(locks, 'outfit', 'mhpacks')) {
      const useSuit = rng.chance(0.45);
      if (useSuit) {
        const suits =
          next.body.gender === 'feminine'
            ? ['clothes/female_casualsuit01', 'clothes/female_casualsuit02', 'clothes/female_elegantsuit01', 'clothes/female_sportsuit01']
            : ['clothes/male_casualsuit01', 'clothes/male_casualsuit02', 'clothes/male_casualsuit03', 'clothes/male_elegantsuit01'];
        next.mhpacks.suitId = rng.pick(suits);
        next.mhpacks.topId = null;
        next.mhpacks.bottomId = null;
        next.mhpacks.dressId = null;
      } else {
        const tops =
          next.body.gender === 'feminine'
            ? ['clothes/toigo_camisole_top', 'clothes/toigo_bodice-style_top', 'clothes/toigo_basic_tucked_t-shirt', 'clothes/toigo_fisherman_sweater']
            : ['clothes/toigo_basic_tucked_t-shirt', 'clothes/namuhekam_male_polo_shirt', 'clothes/toigo_fisherman_sweater'];
        const bottoms =
          next.body.gender === 'feminine'
            ? ['clothes/frankyaye_mini_skirt_01', 'clothes/toigo_long_full_skirt', 'clothes/cortu_cargo_pants', 'clothes/cortu_jeans_shorts']
            : ['clothes/cortu_cargo_pants', 'clothes/cortu_jeans_shorts', 'clothes/rehmanpolanski_viking_pants'];
        next.mhpacks.suitId = null;
        next.mhpacks.dressId = null;
        next.mhpacks.topId = rng.pick(tops);
        next.mhpacks.bottomId = rng.pick(bottoms);
      }
      next.mhpacks.footwearId = rng.pick(['clothes/shoes01', 'clothes/shoes02', 'clothes/shoes03', 'clothes/shoes06']);
      next.mhpacks.eyebrowsId = rng.pick(['eyebrows/eyebrow001', 'eyebrows/eyebrow002', 'eyebrows/eyebrow003', 'eyebrows/eyebrow004', 'eyebrows/eyebrow005']);
      next.mhpacks.eyelashesId = next.body.gender === 'feminine' ? rng.pick(['eyelashes/eyelashes01', 'eyelashes/eyelashes02']) : 'eyelashes/eyelashes01';
    }
  } else if (shouldUpdate('hair') && !locks['mhpacks']) {
    next.mhpacks.hairId = LEGACY_HAIR_TO_MHPACK[next.hair.style] ?? next.mhpacks.hairId;
    next.mhpacks.hairMaterialId = null;
  }

  return enforceCompatibility(next);
}

/**
 * Applies art-style identity defaults cleanly for the active MakeHuman style.
 */
export function applyArtStyleIdentity(config: CharacterConfig, styleId: ArtStyleId): CharacterConfig {
  const next = structuredClone(config);
  next.artStyle = styleId;

  getStyleRules(styleId).applyIdentity(next, config.artStyle);

  return enforceCompatibility(next);
}

/**
 * Ensures component combinations remain visually clean (clamps numeric ranges, reconciles
 * overalls/dress conflicts, suppresses beard on feminine presentation).
 */
export function enforceCompatibility(config: CharacterConfig): CharacterConfig {
  const out = structuredClone(config);
  out.body.height = clampFinite(out.body.height, 0.72, 1.25, 1);
  out.body.weight = clampFinite(out.body.weight, 0.7, 1.35, 1);
  out.body.bodyFat = clampFinite(out.body.bodyFat, 0, 1, 0.25);
  out.body.neckLength = clampFinite(out.body.neckLength, 0.75, 1.4, 1);
  out.body.neckWidth = clampFinite(out.body.neckWidth, 0.75, 1.3, 1);
  out.body.neckDefinition = clampFinite(out.body.neckDefinition, 0, 1, 0.5);
  out.body.palmWidth = clampFinite(out.body.palmWidth, 0.82, 1.23, 1);
  out.body.fingerThickness = clampFinite(out.body.fingerThickness, 0.76, 1.24, 1);
  out.body.fingerLength = clampFinite(out.body.fingerLength, 0.78, 1.28, 1);
  out.rig.gripLeft = clampFinite(out.rig.gripLeft, 0, 1, 0);
  out.rig.gripRight = clampFinite(out.rig.gripRight, 0, 1, 0);
  out.body.headRatio = clampFinite(out.body.headRatio, 0.75, 1.45, 1);
  out.body.shoulderWidth = clampFinite(out.body.shoulderWidth, 0.75, 1.35, 1);
  out.body.hipWidth = clampFinite(out.body.hipWidth, 0.75, 1.35, 1);
  out.hair.sidePart = clampFinite(out.hair.sidePart, -1, 1, 0.35);
  out.hair.length = clampFinite(out.hair.length, 0.6, 1.4, 1);
  out.hair.volume = clampFinite(out.hair.volume, 0.7, 1.4, 1.05);
  out.hair.waveAmount = clampFinite(out.hair.waveAmount, 0, 1, 0);
  out.hair.curlAmount = clampFinite(out.hair.curlAmount, 0, 1, 0);
  out.hair.strandThickness = clampFinite(out.hair.strandThickness, 0.6, 1.5, 1);
  out.hair.strandDensity = clampFinite(out.hair.strandDensity, 0.6, 1.5, 1);
  out.hair.bangsLength = clampFinite(out.hair.bangsLength, 0, 1, 0.6);
  out.hair.bangsSweep = clampFinite(out.hair.bangsSweep, -1, 1, 0);
  out.hair.flyaways = clampFinite(out.hair.flyaways, 0, 1, 0);
  out.hair.gradient = clampFinite(out.hair.gradient, 0, 1, 0.35);
  out.hair.streakAmount = clampFinite(out.hair.streakAmount, 0, 1, 0);
  if (typeof out.hair.streakColor !== 'string') out.hair.streakColor = '#C98A4B';
  if (!HEAD_SHAPES.some(({ id }) => id === out.head.headShape)) out.head.headShape = 'oval';
  out.head.faceHeight = clampFinite(out.head.faceHeight, 0.86, 1.16, 1);
  out.head.foreheadWidth = clampFinite(out.head.foreheadWidth, 0.82, 1.20, 1);
  out.head.jawAngle = clampFinite(out.head.jawAngle, 0, 1, 0.5);
  out.head.chinWidth = clampFinite(out.head.chinWidth, 0.72, 1.26, 1);
  out.head.noseWidth = clampFinite(out.head.noseWidth, 0.72, 1.34, 1);
  out.head.noseProjection = clampFinite(out.head.noseProjection, 0.60, 1.45, 1);
  out.head.faceWidth = clampFinite(out.head.faceWidth, 0.8, 1.2, 1);
  out.head.jawWidth = clampFinite(out.head.jawWidth, 0.7, 1.25, 0.95);
  out.head.chinProjection = clampFinite(out.head.chinProjection, 0, 1, 0.5);
  out.head.noseBridge = clampFinite(out.head.noseBridge, 0, 1, 0.5);
  out.head.chinLength = clampFinite(out.head.chinLength, 0.75, 1.25, 1);
  out.head.cheekFullness = clampFinite(out.head.cheekFullness, 0, 1, 0.4);
  out.head.cheekbone = clampFinite(out.head.cheekbone, 0, 1, 0.45);
  out.head.faceDepth = clampFinite(out.head.faceDepth, 0.85, 1.15, 1);
  out.head.browProminence = clampFinite(out.head.browProminence, 0, 1, 0.45);
  out.head.eyeSocketDepth = clampFinite(out.head.eyeSocketDepth, 0, 1, 0.5);
  out.head.philtrum = clampFinite(out.head.philtrum, 0, 1, 0.45);
  out.head.noseSize = clampFinite(out.head.noseSize, 0.6, 1.4, 1);
  out.head.earSize = clampFinite(out.head.earSize, 0.6, 1.4, 1);
  out.head.earTilt = clampFinite(out.head.earTilt, -15, 15, 0);
  out.head.earForward = clampFinite(out.head.earForward, -1, 1, 0);
  out.face.freckles = clampFinite(out.face.freckles, 0, 1, 0);
  out.face.freckleDensity = clampFinite(out.face.freckleDensity, 0.4, 1.6, 1);
  out.face.scarIntensity = clampFinite(out.face.scarIntensity, 0, 1, 0.7);
  out.face.makeupIntensity = clampFinite(out.face.makeupIntensity, 0, 1, 0.7);
  out.eyes.eyeScale = clampFinite(out.eyes.eyeScale, 0.65, 1.4, 1);
  out.eyes.eyeSpacing = clampFinite(out.eyes.eyeSpacing, 0.75, 1.3, 1);
  out.eyes.eyeHeight = clampFinite(out.eyes.eyeHeight, -0.15, 0.15, 0);
  out.eyes.eyeRotation = clampFinite(out.eyes.eyeRotation, -20, 20, 0);
  out.eyes.irisSize = clampFinite(out.eyes.irisSize, 0.6, 1.4, 1);
  out.eyes.pupilSize = clampFinite(out.eyes.pupilSize, 0.6, 1.3, 1);
  out.eyes.eyeRoundness = clampFinite(out.eyes.eyeRoundness, 0.7, 1.3, 1);
  out.eyes.lashLength = clampFinite(out.eyes.lashLength, 0, 1, 0.45);
  out.eyes.blinkSpeed = clampFinite(out.eyes.blinkSpeed, 0.5, 2, 1);
  out.eyes.blinkAmount = clampFinite(out.eyes.blinkAmount, 0, 1, 0.9);
  out.eyes.eyebrowThickness = clampFinite(out.eyes.eyebrowThickness, 0.6, 1.5, 1);
  out.eyes.eyebrowArch = clampFinite(out.eyes.eyebrowArch, 0, 1, 0.45);
  out.eyes.eyebrowLength = clampFinite(out.eyes.eyebrowLength, 0.8, 1.2, 1);
  out.eyes.mouthScale = clampFinite(out.eyes.mouthScale, 0.65, 1.4, 1);
  out.eyes.mouthWidth = clampFinite(out.eyes.mouthWidth, 0.8, 1.2, 1);
  out.eyes.mouthHeight = clampFinite(out.eyes.mouthHeight, -0.15, 0.15, 0);
  out.eyes.lipFullness = clampFinite(out.eyes.lipFullness, 0, 1, 0.45);

  if (out.body.basewear !== 'none' && out.body.basewear !== 'athletic' && out.body.basewear !== 'shorts') {
    out.body.basewear = 'none';
  }
  if (typeof out.body.basewearColor !== 'string') out.body.basewearColor = '#363A42';
  if (typeof out.body.basewearTrimColor !== 'string') out.body.basewearTrimColor = '#8D939E';
  if (['star_cheek', 'glitter', 'star_eye', 'half_mask'].includes(out.face.makeup)) {
    out.face.makeup = 'none';
  }

  if (out.top.style === 'overall_top' && out.bottom.style === 'dress_skirt') {
    out.bottom.style = 'overalls';
  }
  if (out.body.gender === 'feminine') {
    out.face.facialHair = 'none';
  }
  if (out.artStyle === 'lowpolyres' && out.body.age === 'baby') {
    out.body.age = 'child';
  }

  out.mpfb2.ancestryAfrican = clampFinite(out.mpfb2.ancestryAfrican, 0, 1, 0.25);
  out.mpfb2.ancestryAsian = clampFinite(out.mpfb2.ancestryAsian, 0, 1, 0.2);
  out.mpfb2.ancestryCaucasian = clampFinite(out.mpfb2.ancestryCaucasian, 0, 1, 0.55);
  out.mpfb2.proportions = clampFinite(out.mpfb2.proportions, 0, 1, 0.58);
  out.mpfb2.breastCupSize = clampFinite(out.mpfb2.breastCupSize, 0, 1, 0.5);
  out.mpfb2.breastFirmness = clampFinite(out.mpfb2.breastFirmness, 0, 1, 0.55);
  out.mpfb2.asymmetry = clampFinite(out.mpfb2.asymmetry, 0, 1, 0.15);
  out.mpfb2.subdivisionLevel = out.mpfb2.subdivisionLevel === 0 ? 0 : 1;
  if (
    out.mpfb2.rigPreset !== 'default' &&
    out.mpfb2.rigPreset !== 'game_engine' &&
    out.mpfb2.rigPreset !== 'game_engine_with_breast' &&
    out.mpfb2.rigPreset !== 'mixamo'
  ) {
    out.mpfb2.rigPreset = 'default';
  }
  if (out.rig.externalRootMotion !== 'full' && out.rig.externalRootMotion !== 'in-place') {
    out.rig.externalRootMotion = 'in-place';
  }
  if (out.mhpacks && out.mhpacks.morphTargets) {
    const cleanedTargets: Record<string, number> = {};
    for (const [k, v] of Object.entries(out.mhpacks.morphTargets)) {
      if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > 1e-4) {
        cleanedTargets[k] = clampFinite(v, -1.5, 1.5, 0);
      }
    }
    out.mhpacks.morphTargets = cleanedTargets;
  }
  out.creature = normalizeCreatureParams(out.creature);
  if (out.creature.morphology !== 'humanoid' && out.assetCategory === 'human') {
    out.assetCategory = 'creature';
  }
  return out;
}

/** Clamps a numeric field and replaces NaN/Infinity with a safe default. */
function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return clamp(value, min, max);
}
