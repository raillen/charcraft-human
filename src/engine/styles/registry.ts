import { ArtStyleId } from '../../types/character';
import { makehumanStyle } from './makehuman';
import { StyleModule } from './types';

/**
 * Exhaustive over ArtStyleId: adding a style id to the type forces a module
 * entry here at compile time.
 */
const STYLE_MODULES: Record<ArtStyleId, StyleModule> = {
  makehuman: makehumanStyle,
};

export function getStyleModule(id: ArtStyleId): StyleModule {
  return STYLE_MODULES[id];
}

export function listStyleModules(): StyleModule[] {
  return Object.values(STYLE_MODULES);
}
