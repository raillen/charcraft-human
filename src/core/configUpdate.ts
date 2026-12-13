import { ART_STYLES, ColorPalette } from './catalog';
import { CharacterConfig, MaterialSettings, ShaderId, ShaderParams } from '../types/character';
import { getStyleRules } from './styleRules';

/**
 * Keys of {@link CharacterConfig} whose value is itself an object that can be
 * shallow-patched (body, head, hair, shader, ...). Scalar keys such as `seed`
 * and `artStyle` are intentionally excluded so the helper stays type-safe.
 */
export type PatchableSectionKey = {
  [K in keyof CharacterConfig]: CharacterConfig[K] extends object ? K : never;
}[keyof CharacterConfig];

/**
 * Returns a new config with a shallow patch applied to one object section.
 * The previous config is never mutated.
 */
export function patchCharacterSection<K extends PatchableSectionKey>(
  config: CharacterConfig,
  section: K,
  patch: Partial<CharacterConfig[K]>
): CharacterConfig {
  return {
    ...config,
    [section]: {
      ...config[section],
      ...patch,
    },
  };
}

/**
 * Applies a curated palette to the color-bearing sections of a character while
 * preserving geometry, proportions and every non-color parameter.
 */
export function applyColorPalette(config: CharacterConfig, palette: ColorPalette): CharacterConfig {
  return {
    ...config,
    body: {
      ...config.body,
      skinColor: palette.colors.skin,
      basewearColor: palette.colors.bottomPrimary,
      basewearTrimColor: palette.colors.topAccent,
    },
    hair: {
      ...config.hair,
      primaryColor: palette.colors.hair,
      secondaryColor: palette.colors.hairSecondary,
    },
    top: {
      ...config.top,
      primaryColor: palette.colors.topPrimary,
      secondaryColor: palette.colors.topSecondary,
      accentColor: palette.colors.topAccent,
    },
    bottom: { ...config.bottom, primaryColor: palette.colors.bottomPrimary },
    footwear: { ...config.footwear, primaryColor: palette.colors.shoePrimary },
    accessories: {
      ...config.accessories,
      headwearColor: palette.colors.accessory,
      neckwearColor: palette.colors.topAccent,
    },
  };
}

function resolveRetroMaterials(
  config: CharacterConfig,
  shader: ShaderId
): MaterialSettings | null {
  if (shader === 'retro_ps1') {
    return { ...config.materials, textureResolution: 128, textureFilter: 'nearest' };
  }
  if (shader === 'retro_n64') {
    return { ...config.materials, textureResolution: 128, textureFilter: 'linear' };
  }
  const leavingRetro =
    getStyleRules(config.artStyle).restoreHiResOnLeaveRetro &&
    (config.shader.activeShader === 'retro_ps1' || config.shader.activeShader === 'retro_n64');
  if (leavingRetro) {
    const defaultTexRes =
      ART_STYLES.find((style) => style.id === config.artStyle)?.defaultTexRes ?? 512;
    return { ...config.materials, textureResolution: defaultTexRes, textureFilter: 'linear' };
  }
  return null;
}

function resolveShaderParams(config: CharacterConfig, shader: ShaderId): ShaderParams {
  const isRetroPs1 = shader === 'retro_ps1';
  const isRetro = isRetroPs1 || shader === 'retro_n64';

  return {
    ...config.shader,
    activeShader: shader,
    outlineEnabled: shader === 'outline' ? true : isRetro ? false : config.shader.outlineEnabled,
    ps1VertexSnap: isRetroPs1
      ? Math.max(0.45, config.shader.ps1VertexSnap)
      : config.shader.ps1VertexSnap,
    ps1AffineWarp: isRetroPs1
      ? Math.max(0.32, config.shader.ps1AffineWarp)
      : config.shader.ps1AffineWarp,
    dithering: isRetroPs1
      ? Math.max(0.5, config.shader.dithering)
      : shader === 'pixelart'
        ? Math.max(0.35, config.shader.dithering)
        : 0,
    posterize: isRetroPs1 ? (config.shader.posterize > 0 ? config.shader.posterize : 12) : 0,
  };
}

/**
 * Resolves the material/shader overrides that make a shader selection coherent.
 * Retro shaders force low-resolution textures; leaving them for a high-poly
 * shader restores the studio default resolution.
 */
export function resolveShaderSelection(
  config: CharacterConfig,
  shader: ShaderId
): Pick<CharacterConfig, 'materials' | 'shader'> {
  return {
    materials: resolveRetroMaterials(config, shader) ?? config.materials,
    shader: resolveShaderParams(config, shader),
  };
}
