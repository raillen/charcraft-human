import * as THREE from 'three';
import { BodyMetrics } from '../../anatomy/bodyMetrics';
import { FaceLandmarks } from '../../anatomy/landmarks';
import { HumanoidRig } from '../../rigSystem';
import { MaterialSpec } from '../../shaderSystem';
import { ArtStyleId, CharacterConfig } from '../../../types/character';

/**
 * Shared inputs for the accessory builders.
 *
 * Accessories are independent modules that mutate the assembly only through
 * {@link AccessoryBuildContext.register}. Keeping this explicit avoids passing
 * the whole `ModularCharacterAssembly` (and its private state) into each file.
 */
export interface AccessoryBuildContext {
  config: CharacterConfig;
  rig: HumanoidRig;
  metrics: BodyMetrics;
  landmarks: FaceLandmarks;
  style: ArtStyleId;
  poly: number;
  radius: number;
  faceWidth: number;
  crownY: number;
  goldMetalMat: THREE.Material;
  wireframe: boolean;
  makeMat: (spec: MaterialSpec, config: CharacterConfig, wireframe: boolean) => THREE.Material;
  addOutline: (group: THREE.Group, config: CharacterConfig, scale?: number) => void;
  register: (parent: THREE.Object3D, group: THREE.Group) => void;
}
