import { ExportFormat, ExportOptions } from '../types/character';

export type QuickExportFormat = Extract<ExportFormat, 'glb' | 'obj' | 'json' | 'png' | 'atlas'>;

const FALLBACK_FILE_NAME = 'polyforge-character';

export function resolveExportFileName(fileName: string | undefined, seed: string): string {
  return fileName || seed || FALLBACK_FILE_NAME;
}

/** Defaults used by the advanced export modal. */
export function createDefaultExportOptions(fileName: string): ExportOptions {
  return {
    format: 'glb',
    targetEngine: 'blender',
    includeRig: true,
    includeAnimations: true,
    includeTextures: true,
    mergeMeshes: false,
    consolidateMaterials: true,
    scale: 1,
    lodLevel: 'high',
    optimizeGeometry: true,
    pngTransparent: true,
    pngResolution: 1024,
    fileName,
  };
}

/**
 * One-click exports keep rig/animation only for GLB, the only quick format that
 * can carry a skeleton.
 */
export function createQuickExportOptions(
  format: QuickExportFormat,
  fileName: string
): ExportOptions {
  return {
    ...createDefaultExportOptions(fileName),
    format,
    includeRig: format === 'glb',
    includeAnimations: format === 'glb',
  };
}
