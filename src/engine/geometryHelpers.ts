/**
 * Backwards-compatible geometry facade.
 *
 * The 1,800-line original module was split by domain under `engine/geometry/`.
 * This barrel keeps every historical import path working while new code can
 * depend on the narrow modules directly.
 */
export { getRadialSegments, createBeveledBox } from './geometry/primitives';
export type { LoftRing, LoftOptions } from './geometry/loft';
export { createLoftGeometry, reconcileSeamNormals } from './geometry/loft';
export { createTorsoGeometry, createSculptedNeckGeometry } from './geometry/torso';
export { createLimbSegmentGeometry } from './geometry/limbs';
export {
  createSculptedHeadGeometry,
  createSculptedNoseGeometry,
  createSculptedEarGeometry,
} from './geometry/head';
export { createStylizedEyeGroup, createLocalEyebrowGeometry } from './geometry/eyes';
export { createLocalMouthGeometry } from './geometry/mouth';
export { createHandGroup } from './geometry/hands';
export { createShoeSilhouette } from './geometry/shoes';
export { createSculptedHairCapGeometry } from './hair/hairShells';
export { createHairLockGeometry } from './hair/hairLocks';
