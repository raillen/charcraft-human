/**
 * Backwards-compatible texture facade.
 *
 * The procedural texture generator was split by domain under `engine/textures/`.
 * Existing imports keep working through this barrel.
 */
export { disposeTextureCache } from './textures/textureCache';
export { drawEyeFeature, drawEyebrowFeature, drawMouthFeature } from './textures/faceFeatures';
export { createFaceTexture } from './textures/faceTexture';
export { generateFacialAtlasCanvas } from './textures/facialAtlas';
export { createFabricTexture } from './textures/fabric';
export { createClothBumpTexture } from './textures/clothBump';
export { createHairStrandTexture } from './textures/hair';
export { createHairCardTexture } from './textures/hairCards';
export { createMatCapTexture, createContactShadowTexture } from './textures/studio';
