import * as THREE from 'three';

export interface MaterialSpec {
  color: string;
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  normalScale?: number;
  aoMap?: THREE.Texture | null;
  roughnessMap?: THREE.Texture | null;
  bumpMap?: THREE.Texture | null;
  bumpScale?: number;
  roughness?: number;
  metalness?: number;
  sheen?: number;
  sheenColor?: string;
  sheenRoughness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  specularIntensity?: number;
  ior?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  flatShading?: boolean;
  isGlass?: boolean;
  isSkin?: boolean;
  isHair?: boolean;
  vertexColors?: boolean;
  alphaTest?: number;
  alphaToCoverage?: boolean;
  depthWrite?: boolean;
}

export interface SceneLightState {
  keyDir: THREE.Vector3;
  keyColor: THREE.Color;
  fillSkyColor: THREE.Color;
  fillGroundColor: THREE.Color;
  rimColor: THREE.Color;
  keyIntensity: number;
  ambientIntensity: number;
}

export const DEFAULT_SCENE_LIGHT_STATE: SceneLightState = {
  keyDir: new THREE.Vector3(2.8, 4.6, 3.4).normalize(),
  keyColor: new THREE.Color(0xfff4e4),
  fillSkyColor: new THREE.Color(0xdce8ff),
  fillGroundColor: new THREE.Color(0x7c746b),
  rimColor: new THREE.Color(0xc2dcff),
  keyIntensity: 1.55,
  ambientIntensity: 0.72,
};
