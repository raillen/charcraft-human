import { CharacterConfig } from '../../types/character';
import {
  computeCreatureGeometrySignature,
  computeCreatureHm08MorphSignature,
  computeCreatureTextureSignature,
} from '../creature/creatureConfig';

export interface SingleNumericSliderDiff {
  /** Dot-separated path, e.g. 'body.shoulderWidth', 'head.faceWidth', 'mpfb2.proportions', or 'mhpacks.morphTargets.<id>'. */
  path: string;
  prevValue: number;
  nextValue: number;
}

export interface ConfigChangeClassification {
  /** Only pose/animation/rig/IK/posture values changed — zero mesh or material work needed. */
  poseOnly: boolean;
  /** Only custom shader uniforms changed (lightIntensity, shadowSteps, dithering, etc.). */
  shaderUniformOnly: boolean;
  /** Only skin roughness changed (can mutate material.roughness directly). */
  skinRoughnessOnly: boolean;
  /** Only procedural skin appearance changed (skinColor, basewear, makeup/freckles) — no geometry or garment rebuild. */
  skinAppearanceOnly: boolean;
  /** Only hair primary color changed — tint hair material directly. */
  hairColorOnly: boolean;
  /** Only eye or eyebrow color changed — update eye/brow material directly. */
  eyeColorOnly: boolean;
  /** Only head/face/eye morph geometry changed (no torso/limb/outfit changes). */
  faceMorphOnly: boolean;
  /** Body geometry (morphs, proportions, scale, subdivision, deleted verts) changed. */
  bodyGeometryChanged: boolean;
  /** Whether MakeHuman body garments (top/bottom/footwear) need a garment clearance refit. */
  bodyGarmentsNeedRefit: boolean;
  /** Whether head-mounted MH pack items (hat/eyewear/facewear) are equipped and affected by face morphs. */
  headGarmentsAffected: boolean;
  /** If exactly ONE numeric morphable slider changed between prev and next, identifies it for GPU morph acceleration. */
  singleSliderDiff: SingleNumericSliderDiff | null;
}

const BODY_GEOMETRY_KEYS = [
  'gender',
  'age',
  'height',
  'weight',
  'musculature',
  'muscleDefinition',
  'bodyFat',
  'build',
  'headRatio',
  'torsoLength',
  'armLength',
  'legLength',
  'shoulderWidth',
  'shoulderSlope',
  'chestDepth',
  'bustVolume',
  'waistWidth',
  'abdomenVolume',
  'hipWidth',
  'gluteVolume',
  'thighThickness',
  'calfThickness',
  'armThickness',
  'neckLength',
  'neckWidth',
  'neckDefinition',
  'fingerLength',
  'palmWidth',
  'fingerThickness',
  'handSize',
  'footSize',
  'torsoShape',
] as const;

const BODY_SKIN_APPEARANCE_KEYS = [
  'skinColor',
  'basewear',
  'basewearColor',
  'basewearTrimColor',
] as const;

const HEAD_MORPH_KEYS = [
  'headShape',
  'faceWidth',
  'faceHeight',
  'faceDepth',
  'foreheadWidth',
  'jawWidth',
  'jawAngle',
  'chinWidth',
  'chinLength',
  'chinProjection',
  'cheekbone',
  'cheekFullness',
  'browProminence',
  'eyeSocketDepth',
  'philtrum',
  'noseSize',
  'noseWidth',
  'noseProjection',
  'noseBridge',
  'earStyle',
  'earSize',
  'earTilt',
  'earForward',
] as const;

const EYE_MORPH_KEYS = [
  'eyeScale',
  'eyeSpacing',
  'eyeHeight',
  'eyeRoundness',
  'mouthScale',
  'mouthWidth',
  'mouthHeight',
  'lipFullness',
  'expression',
  'mouthStyle',
] as const;

const EYE_NON_COLOR_NON_MORPH_KEYS = [
  'irisSize',
  'pupilSize',
  'eyeRotation',
  'lashLength',
  'eyebrowStyle',
  'eyebrowThickness',
  'eyebrowArch',
  'eyebrowLength',
  'eyeStyle',
  'lipColor',
] as const;

const MPFB2_GEOMETRY_KEYS = [
  'ancestryAfrican',
  'ancestryAsian',
  'ancestryCaucasian',
  'proportions',
  'breastCupSize',
  'breastFirmness',
  'subdivisionLevel',
  'rigPreset',
  'facialMorphExpressions',
  'asymmetry',
] as const;

const SHADER_REBUILD_KEYS = [
  'activeShader',
  'outlineEnabled',
  'outlineThickness',
  'outlineColor',
] as const;

const SHADER_UNIFORM_KEYS = [
  'lightIntensity',
  'shadowSteps',
  'saturation',
  'contrast',
  'dithering',
  'grain',
  'posterize',
  'specularStrength',
  'virtualResolution',
  'aoStrength',
  'ps1VertexSnap',
  'ps1AffineWarp',
  'ps1Jitter',
] as const;

function anyKeyChanged<T extends object>(a: T, b: T, keys: readonly (keyof T)[]): boolean {
  for (const k of keys) {
    if (a[k] !== b[k]) return true;
  }
  return false;
}

function shallowEqualRecord(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

/**
 * Strips pose-only (`posture`) and texture/appearance-only fields (`skinColor`,
 * `basewear*`) from `config.body` so geometry and garment signatures never
 * rebuild the mesh when only posture or skin color changes.
 */
export function buildBodyGeometrySignature(config: CharacterConfig): string {
  const b = config.body;
  return `${BODY_GEOMETRY_KEYS.map((k) => String(b[k])).join('|')}|${computeCreatureGeometrySignature(config.creature)}`;
}

/**
 * Builds a signature capturing only skin texture & material appearance fields.
 */
export function buildSkinAppearanceSignature(config: CharacterConfig): string {
  const b = config.body;
  const f = config.face;
  const m = config.materials;
  return [
    b.skinColor,
    b.basewear,
    b.basewearColor,
    b.basewearTrimColor,
    b.gender,
    config.eyes.lipFullness,
    config.eyes.lipColor,
    f.makeup,
    f.makeupColor,
    f.makeupIntensity,
    f.freckles,
    f.freckleDensity,
    f.scar,
    f.scarIntensity,
    f.facialHair,
    f.facialHairColor,
    f.technique,
    m.textureResolution,
    m.textureFilter,
    m.handPaintedShading,
    m.seamDetail,
    computeCreatureTextureSignature(config.creature),
  ].join('|');
}

/**
 * Builds a signature capturing only face/eye morphs that deform the head region
 * of the hm08 base mesh (above the neck).
 */
export function buildHm08FaceMorphSignature(config: CharacterConfig): string {
  const h = config.head;
  const e = config.eyes;
  return [
    ...HEAD_MORPH_KEYS.map((k) => String(h[k])),
    ...EYE_MORPH_KEYS.map((k) => String(e[k])),
    computeCreatureHm08MorphSignature(config.creature),
  ].join('|');
}

/**
 * Detects if exactly ONE numeric MPFB2/hm08 morphable slider changed between
 * `prev` and `next` (with all structural/outfit/shader fields identical).
 */
export function detectSingleNumericMorphSliderDiff(
  prev: CharacterConfig,
  next: CharacterConfig
): SingleNumericSliderDiff | null {
  if (
    prev.artStyle !== next.artStyle ||
    prev.rig.showBaseMesh !== next.rig.showBaseMesh ||
    prev.mpfb2.subdivisionLevel !== next.mpfb2.subdivisionLevel ||
    prev.mpfb2.rigPreset !== next.mpfb2.rigPreset ||
    prev.body.gender !== next.body.gender ||
    prev.body.age !== next.body.age ||
    prev.body.torsoShape !== next.body.torsoShape ||
    prev.head.headShape !== next.head.headShape ||
    prev.head.earStyle !== next.head.earStyle ||
    prev.eyes.expression !== next.eyes.expression ||
    prev.eyes.mouthStyle !== next.eyes.mouthStyle ||
    prev.mhpacks.enabled !== next.mhpacks.enabled ||
    computeCreatureGeometrySignature(prev.creature) !== computeCreatureGeometrySignature(next.creature)
  ) {
    return null;
  }

  let found: SingleNumericSliderDiff | null = null;
  const recordDiff = (path: string, a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (typeof a !== 'number' || typeof b !== 'number') return false;
    if (found !== null) return false;
    found = { path, prevValue: a, nextValue: b };
    return true;
  };

  for (const k of BODY_GEOMETRY_KEYS) {
    if (!recordDiff(`body.${k}`, prev.body[k], next.body[k])) return null;
  }
  for (const k of HEAD_MORPH_KEYS) {
    if (!recordDiff(`head.${k}`, prev.head[k], next.head[k])) return null;
  }
  for (const k of EYE_MORPH_KEYS) {
    if (!recordDiff(`eyes.${k}`, prev.eyes[k], next.eyes[k])) return null;
  }
  for (const k of MPFB2_GEOMETRY_KEYS) {
    if (!recordDiff(`mpfb2.${k}`, prev.mpfb2[k], next.mpfb2[k])) return null;
  }

  if (prev.mhpacks.enabled && next.mhpacks.enabled) {
    const prevT = prev.mhpacks.morphTargets;
    const nextT = next.mhpacks.morphTargets;
    const keys = new Set([...Object.keys(prevT), ...Object.keys(nextT)]);
    for (const k of keys) {
      const a = prevT[k] ?? 0;
      const b = nextT[k] ?? 0;
      if (Math.abs(a - b) <= 1e-6) continue;
      if (!recordDiff(`mhpacks.morphTargets.${k}`, a, b)) return null;
    }
  }

  return found;
}

/**
 * Classifies the exact difference between two CharacterConfigs so the viewport
 * engine and character builder can take the fastest safe update path instead of
 * triggering a full geometry + garment clearance rebuild.
 */
export function classifyConfigChange(
  prev: CharacterConfig | null,
  next: CharacterConfig
): ConfigChangeClassification {
  if (!prev) {
    return {
      poseOnly: false,
      shaderUniformOnly: false,
      skinRoughnessOnly: false,
      skinAppearanceOnly: false,
      hairColorOnly: false,
      eyeColorOnly: false,
      faceMorphOnly: false,
      bodyGeometryChanged: true,
      bodyGarmentsNeedRefit: true,
      headGarmentsAffected: true,
      singleSliderDiff: null,
    };
  }

  const styleOrStructuralChanged =
    prev.artStyle !== next.artStyle ||
    prev.rig.showBaseMesh !== next.rig.showBaseMesh ||
    prev.materials.polyDensity !== next.materials.polyDensity ||
    prev.materials.textureResolution !== next.materials.textureResolution ||
    prev.materials.textureFilter !== next.materials.textureFilter ||
    prev.materials.seamDetail !== next.materials.seamDetail ||
    prev.materials.handPaintedShading !== next.materials.handPaintedShading ||
    anyKeyChanged(prev.shader, next.shader, SHADER_REBUILD_KEYS);

  const shaderUniformChanged = anyKeyChanged(prev.shader, next.shader, SHADER_UNIFORM_KEYS);
  const skinRoughnessChanged = prev.materials.skinRoughness !== next.materials.skinRoughness;

  const bodyGeomChanged = anyKeyChanged(prev.body, next.body, BODY_GEOMETRY_KEYS);
  const bodySkinChanged = anyKeyChanged(prev.body, next.body, BODY_SKIN_APPEARANCE_KEYS);
  const faceAppearanceChanged = !shallowEqualRecord(
    prev.face as unknown as Record<string, unknown>,
    next.face as unknown as Record<string, unknown>
  );
  const headMorphChanged = anyKeyChanged(prev.head, next.head, HEAD_MORPH_KEYS);
  const eyeMorphChanged = anyKeyChanged(prev.eyes, next.eyes, EYE_MORPH_KEYS);
  const eyeColorChanged =
    prev.eyes.eyeColor !== next.eyes.eyeColor || prev.eyes.eyebrowColor !== next.eyes.eyebrowColor;
  const eyeOtherChanged = anyKeyChanged(prev.eyes, next.eyes, EYE_NON_COLOR_NON_MORPH_KEYS);
  const mpfb2GeomChanged = anyKeyChanged(prev.mpfb2, next.mpfb2, MPFB2_GEOMETRY_KEYS);

  const hairPrimaryColorChanged = prev.hair.primaryColor !== next.hair.primaryColor;
  const hairOtherChanged =
    prev.hair.style !== next.hair.style ||
    prev.hair.texture !== next.hair.texture ||
    prev.hair.bangs !== next.hair.bangs ||
    prev.hair.sidePart !== next.hair.sidePart ||
    prev.hair.length !== next.hair.length ||
    prev.hair.volume !== next.hair.volume ||
    prev.hair.waveAmount !== next.hair.waveAmount ||
    prev.hair.curlAmount !== next.hair.curlAmount ||
    prev.hair.strandThickness !== next.hair.strandThickness ||
    prev.hair.strandDensity !== next.hair.strandDensity ||
    prev.hair.bangsLength !== next.hair.bangsLength ||
    prev.hair.bangsSweep !== next.hair.bangsSweep ||
    prev.hair.flyaways !== next.hair.flyaways ||
    prev.hair.secondaryColor !== next.hair.secondaryColor ||
    prev.hair.highlights !== next.hair.highlights ||
    prev.hair.gradient !== next.hair.gradient ||
    prev.hair.streakColor !== next.hair.streakColor ||
    prev.hair.streakAmount !== next.hair.streakAmount;

  const wardrobeProceduralChanged =
    !shallowEqualRecord(
      prev.top as unknown as Record<string, unknown>,
      next.top as unknown as Record<string, unknown>
    ) ||
    !shallowEqualRecord(
      prev.bottom as unknown as Record<string, unknown>,
      next.bottom as unknown as Record<string, unknown>
    ) ||
    !shallowEqualRecord(
      prev.footwear as unknown as Record<string, unknown>,
      next.footwear as unknown as Record<string, unknown>
    ) ||
    !shallowEqualRecord(
      prev.accessories as unknown as Record<string, unknown>,
      next.accessories as unknown as Record<string, unknown>
    );

  const mhTargetsChanged = !shallowEqualRecord(
    prev.mhpacks.morphTargets,
    next.mhpacks.morphTargets
  );
  const mhWardrobeChanged =
    prev.mhpacks.enabled !== next.mhpacks.enabled ||
    prev.mhpacks.skinId !== next.mhpacks.skinId ||
    prev.mhpacks.proxyId !== next.mhpacks.proxyId ||
    prev.mhpacks.hairId !== next.mhpacks.hairId ||
    prev.mhpacks.hairMaterialId !== next.mhpacks.hairMaterialId ||
    prev.mhpacks.eyebrowsId !== next.mhpacks.eyebrowsId ||
    prev.mhpacks.eyebrowsMaterialId !== next.mhpacks.eyebrowsMaterialId ||
    prev.mhpacks.eyelashesId !== next.mhpacks.eyelashesId ||
    prev.mhpacks.eyelashesMaterialId !== next.mhpacks.eyelashesMaterialId ||
    prev.mhpacks.eyesId !== next.mhpacks.eyesId ||
    prev.mhpacks.eyesMaterialId !== next.mhpacks.eyesMaterialId ||
    prev.mhpacks.teethId !== next.mhpacks.teethId ||
    prev.mhpacks.teethMaterialId !== next.mhpacks.teethMaterialId ||
    prev.mhpacks.tongueId !== next.mhpacks.tongueId ||
    prev.mhpacks.tongueMaterialId !== next.mhpacks.tongueMaterialId ||
    prev.mhpacks.facialhairId !== next.mhpacks.facialhairId ||
    prev.mhpacks.facialhairMaterialId !== next.mhpacks.facialhairMaterialId ||
    prev.mhpacks.underwearId !== next.mhpacks.underwearId ||
    prev.mhpacks.underwearMaterialId !== next.mhpacks.underwearMaterialId ||
    prev.mhpacks.bottomId !== next.mhpacks.bottomId ||
    prev.mhpacks.bottomMaterialId !== next.mhpacks.bottomMaterialId ||
    prev.mhpacks.topId !== next.mhpacks.topId ||
    prev.mhpacks.topMaterialId !== next.mhpacks.topMaterialId ||
    prev.mhpacks.dressId !== next.mhpacks.dressId ||
    prev.mhpacks.dressMaterialId !== next.mhpacks.dressMaterialId ||
    prev.mhpacks.suitId !== next.mhpacks.suitId ||
    prev.mhpacks.suitMaterialId !== next.mhpacks.suitMaterialId ||
    prev.mhpacks.footwearId !== next.mhpacks.footwearId ||
    prev.mhpacks.footwearMaterialId !== next.mhpacks.footwearMaterialId ||
    prev.mhpacks.glovesId !== next.mhpacks.glovesId ||
    prev.mhpacks.glovesMaterialId !== next.mhpacks.glovesMaterialId ||
    prev.mhpacks.hatId !== next.mhpacks.hatId ||
    prev.mhpacks.hatMaterialId !== next.mhpacks.hatMaterialId ||
    prev.mhpacks.eyewearId !== next.mhpacks.eyewearId ||
    prev.mhpacks.eyewearMaterialId !== next.mhpacks.eyewearMaterialId ||
    prev.mhpacks.facewearId !== next.mhpacks.facewearId ||
    prev.mhpacks.facewearMaterialId !== next.mhpacks.facewearMaterialId ||
    JSON.stringify(prev.mhpacks.extraClothes ?? []) !== JSON.stringify(next.mhpacks.extraClothes ?? []) ||
    JSON.stringify(prev.mhpacks.accessories) !== JSON.stringify(next.mhpacks.accessories);

  const seedAffectsBody =
    prev.seed !== next.seed && (next.mpfb2.asymmetry > 0.02 || next.artStyle !== 'mpfb2');

  const creatureGeomChanged =
    computeCreatureGeometrySignature(prev.creature) !== computeCreatureGeometrySignature(next.creature);
  const creatureTexChanged =
    computeCreatureTextureSignature(prev.creature) !== computeCreatureTextureSignature(next.creature);

  const bodyGeometryChanged =
    styleOrStructuralChanged ||
    bodyGeomChanged ||
    mpfb2GeomChanged ||
    mhTargetsChanged ||
    creatureGeomChanged ||
    seedAffectsBody;

  const faceMorphChanged = headMorphChanged || eyeMorphChanged;

  const anyGeometryOrWardrobeChanged =
    bodyGeometryChanged ||
    faceMorphChanged ||
    eyeOtherChanged ||
    hairOtherChanged ||
    wardrobeProceduralChanged ||
    mhWardrobeChanged;

  const anyAppearanceChanged =
    skinRoughnessChanged ||
    bodySkinChanged ||
    faceAppearanceChanged ||
    creatureTexChanged ||
    hairPrimaryColorChanged ||
    eyeColorChanged;

  const poseOnly = !anyGeometryOrWardrobeChanged && !anyAppearanceChanged && !shaderUniformChanged;
  const shaderUniformOnly =
    shaderUniformChanged && !anyGeometryOrWardrobeChanged && !anyAppearanceChanged;
  const skinRoughnessOnly =
    skinRoughnessChanged &&
    !anyGeometryOrWardrobeChanged &&
    !bodySkinChanged &&
    !faceAppearanceChanged &&
    !creatureTexChanged &&
    !hairPrimaryColorChanged &&
    !eyeColorChanged &&
    !shaderUniformChanged;
  const skinAppearanceOnly =
    (bodySkinChanged || faceAppearanceChanged || creatureTexChanged) &&
    !anyGeometryOrWardrobeChanged &&
    !hairPrimaryColorChanged &&
    !eyeColorChanged;
  const hairColorOnly =
    hairPrimaryColorChanged &&
    !anyGeometryOrWardrobeChanged &&
    !bodySkinChanged &&
    !faceAppearanceChanged &&
    !creatureTexChanged &&
    !skinRoughnessChanged &&
    !eyeColorChanged;
  const eyeColorOnly =
    eyeColorChanged &&
    !anyGeometryOrWardrobeChanged &&
    !bodySkinChanged &&
    !faceAppearanceChanged &&
    !creatureTexChanged &&
    !skinRoughnessChanged &&
    !hairPrimaryColorChanged;

  const faceMorphOnly =
    faceMorphChanged &&
    !bodyGeometryChanged &&
    !wardrobeProceduralChanged &&
    !mhWardrobeChanged &&
    !hairOtherChanged &&
    !eyeOtherChanged &&
    !bodySkinChanged &&
    !faceAppearanceChanged &&
    !creatureTexChanged &&
    !skinRoughnessChanged;

  const headGarmentsAffected = Boolean(
    next.mhpacks.enabled &&
      (next.mhpacks.hatId || next.mhpacks.eyewearId || next.mhpacks.facewearId)
  );

  // Body garments (top, bottom, dress, suit, underwear, footwear, gloves) do NOT
  // depend on head/face morphs — only on body geometry or garment selection.
  const bodyGarmentsNeedRefit =
    bodyGeometryChanged ||
    mhWardrobeChanged ||
    wardrobeProceduralChanged;

  const singleSliderDiff =
    !styleOrStructuralChanged &&
    !wardrobeProceduralChanged &&
    !mhWardrobeChanged &&
    !bodySkinChanged &&
    !faceAppearanceChanged &&
    !creatureTexChanged &&
    !skinRoughnessChanged &&
    !hairPrimaryColorChanged &&
    !hairOtherChanged &&
    !eyeColorChanged &&
    !eyeOtherChanged &&
    !shaderUniformChanged
      ? detectSingleNumericMorphSliderDiff(prev, next)
      : null;

  return {
    poseOnly,
    shaderUniformOnly,
    skinRoughnessOnly,
    skinAppearanceOnly,
    hairColorOnly,
    eyeColorOnly,
    faceMorphOnly,
    bodyGeometryChanged,
    bodyGarmentsNeedRefit,
    headGarmentsAffected,
    singleSliderDiff,
  };
}
