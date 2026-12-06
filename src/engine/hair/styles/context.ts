import * as THREE from 'three';
import { SeededRandom } from '../../../core/prng';
import { FaceLandmarks } from '../../anatomy/landmarks';
import { HeadSurfaceParams, SurfaceAnchor } from '../../anatomy/faceSurface';
import { ArtStyleId, CharacterConfig, HairStyleId, HairTextureType } from '../../../types/character';
import { HeadwearHairFit } from '../scalp';

/**
 * Shared, already-computed state for one hair build.
 *
 * The PRNG instance is passed by reference and consumed in the same order as
 * the original monolithic builder, so a given seed keeps producing the exact
 * same hairstyle.
 */
export interface HairStyleContext {
  config: CharacterConfig;
  surfaceParams: HeadSurfaceParams;
  landmarks: FaceLandmarks;
  hs: HairStyleId;
  style: ArtStyleId;
  poly: number;
  r: number;
  fw: number;
  vol: number;
  len: number;
  cy: number;
  cz: number;
  fit: HeadwearHairFit;
  hatScale: number;
  hairGroup: THREE.Group;
  rng: SeededRandom;
  primary: string;
  secondary: string;
  hl: number;
  hTex: HairTextureType;
  segs: number;
  hairVertMat: THREE.Material;
  hairDoubleVertMat: THREE.Material;
  hairShadowMat: THREE.Material;
  hairCardLockMat: THREE.Material;
  hairCardCrownMat: THREE.Material;
  hairCardCurlMat: THREE.Material;
  hairSolidMat: THREE.Material;
  tieMat: THREE.Material;
  sampleSkull: (azimuth: number, elevation: number) => SurfaceAnchor;
  skullPt: (nx: number, ny: number, nz: number, outPad?: number) => THREE.Vector3;
}
