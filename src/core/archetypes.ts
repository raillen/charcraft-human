import { TorsoShape } from '../types/character';

/**
 * Silhouette archetypes correlate body parameters so random characters read as
 * distinct body types instead of independent slider noise.
 */
export type SilhouetteArchetype = 'heroic' | 'slender' | 'stocky' | 'youthful' | 'elder';

export type AgeBias = 'youthful' | 'adult' | 'elder';

export interface ArchetypeProfile {
  height: number;
  weight: number;
  musculature: number;
  build: number;
  shoulder: number;
  hip: number;
  limb: number;
  head: number;
  ageBias: AgeBias;
  torsos: readonly TorsoShape[];
  postures: readonly ('upright' | 'heroic' | 'relaxed' | 'slouched')[];
}

export const ARCHETYPE_POOL: readonly SilhouetteArchetype[] = [
  'heroic',
  'slender',
  'stocky',
  'youthful',
  'elder',
  'heroic',
  'slender',
];

export const ARCHETYPE_LABELS: Record<SilhouetteArchetype, string> = {
  heroic: 'Heroico',
  slender: 'Esguio',
  stocky: 'Robusto',
  youthful: 'Jovem',
  elder: 'Idoso',
};

export const ARCHETYPE_PROFILES: Record<SilhouetteArchetype, ArchetypeProfile> = {
  heroic: {
    height: 0.05,
    weight: 0.05,
    musculature: 0.14,
    build: 0.08,
    shoulder: 0.08,
    hip: 0,
    limb: 0.02,
    head: -0.01,
    ageBias: 'adult',
    torsos: ['athletic', 'broad', 'balanced'],
    postures: ['heroic', 'upright', 'heroic'],
  },
  slender: {
    height: 0.02,
    weight: -0.12,
    musculature: -0.1,
    build: -0.14,
    shoulder: -0.06,
    hip: -0.02,
    limb: 0.05,
    head: 0.02,
    ageBias: 'adult',
    torsos: ['compact', 'balanced', 'pear'],
    postures: ['upright', 'relaxed', 'upright'],
  },
  stocky: {
    height: -0.04,
    weight: 0.14,
    musculature: 0.02,
    build: 0.18,
    shoulder: 0.03,
    hip: 0.05,
    limb: -0.03,
    head: 0.01,
    ageBias: 'adult',
    torsos: ['broad', 'compact', 'balanced'],
    postures: ['relaxed', 'upright', 'relaxed'],
  },
  youthful: {
    height: -0.05,
    weight: -0.04,
    musculature: -0.06,
    build: -0.04,
    shoulder: -0.02,
    hip: 0,
    limb: -0.01,
    head: 0.05,
    ageBias: 'youthful',
    torsos: ['balanced', 'compact'],
    postures: ['upright', 'relaxed', 'upright'],
  },
  elder: {
    height: -0.03,
    weight: 0.02,
    musculature: -0.1,
    build: -0.02,
    shoulder: -0.03,
    hip: 0.01,
    limb: -0.02,
    head: 0.02,
    ageBias: 'elder',
    torsos: ['balanced', 'pear', 'compact'],
    postures: ['slouched', 'relaxed', 'upright'],
  },
};

/**
 * Outfit themes keep the dominant/secondary/accent colors coherent by choosing
 * from a curated subset of the existing palettes.
 */
export type OutfitThemeId = 'adventure' | 'urban' | 'cozy' | 'arcade' | 'ranger';

export interface OutfitTheme {
  id: OutfitThemeId;
  label: string;
  paletteIds: readonly string[];
}

export const OUTFIT_THEMES: readonly OutfitTheme[] = [
  { id: 'adventure', label: 'Aventura', paletteIds: ['indie_adventure', 'forest_ranger'] },
  { id: 'urban', label: 'Urbano', paletteIds: ['urban_street', 'cyber_studio'] },
  { id: 'cozy', label: 'Cozy', paletteIds: ['pastel_cozy', 'indie_adventure'] },
  { id: 'arcade', label: 'Arcade', paletteIds: ['retro_arcade', 'cyber_studio'] },
  { id: 'ranger', label: 'Guardião', paletteIds: ['forest_ranger', 'pastel_cozy'] },
];

export const THEME_POOL: readonly OutfitTheme[] = OUTFIT_THEMES;

/** True when the profile's torso options are valid catalog shapes. */
export function isValidArchetypeShape(shape: string): shape is TorsoShape {
  return ['balanced', 'athletic', 'pear', 'broad', 'compact'].includes(shape);
}
