import {
  BoneWeightGroupId,
  BoneWeightOverrides,
  CharacterConfig,
  CharacterPreset,
  LocksMap,
  MhPacksAccessorySelection,
  MhPacksParams,
  ShortcutMap,
  ViewportSettings,
} from '../types/character';
import {
  ART_STYLES,
  ASSET_CATEGORIES,
  DEFAULT_CHARACTER_CONFIG,
  DEFAULT_CUSTOM_JOINTS,
  DEFAULT_MHPACKS_PARAMS,
  DEFAULT_SHORTCUTS,
  DEFAULT_VIEWPORT_SETTINGS,
  HAIR_TEXTURE_CONTROLS,
} from './catalog';
import { enforceCompatibility } from './prng';
import { isValidAnimationId } from '../engine/animation/procedural/catalog';

/**
 * Deserialization boundary for character data.
 *
 * Everything that comes from disk, clipboard or a file input is untrusted.
 * These helpers deep-merge against the canonical defaults, validate the shape
 * of each section and clamp numeric values, so a partial or corrupt payload
 * can never produce `undefined` inside the renderer.
 */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? value : null;
}

function mergeSection<T extends object>(defaults: T, value: unknown): T {
  return sanitizeAgainstDefaults(defaults, value);
}

/**
 * Recursively keeps only the keys that exist in the canonical defaults,
 * replacing non-finite numbers, wrong primitive types and missing sections with
 * the default value. This makes a corrupt JSON payload harmless.
 */
function sanitizeAgainstDefaults<T>(defaults: T, candidate: unknown): T {
  if (Array.isArray(defaults)) {
    return (Array.isArray(candidate) ? candidate : defaults) as T;
  }

  if (isPlainObject(defaults)) {
    const source = isPlainObject(candidate) ? candidate : {};
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(defaults)) {
      result[key] = sanitizeAgainstDefaults(
        (defaults as Record<string, unknown>)[key],
        source[key]
      );
    }
    return result as T;
  }

  if (typeof defaults === 'number') {
    return (typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : defaults) as T;
  }
  if (typeof defaults === 'boolean') {
    return (typeof candidate === 'boolean' ? candidate : defaults) as T;
  }
  if (typeof defaults === 'string') {
    return (typeof candidate === 'string' && candidate.length > 0 ? candidate : defaults) as T;
  }
  return candidate === undefined ? defaults : (candidate as T);
}

function resolveArtStyle(value: unknown): CharacterConfig['artStyle'] {
  if (value === 'mpfb2') return 'mpfb2';
  if (value === 'lowpolyres' || value === 'makehuman') return 'lowpolyres';
  return DEFAULT_CHARACTER_CONFIG.artStyle;
}

function resolveAssetCategory(value: unknown): CharacterConfig['assetCategory'] {
  return ASSET_CATEGORIES.some((category) => category.id === value)
    ? (value as CharacterConfig['assetCategory'])
    : DEFAULT_CHARACTER_CONFIG.assetCategory;
}

function sanitizeNullableString(candidate: unknown, fallback: string | null): string | null {
  if (candidate === null) return null;
  if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate;
  return fallback;
}

function sanitizeSelectionList(candidate: unknown): MhPacksAccessorySelection[] {
  const out: MhPacksAccessorySelection[] = [];
  if (!Array.isArray(candidate)) return out;
  for (const entry of candidate) {
    const rec = asRecord(entry);
    if (rec && typeof rec.id === 'string' && rec.id.trim()) {
      out.push({
        id: rec.id,
        materialId: typeof rec.materialId === 'string' && rec.materialId.trim() ? rec.materialId : null,
      });
    }
  }
  return out;
}

function sanitizeMhPacks(candidate: unknown): MhPacksParams {
  const src = asRecord(candidate);
  const d = DEFAULT_MHPACKS_PARAMS;
  if (!src) {
    return {
      ...d,
      accessories: [...d.accessories],
      extraClothes: [...(d.extraClothes ?? [])],
      morphTargets: { ...d.morphTargets },
    };
  }
  const accessories = sanitizeSelectionList(src.accessories);
  const extraClothes = sanitizeSelectionList(src.extraClothes);
  const morphTargets: Record<string, number> = {};
  if (isPlainObject(src.morphTargets)) {
    for (const [k, v] of Object.entries(src.morphTargets)) {
      if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > 1e-4) {
        morphTargets[k] = Math.max(-1.5, Math.min(1.5, v));
      }
    }
  }
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : d.enabled,
    hairId: sanitizeNullableString(src.hairId, d.hairId),
    hairMaterialId: sanitizeNullableString(src.hairMaterialId, d.hairMaterialId),
    skinId: sanitizeNullableString(src.skinId, d.skinId),
    proxyId: sanitizeNullableString(src.proxyId, d.proxyId),
    topId: sanitizeNullableString(src.topId, d.topId),
    topMaterialId: sanitizeNullableString(src.topMaterialId, d.topMaterialId),
    bottomId: sanitizeNullableString(src.bottomId, d.bottomId),
    bottomMaterialId: sanitizeNullableString(src.bottomMaterialId, d.bottomMaterialId),
    dressId: sanitizeNullableString(src.dressId, d.dressId),
    dressMaterialId: sanitizeNullableString(src.dressMaterialId, d.dressMaterialId),
    suitId: sanitizeNullableString(src.suitId, d.suitId),
    suitMaterialId: sanitizeNullableString(src.suitMaterialId, d.suitMaterialId),
    underwearId: sanitizeNullableString(src.underwearId, d.underwearId),
    underwearMaterialId: sanitizeNullableString(src.underwearMaterialId, d.underwearMaterialId),
    footwearId: sanitizeNullableString(src.footwearId, d.footwearId),
    footwearMaterialId: sanitizeNullableString(src.footwearMaterialId, d.footwearMaterialId),
    hatId: sanitizeNullableString(src.hatId, d.hatId),
    hatMaterialId: sanitizeNullableString(src.hatMaterialId, d.hatMaterialId),
    glovesId: sanitizeNullableString(src.glovesId, d.glovesId),
    glovesMaterialId: sanitizeNullableString(src.glovesMaterialId, d.glovesMaterialId),
    eyewearId: sanitizeNullableString(src.eyewearId, d.eyewearId),
    eyewearMaterialId: sanitizeNullableString(src.eyewearMaterialId, d.eyewearMaterialId),
    facewearId: sanitizeNullableString(src.facewearId, d.facewearId),
    facewearMaterialId: sanitizeNullableString(src.facewearMaterialId, d.facewearMaterialId),
    facialhairId: sanitizeNullableString(src.facialhairId, d.facialhairId),
    facialhairMaterialId: sanitizeNullableString(src.facialhairMaterialId, d.facialhairMaterialId),
    eyebrowsId: sanitizeNullableString(src.eyebrowsId, d.eyebrowsId),
    eyebrowsMaterialId: sanitizeNullableString(src.eyebrowsMaterialId, d.eyebrowsMaterialId),
    eyelashesId: sanitizeNullableString(src.eyelashesId, d.eyelashesId),
    eyelashesMaterialId: sanitizeNullableString(src.eyelashesMaterialId, d.eyelashesMaterialId),
    eyesId: sanitizeNullableString(src.eyesId, d.eyesId),
    eyesMaterialId: sanitizeNullableString(src.eyesMaterialId, d.eyesMaterialId),
    teethId: sanitizeNullableString(src.teethId, d.teethId),
    teethMaterialId: sanitizeNullableString(src.teethMaterialId, d.teethMaterialId),
    tongueId: sanitizeNullableString(src.tongueId, d.tongueId),
    tongueMaterialId: sanitizeNullableString(src.tongueMaterialId, d.tongueMaterialId),
    accessories,
    extraClothes,
    morphTargets,
    poseId: sanitizeNullableString(src.poseId, d.poseId),
  };
}

/**
 * Deep-merges an untrusted character payload over the defaults and clamps it.
 * Returns a fully-shaped configuration; never throws and never returns undefined
 * sections.
 */
export function mergeCharacterConfig(value: unknown): CharacterConfig {
  const partial = asRecord(value);
  if (!partial) {
    return structuredClone(DEFAULT_CHARACTER_CONFIG);
  }

  const hair = mergeSection(DEFAULT_CHARACTER_CONFIG.hair, partial.hair);
  if (isPlainObject(partial.hair)) {
    const controls = HAIR_TEXTURE_CONTROLS[hair.texture];
    if (!('waveAmount' in partial.hair)) hair.waveAmount = controls.waveAmount;
    if (!('curlAmount' in partial.hair)) hair.curlAmount = controls.curlAmount;
  }

  const rigRaw = asRecord(partial.rig);
  const rigBase = mergeSection(DEFAULT_CHARACTER_CONFIG.rig, partial.rig);
  const VALID_BONE_GROUPS = new Set<BoneWeightGroupId>([
    'hips',
    'spine',
    'chest',
    'neck',
    'head',
    'shoulders',
    'upperArms',
    'forearms',
    'hands',
    'thighs',
    'shins',
    'feet',
  ]);
  const boneWeightOverrides: BoneWeightOverrides = {};
  if (isPlainObject(rigRaw?.boneWeightOverrides)) {
    for (const [groupKey, rawAdj] of Object.entries(rigRaw.boneWeightOverrides)) {
      if (!VALID_BONE_GROUPS.has(groupKey as BoneWeightGroupId)) continue;
      const adj = asRecord(rawAdj);
      if (!adj) continue;
      const gain = clampNumber(adj.gain, 0.2, 2.5, 1.0);
      const smooth = Math.round(clampNumber(adj.smooth, 0, 6, 0));
      const contrast = clampNumber(adj.contrast, 0.4, 2.2, 1.0);
      if (Math.abs(gain - 1) > 1e-3 || smooth > 0 || Math.abs(contrast - 1) > 1e-3) {
        boneWeightOverrides[groupKey as BoneWeightGroupId] = { gain, smooth, contrast };
      }
    }
  }

  const rigMerged = {
    ...rigBase,
    animation: isValidAnimationId(rigRaw?.animation) ? rigRaw.animation : DEFAULT_CHARACTER_CONFIG.rig.animation,
    externalClipId: sanitizeNullableString(rigRaw?.externalClipId, DEFAULT_CHARACTER_CONFIG.rig.externalClipId),
    externalRootMotion: rigRaw?.externalRootMotion === 'full' ? ('full' as const) : ('in-place' as const),
    ikEnabled: typeof rigBase.ikEnabled === 'boolean' ? rigBase.ikEnabled : true,
    footLocking: typeof rigBase.footLocking === 'boolean' ? rigBase.footLocking : true,
    bendyStrength: Number.isFinite(rigBase.bendyStrength) ? Math.min(1, Math.max(0, rigBase.bendyStrength)) : 0.65,
    lookAtStrength: Number.isFinite(rigBase.lookAtStrength) ? Math.min(1, Math.max(0, rigBase.lookAtStrength)) : 0.6,
    collisionMargin: Number.isFinite(rigBase.collisionMargin)
      ? Math.min(0.04, Math.max(0, rigBase.collisionMargin))
      : 0.012,
    customJoints: mergeSection(
      DEFAULT_CUSTOM_JOINTS,
      isPlainObject(partial.rig) ? partial.rig.customJoints : undefined
    ),
    boneWeightOverrides,
  };

  const merged: CharacterConfig = {
    ...DEFAULT_CHARACTER_CONFIG,
    seed: typeof partial.seed === 'string' && partial.seed.trim() ? partial.seed : DEFAULT_CHARACTER_CONFIG.seed,
    assetCategory: resolveAssetCategory(partial.assetCategory),
    artStyle: resolveArtStyle(partial.artStyle),
    body: mergeSection(DEFAULT_CHARACTER_CONFIG.body, partial.body),
    head: mergeSection(DEFAULT_CHARACTER_CONFIG.head, partial.head),
    face: mergeSection(DEFAULT_CHARACTER_CONFIG.face, partial.face),
    eyes: mergeSection(DEFAULT_CHARACTER_CONFIG.eyes, partial.eyes),
    hair,
    top: mergeSection(DEFAULT_CHARACTER_CONFIG.top, partial.top),
    bottom: mergeSection(DEFAULT_CHARACTER_CONFIG.bottom, partial.bottom),
    footwear: mergeSection(DEFAULT_CHARACTER_CONFIG.footwear, partial.footwear),
    accessories: mergeSection(DEFAULT_CHARACTER_CONFIG.accessories, partial.accessories),
    materials: mergeSection(DEFAULT_CHARACTER_CONFIG.materials, partial.materials),
    shader: mergeSection(DEFAULT_CHARACTER_CONFIG.shader, partial.shader),
    rig: rigMerged,
    creature: mergeSection(DEFAULT_CHARACTER_CONFIG.creature, partial.creature),
    mpfb2: mergeSection(DEFAULT_CHARACTER_CONFIG.mpfb2, partial.mpfb2),
    mhpacks: sanitizeMhPacks(partial.mhpacks),
  };

  return enforceCompatibility(merged);
}

/**
 * Accepts either a bare config or a `{ config }` envelope (preset/export shape).
 */
export function parseCharacterConfig(value: unknown): CharacterConfig | null {
  const record = asRecord(value);
  if (!record) return null;

  const candidate = isPlainObject(record.config) ? record.config : record;
  // A payload with no recognizable section is not a character at all.
  const hasCharacterSection = ['body', 'head', 'face', 'eyes', 'hair', 'top', 'bottom', 'mpfb2'].some(
    (key) => isPlainObject(candidate[key])
  );
  if (!hasCharacterSection) return null;

  return mergeCharacterConfig(candidate);
}

/** Parses raw JSON text coming from a file input or the clipboard. */
export function parseCharacterJson(jsonText: string): CharacterConfig | null {
  try {
    return parseCharacterConfig(JSON.parse(jsonText) as unknown);
  } catch {
    return null;
  }
}

/** Validates a persisted or user-created preset. */
export function parseCharacterPreset(value: unknown): CharacterPreset | null {
  const record = asRecord(value);
  if (!record) return null;

  const config = parseCharacterConfig(record.config);
  if (!config) return null;

  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : null;
  const id = typeof record.id === 'string' && record.id.trim() ? record.id : null;
  if (!name || !id) return null;

  return {
    id,
    name,
    description: typeof record.description === 'string' ? record.description : '',
    artStyle: config.artStyle,
    isCustom: record.isCustom === true,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : undefined,
    config,
  };
}

export function parseCharacterPresets(value: unknown): CharacterPreset[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => parseCharacterPreset(entry))
    .filter((preset): preset is CharacterPreset => preset !== null);
}

/** Validates the viewport settings persisted with the studio state. */
export function parseViewportSettings(value: unknown): ViewportSettings {
  const record = asRecord(value);
  const defaults = DEFAULT_VIEWPORT_SETTINGS;
  if (!record) return structuredClone(defaults);

  return {
    projection: record.projection === 'orthographic' ? 'orthographic' : 'perspective',
    showGrid: readBoolean(record.showGrid, defaults.showGrid),
    gridSize: clampNumber(record.gridSize, 1, 20, defaults.gridSize),
    showAxes: readBoolean(record.showAxes, defaults.showAxes),
    backgroundColor:
      typeof record.backgroundColor === 'string' ? record.backgroundColor : defaults.backgroundColor,
    transparentBg: readBoolean(record.transparentBg, defaults.transparentBg),
    autoRotate: readBoolean(record.autoRotate, defaults.autoRotate),
    wireframe: readBoolean(record.wireframe, defaults.wireframe),
    lightingPreset: isOneOf(record.lightingPreset, ['studio', 'warm', 'cool', 'dramatic', 'flat'])
      ? record.lightingPreset
      : defaults.lightingPreset,
    keyLightIntensity: clampNumber(record.keyLightIntensity, 0.2, 3, defaults.keyLightIntensity),
    ambientIntensity: clampNumber(record.ambientIntensity, 0.1, 1.8, defaults.ambientIntensity),
    environmentIntensity: clampNumber(
      record.environmentIntensity,
      0,
      1.8,
      defaults.environmentIntensity
    ),
    shadowsEnabled: readBoolean(record.shadowsEnabled, defaults.shadowsEnabled),
  };
}

/** Locks are a boolean map; unknown or non-boolean entries are dropped. */
export function parseLocksMap(value: unknown): LocksMap {
  const record = asRecord(value);
  if (!record) return {};
  const result: LocksMap = {};
  for (const [key, locked] of Object.entries(record)) {
    if (typeof locked === 'boolean') {
      result[key] = locked;
    }
  }
  return result;
}

/** Shortcuts must stay single characters; invalid entries keep their defaults. */
export function parseShortcutMap(value: unknown): ShortcutMap {
  const record = asRecord(value);
  if (!record) return { ...DEFAULT_SHORTCUTS };

  const result = { ...DEFAULT_SHORTCUTS };
  for (const key of Object.keys(DEFAULT_SHORTCUTS) as Array<keyof ShortcutMap>) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.length === 1) {
      result[key] = candidate.toLowerCase();
    }
  }
  return result;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}

/** Art styles accepted by the current generator version. */
export function isKnownArtStyle(value: unknown): value is CharacterConfig['artStyle'] {
  return ART_STYLES.some((style) => style.id === value);
}
