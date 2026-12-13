import { ArtStyleId } from '../../types/character';
import { lowpolyresStyle } from './lowpolyres';
import { mpfb2Style } from './mpfb2';
import { StyleModule } from './types';

/**
 * Exhaustive over ArtStyleId: adding a style id to the type forces a module
 * entry here at compile time.
 */
const STYLE_MODULES: Record<ArtStyleId, StyleModule> = {
  mpfb2: mpfb2Style,
  lowpolyres: lowpolyresStyle,
};

export function getStyleModule(id: ArtStyleId): StyleModule {
  return STYLE_MODULES[id];
}

export function listStyleModules(): StyleModule[] {
  return Object.values(STYLE_MODULES);
}
