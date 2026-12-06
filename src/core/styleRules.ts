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

export const HIGH_POLY_RULES: StyleRules = {
  id: 'highpoly',
  baseMeshPreview: true,
  restoreHiResOnLeaveRetro: true,
  blocky: false,
  showWardrobe: true,
  poseCollision: true,
  headShapePool: (gender) =>
    gender === 'feminine'
      ? ['oval', 'heart', 'round', 'diamond', 'oblong']
      : gender === 'masculine'
      ? ['oval', 'square', 'diamond', 'rectangle', 'triangle', 'oblong']
      : ['oval', 'round', 'square', 'diamond', 'heart', 'oblong', 'rectangle', 'triangle'],
  eyeStylePool: (gender) =>
    gender === 'feminine'
      ? ['expressive', 'anime', 'large_cartoon']
      : ['expressive', 'determined', 'minimal', 'half_closed', 'large_cartoon'],
  eyebrowStylePool: (gender) =>
    gender === 'feminine' ? ['arched', 'natural', 'thin'] : ['natural', 'thick', 'angry', 'arched'],
  applyIdentity: (next, previousStyle) => {
    next.materials.textureResolution = 512;
    next.materials.textureFilter = 'linear';
    next.materials.polyDensity = 1.25;
    next.materials.handPaintedShading = 0.62;
    if (next.shader.activeShader === 'standard' && previousStyle === 'voxel') {
      next.shader.activeShader = 'hand_painted';
    }
    next.shader.aoStrength = 0.48;
    if (next.eyes.eyeStyle === 'pixel') next.eyes.eyeStyle = 'expressive';
    if (next.eyes.eyebrowStyle === 'pixel') next.eyes.eyebrowStyle = 'natural';
  },
};

export const VOXEL_RULES: StyleRules = {
  id: 'voxel',
  baseMeshPreview: false,
  restoreHiResOnLeaveRetro: false,
  blocky: true,
  showWardrobe: true,
  poseCollision: true,
  headShapePool: () => ['blocky', 'square'],
  eyeStylePool: () => ['pixel', 'minimal', 'expressive'],
  eyebrowStylePool: () => ['pixel'],
  applyIdentity: (next) => {
    next.materials.textureResolution = 64;
    next.materials.textureFilter = 'nearest';
    next.materials.polyDensity = 0.85;
    next.shader.activeShader = 'standard';
    next.shader.ps1VertexSnap = 0;
    next.shader.ps1AffineWarp = 0;
    next.shader.dithering = 0;
    next.shader.posterize = 0;
    next.shader.outlineEnabled = false;
    next.eyes.eyeStyle = 'pixel';
    next.eyes.eyebrowStyle = 'pixel';
  },
};

export const MAKEHUMAN_RULES: StyleRules = {
  id: 'makehuman',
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
    if (next.eyes.eyeStyle === 'pixel') next.eyes.eyeStyle = 'expressive';
    if (next.eyes.eyebrowStyle === 'pixel') next.eyes.eyebrowStyle = 'natural';
  },
};

const STYLE_RULES: Record<ArtStyleId, StyleRules> = {
  highpoly: HIGH_POLY_RULES,
  voxel: VOXEL_RULES,
  makehuman: MAKEHUMAN_RULES,
};

export function getStyleRules(id: ArtStyleId): StyleRules {
  return STYLE_RULES[id];
}
