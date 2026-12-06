import * as THREE from 'three';
import { HeadSurfaceParams } from '../anatomy/faceSurface';
import { createConformingHairCapGeometry } from './scalp';


/**
 * Builds a monotonically parameterized, 100% fold-free sculpted cranial hair dome!
 * Each latitude row maps smoothly to an azimuth-dependent hairline (high across forehead,
 * dipping behind the ears, full down to the nape), with its lower margin curving smoothly
 * back INTO the skull so there is ZERO z-fighting and ZERO floating paper edge at temples!
 */
export function createSculptedHairCapGeometry(params: {
  radius: number;
  faceWidth: number;
  volume: number;
  hatScale: number;
  segments: number;
  sidePart: number;
  surfaceParams?: HeadSurfaceParams;
}): THREE.BufferGeometry {
  return createConformingHairCapGeometry(params);
}
