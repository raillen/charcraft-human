import {
  ArtStyleId,
  CharacterConfig,
  EyebrowStyle,
  EyeStyle,
  GenderPresentation,
  HeadShape,
} from '../types/character';

/**
 * Per-style rules that live in core so the randomizer and config updates can
 * consult them without depending on the engine. Engine-side behavior (rig,
 * metrics, landmarks, mesh backends) lives in `engine/styles` StyleModules.
 *
 * Each art style is a self-contained "style pack": its own randomness pools,
 * identity defaults and capabilities. Shared semantic params (gender, age,
 * height, weight, musculature, bodyFat) stay common across styles so presets,
 * locks and history remain coherent.
 */
export interface StyleRules {
  readonly id: ArtStyleId;
  /** Whether the inspector "base mesh" preview toggle applies to this style. */
  readonly baseMeshPreview: boolean;
  /** Leaving a retro shader restores hi-res linear textures on this style. */
  readonly restoreHiResOnLeaveRetro: boolean;
  /** Blocky/cubic geometry variant (voxel). Shared builders query this, never artStyle. */
  readonly blocky: boolean;
  /** Shared wardrobe/accessories are built for this style (makehuman: off for now). */
  readonly showWardrobe: boolean;
  /** Intersection solver applies to this style's rig/anatomy (off when mesh metrics differ). */
  readonly poseCollision: boolean;
  headShapePool(gender: GenderPresentation): HeadShape[];
  eyeStylePool(gender: GenderPresentation): EyeStyle[];
  eyebrowStylePool(gender: GenderPresentation): EyebrowStyle[];
  /** Mutates `next` (already cloned, artStyle already set) with identity defaults. */
  applyIdentity(next: CharacterConfig, previousStyle: ArtStyleId): void;
}

export const MPFB2_RULES: StyleRules = {
  id: 'mpfb2',
  baseMeshPreview: true,
  restoreHiResOnLeaveRetro: true,
  blocky: false,
  showWardrobe: false,
  poseCollision: false,
  headShapePool: () => ['oval', 'round', 'square', 'diamond', 'heart', 'rectangle', 'triangle'],
  eyeStylePool: () => ['expressive', 'minimal', 'determined'],
  eyebrowStylePool: (gender) =>
    gender === 'feminine' ? ['arched', 'natural', 'thin'] : ['natural', 'thick', 'arched'],
  applyIdentity: (next) => {
    next.materials.textureResolution = 1024;
    next.materials.textureFilter = 'linear';
    next.materials.polyDensity = 1.0;
    next.shader.activeShader = 'standard';
    next.shader.aoStrength = 0.5;
    if (next.eyes.eyeStyle === 'pixel') next.eyes.eyeStyle = 'expressive';
    if (next.eyes.eyebrowStyle === 'pixel') next.eyes.eyebrowStyle = 'natural';
  },
};

export const LOWPOLYRES_RULES: StyleRules = {
  id: 'lowpolyres',
  baseMeshPreview: true,
  restoreHiResOnLeaveRetro: true,
  blocky: false,
  showWardrobe: false,
  poseCollision: false,
  headShapePool: () => ['oval'],
  eyeStylePool: () => ['expressive', 'minimal', 'determined'],
  eyebrowStylePool: (gender) =>
    gender === 'feminine' ? ['arched', 'natural', 'thin'] : ['natural', 'thick', 'arched'],
  applyIdentity: (next) => {
    next.materials.textureResolution = 512;
    next.materials.textureFilter = 'linear';
    next.materials.polyDensity = 1.0;
    next.shader.activeShader = 'standard';
    next.shader.aoStrength = 0.5;
    if (next.body.age === 'baby') next.body.age = 'child';
    if (next.eyes.eyeStyle === 'pixel') next.eyes.eyeStyle = 'expressive';
    if (next.eyes.eyebrowStyle === 'pixel') next.eyes.eyebrowStyle = 'natural';
  },
};

const STYLE_RULES: Record<ArtStyleId, StyleRules> = {
  mpfb2: MPFB2_RULES,
  lowpolyres: LOWPOLYRES_RULES,
};

export function getStyleRules(id: ArtStyleId): StyleRules {
  return STYLE_RULES[id];
}
