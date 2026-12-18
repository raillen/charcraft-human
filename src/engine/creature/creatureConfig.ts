import {
  CreatureEarStyle,
  CreatureHornStyle,
  CreatureLegType,
  CreatureMorphology,
  CreatureParams,
  CreaturePupilShape,
  CreatureSkinPattern,
  CreatureTailType,
} from '../../types/character';

export const DEFAULT_CREATURE_PARAMS: CreatureParams = {
  morphology: 'humanoid',
  legType: 'human',
  tailType: 'none',
  tailLength: 1.0,
  tailThickness: 1.0,
  tailCoil: 0.58,
  finScale: 1.0,
  snoutLength: 0,
  snoutWidth: 1.0,
  fangSize: 0,
  hornStyle: 'none',
  hornSize: 1.0,
  hornColor: '#3B2F2A',
  beastEarStyle: 'human',
  pupilShape: 'round',
  skinPattern: 'none',
  skinPatternColor: '#2E5A4F',
  skinPatternIntensity: 0,
};

export const VALID_CREATURE_MORPHOLOGIES: readonly CreatureMorphology[] = [
  'humanoid',
  'minotaur',
  'faun',
  'werewolf',
  'naga',
  'mermaid',
];
export const VALID_CREATURE_LEGS: readonly CreatureLegType[] = [
  'human',
  'digitigrade',
  'hoofed',
  'pawed',
];
export const VALID_CREATURE_TAILS: readonly CreatureTailType[] = [
  'none',
  'bovine',
  'lupine',
  'serpent',
  'mermaid',
];
export const VALID_CREATURE_HORNS: readonly CreatureHornStyle[] = [
  'none',
  'bull',
  'ram',
  'devil',
  'stag',
  'crest',
];
export const VALID_CREATURE_EARS: readonly CreatureEarStyle[] = [
  'human',
  'pointed_elf',
  'lupine',
  'feline',
  'bovine',
  'fin',
];
export const VALID_CREATURE_PUPILS: readonly CreaturePupilShape[] = [
  'round',
  'slit_vertical',
  'goat_horizontal',
  'glow',
];
export const VALID_CREATURE_PATTERNS: readonly CreatureSkinPattern[] = [
  'none',
  'scales',
  'fur',
  'stripes',
  'spots',
  'chitin',
];

export function normalizeCreatureParams(c?: Partial<CreatureParams> | null): CreatureParams {
  if (!c) return { ...DEFAULT_CREATURE_PARAMS };
  return {
    morphology: VALID_CREATURE_MORPHOLOGIES.includes(c.morphology as CreatureMorphology)
      ? (c.morphology as CreatureMorphology)
      : DEFAULT_CREATURE_PARAMS.morphology,
    legType: VALID_CREATURE_LEGS.includes(c.legType as CreatureLegType)
      ? (c.legType as CreatureLegType)
      : DEFAULT_CREATURE_PARAMS.legType,
    tailType: VALID_CREATURE_TAILS.includes(c.tailType as CreatureTailType)
      ? (c.tailType as CreatureTailType)
      : DEFAULT_CREATURE_PARAMS.tailType,
    tailLength: clampNum(c.tailLength, 0.6, 1.6, DEFAULT_CREATURE_PARAMS.tailLength),
    tailThickness: clampNum(c.tailThickness, 0.6, 1.5, DEFAULT_CREATURE_PARAMS.tailThickness),
    tailCoil: clampNum(c.tailCoil, 0, 1, DEFAULT_CREATURE_PARAMS.tailCoil),
    finScale: clampNum(c.finScale, 0, 1.4, DEFAULT_CREATURE_PARAMS.finScale),
    snoutLength: clampNum(c.snoutLength, 0, 1, DEFAULT_CREATURE_PARAMS.snoutLength),
    snoutWidth: clampNum(c.snoutWidth, 0.7, 1.35, DEFAULT_CREATURE_PARAMS.snoutWidth),
    fangSize: clampNum(c.fangSize, 0, 1, DEFAULT_CREATURE_PARAMS.fangSize),
    hornStyle: VALID_CREATURE_HORNS.includes(c.hornStyle as CreatureHornStyle)
      ? (c.hornStyle as CreatureHornStyle)
      : DEFAULT_CREATURE_PARAMS.hornStyle,
    hornSize: clampNum(c.hornSize, 0.5, 1.6, DEFAULT_CREATURE_PARAMS.hornSize),
    hornColor:
      typeof c.hornColor === 'string' && c.hornColor.trim()
        ? c.hornColor
        : DEFAULT_CREATURE_PARAMS.hornColor,
    beastEarStyle: VALID_CREATURE_EARS.includes(c.beastEarStyle as CreatureEarStyle)
      ? (c.beastEarStyle as CreatureEarStyle)
      : DEFAULT_CREATURE_PARAMS.beastEarStyle,
    pupilShape: VALID_CREATURE_PUPILS.includes(c.pupilShape as CreaturePupilShape)
      ? (c.pupilShape as CreaturePupilShape)
      : DEFAULT_CREATURE_PARAMS.pupilShape,
    skinPattern: VALID_CREATURE_PATTERNS.includes(c.skinPattern as CreatureSkinPattern)
      ? (c.skinPattern as CreatureSkinPattern)
      : DEFAULT_CREATURE_PARAMS.skinPattern,
    skinPatternColor:
      typeof c.skinPatternColor === 'string' && c.skinPatternColor.trim()
        ? c.skinPatternColor
        : DEFAULT_CREATURE_PARAMS.skinPatternColor,
    skinPatternIntensity: clampNum(
      c.skinPatternIntensity,
      0,
      1,
      DEFAULT_CREATURE_PARAMS.skinPatternIntensity
    ),
  };
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function isLevel2ContinuousBody(creature?: CreatureParams | null): boolean {
  if (!creature) return false;
  return (
    creature.morphology === 'naga' ||
    creature.morphology === 'mermaid' ||
    creature.tailType === 'serpent' ||
    creature.tailType === 'mermaid'
  );
}

export function isLevel2Serpent(creature?: CreatureParams | null): boolean {
  if (!creature) return false;
  return creature.morphology === 'naga' || creature.tailType === 'serpent';
}

export function isLevel2Mermaid(creature?: CreatureParams | null): boolean {
  if (!creature) return false;
  return creature.morphology === 'mermaid' || creature.tailType === 'mermaid';
}

export function isLevel1BestialBiped(creature?: CreatureParams | null): boolean {
  if (!creature || isLevel2ContinuousBody(creature)) return false;
  return (
    creature.legType !== 'human' ||
    creature.tailType === 'bovine' ||
    creature.tailType === 'lupine' ||
    creature.morphology === 'minotaur' ||
    creature.morphology === 'faun' ||
    creature.morphology === 'werewolf'
  );
}

export function hasCustomCreatureHm08Deform(creature?: CreatureParams | null): boolean {
  if (!creature) return false;
  return (
    creature.morphology !== 'humanoid' ||
    creature.legType !== 'human' ||
    creature.snoutLength > 0.01 ||
    Math.abs(creature.snoutWidth - 1) > 0.01 ||
    creature.fangSize > 0.01 ||
    creature.beastEarStyle !== 'human'
  );
}

/** Suppresses pants, skirts, underwear, dresses and full-body suits when Level 2 continuous body replaces pelvis/legs. */
export function shouldSuppressBottomWardrobe(creature?: CreatureParams | null): boolean {
  return isLevel2ContinuousBody(creature);
}

/** Suppresses footwear when lower body is Level 2 or equipped with animal hooves / beast paws. */
export function shouldSuppressFootwearWardrobe(creature?: CreatureParams | null): boolean {
  if (!creature) return false;
  return (
    isLevel2ContinuousBody(creature) ||
    creature.legType === 'hoofed' ||
    creature.legType === 'pawed'
  );
}

export function shouldSuppressWardrobeSlot(
  slot: string,
  creature?: CreatureParams | null
): boolean {
  if (!creature) return false;
  if (
    shouldSuppressBottomWardrobe(creature) &&
    (slot === 'bottom' || slot === 'underwear' || slot === 'dress' || slot === 'suit')
  ) {
    return true;
  }
  if (shouldSuppressFootwearWardrobe(creature) && slot === 'footwear') {
    return true;
  }
  return false;
}

export function computeCreatureGeometrySignature(creature?: CreatureParams | null): string {
  const c = normalizeCreatureParams(creature);
  return [
    c.morphology,
    c.legType,
    c.tailType,
    c.tailLength.toFixed(2),
    c.tailThickness.toFixed(2),
    c.tailCoil.toFixed(2),
    c.finScale.toFixed(2),
    c.snoutLength.toFixed(2),
    c.snoutWidth.toFixed(2),
    c.fangSize.toFixed(2),
    c.hornStyle,
    c.hornSize.toFixed(2),
    c.hornColor,
    c.beastEarStyle,
    c.pupilShape,
  ].join('|');
}

export function computeCreatureHm08MorphSignature(creature?: CreatureParams | null): string {
  const c = normalizeCreatureParams(creature);
  return [
    c.morphology,
    c.legType,
    c.tailType,
    c.snoutLength.toFixed(3),
    c.snoutWidth.toFixed(3),
    c.fangSize.toFixed(3),
    c.beastEarStyle,
  ].join('|');
}

export function computeCreatureTextureSignature(creature?: CreatureParams | null): string {
  const c = normalizeCreatureParams(creature);
  return [
    c.skinPattern,
    c.skinPatternColor,
    c.skinPatternIntensity.toFixed(2),
    c.morphology,
  ].join('|');
}

/**
 * Resolves a cohesive default CreatureParams patch when the user selects a
 * creature morphology archetype from the Body/Creature selector.
 */
export function resolveCreaturePresetPatch(
  morphology: CreatureMorphology
): Partial<CreatureParams> {
  switch (morphology) {
    case 'minotaur':
      return {
        morphology: 'minotaur',
        legType: 'hoofed',
        tailType: 'bovine',
        tailLength: 1.0,
        tailThickness: 1.05,
        snoutLength: 0.72,
        snoutWidth: 1.24,
        fangSize: 0.35,
        hornStyle: 'bull',
        hornSize: 1.28,
        hornColor: '#D6C8B4',
        beastEarStyle: 'bovine',
        pupilShape: 'goat_horizontal',
        skinPattern: 'fur',
        skinPatternColor: '#3D2618',
        skinPatternIntensity: 0.48,
      };
    case 'faun':
      return {
        morphology: 'faun',
        legType: 'hoofed',
        tailType: 'bovine',
        tailLength: 0.65,
        tailThickness: 0.85,
        snoutLength: 0.14,
        snoutWidth: 0.96,
        fangSize: 0,
        hornStyle: 'ram',
        hornSize: 1.05,
        hornColor: '#5B4636',
        beastEarStyle: 'pointed_elf',
        pupilShape: 'goat_horizontal',
        skinPattern: 'fur',
        skinPatternColor: '#6B472B',
        skinPatternIntensity: 0.32,
      };
    case 'werewolf':
      return {
        morphology: 'werewolf',
        legType: 'pawed',
        tailType: 'lupine',
        tailLength: 1.15,
        tailThickness: 1.12,
        snoutLength: 0.88,
        snoutWidth: 1.04,
        fangSize: 0.78,
        hornStyle: 'none',
        hornSize: 1.0,
        beastEarStyle: 'lupine',
        pupilShape: 'slit_vertical',
        skinPattern: 'fur',
        skinPatternColor: '#2B303A',
        skinPatternIntensity: 0.62,
      };
    case 'naga':
      return {
        morphology: 'naga',
        legType: 'human',
        tailType: 'serpent',
        tailLength: 1.2,
        tailThickness: 1.08,
        tailCoil: 0.62,
        snoutLength: 0.28,
        snoutWidth: 0.92,
        fangSize: 0.45,
        hornStyle: 'crest',
        hornSize: 1.0,
        hornColor: '#1F5C4B',
        beastEarStyle: 'fin',
        pupilShape: 'slit_vertical',
        skinPattern: 'scales',
        skinPatternColor: '#1B4D3E',
        skinPatternIntensity: 0.82,
      };
    case 'mermaid':
      return {
        morphology: 'mermaid',
        legType: 'human',
        tailType: 'mermaid',
        tailLength: 1.12,
        tailThickness: 1.0,
        finScale: 1.12,
        snoutLength: 0,
        snoutWidth: 1.0,
        fangSize: 0,
        hornStyle: 'none',
        beastEarStyle: 'fin',
        pupilShape: 'round',
        skinPattern: 'scales',
        skinPatternColor: '#1D7C8C',
        skinPatternIntensity: 0.72,
      };
    default:
      return { ...DEFAULT_CREATURE_PARAMS };
  }
}
