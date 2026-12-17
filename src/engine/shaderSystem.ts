/**
 * Backwards-compatible shader facade.
 *
 * Materials, GLSL sources, uniform synchronization and outlines now live under
 * `engine/shaders/`. Existing imports keep working through this barrel.
 */
export type { MaterialSpec, SceneLightState } from './shaders/types';
export { DEFAULT_SCENE_LIGHT_STATE } from './shaders/types';
export { createStyledMaterial } from './shaders/styledMaterial';
export { updateCustomShaderMaterials, updateShaderUniformsOnTree } from './shaders/uniformSync';
export { buildSmoothOutlineGeometry, createOutlineMaterial } from './shaders/outline';
