import * as THREE from 'three';
import { BodyMetrics } from '../anatomy/bodyMetrics';
import { FaceLandmarks } from '../anatomy/landmarks';
import { HumanoidRig } from '../rigSystem';
import { MaterialSpec } from '../shaderSystem';
import { CharacterConfig } from '../../types/character';

export type ModuleSlot =
  | 'body'
  | 'head'
  | 'hair'
  | 'top'
  | 'bottom'
  | 'footwear'
  | 'accessories';

/**
 * Contract between the assembly orchestrator and the per-slot mesh builders.
 *
 * Builders never touch the assembly instance directly: they clear their slot,
 * create materials through the shared shader system and register finished
 * groups through these callbacks.
 */
export interface ModuleBuildContext {
  config: CharacterConfig;
  wireframe: boolean;
  rig: HumanoidRig;
  metrics: BodyMetrics;
  landmarks: FaceLandmarks;
  /** Global hm08 vertex mask (1 = hidden beneath equipped MakeHuman clothing). */
  deletedGlobalVerts?: Uint8Array | null;
  makeMat: (
    spec: MaterialSpec,
    config: CharacterConfig,
    wireframe: boolean
  ) => THREE.Material;
  addOutline: (group: THREE.Group, config: CharacterConfig, scale?: number) => void;
  register: (slot: ModuleSlot, parent: THREE.Object3D, group: THREE.Group) => void;
  clear: (slot: ModuleSlot) => void;
}
