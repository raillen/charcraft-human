import type * as THREE from 'three';
import type { MhPackSlotId } from '../../types/character';

export interface MhPackMaterial {
  id: string;
  name: string;
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  thumb?: string;
  diffuseColor: string;
  roughness: number;
  opacity: number;
  transparent: boolean;
  alphaToCoverage: boolean;
  alphaCutout?: boolean;
  backfaceCull: boolean;
  diffuseTexture?: string;
  normalTexture?: string;
  normalIntensity?: number;
  bumpTexture?: string;
  specularTexture?: string;
  aoTexture?: string;
}

export interface MhPackMeshAsset {
  id: string;
  slug: string;
  name: string;
  slot: MhPackSlotId;
  category: string;
  tags: string[];
  genderHint: 'feminine' | 'masculine' | 'unisex';
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  source?: string;
  description?: string;
  thumb?: string;
  obj: string;
  mhclo: string;
  weights?: string;
  vertexCount: number;
  faceCount: number;
  defaultMaterialId: string;
  materials: MhPackMaterial[];
}

export interface MhPackSkinAsset {
  id: string;
  slug: string;
  name: string;
  genderHint: 'feminine' | 'masculine' | 'unisex';
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  source?: string;
  thumb?: string;
  material: MhPackMaterial;
}

export interface MhPackTargetAsset {
  id: string;
  slug: string;
  name: string;
  category: string;
  subdir: string;
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  source?: string;
  thumb?: string;
  path: string;
  vertexCount: number;
}

export interface MhPackProxyAsset {
  id: string;
  slug: string;
  name: string;
  tags: string[];
  genderHint: 'feminine' | 'masculine' | 'unisex';
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  thumb?: string;
  obj: string;
  proxy: string;
  vertexCount: number;
  faceCount: number;
}

export interface MhPackPoseAsset {
  id: string;
  slug: string;
  name: string;
  frames: number;
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  thumb?: string;
  path: string;
}

export interface MhPackPackSummary {
  id: string;
  title: string;
  license: 'CC0' | 'CC-BY-4.0';
  pageUrl: string;
  itemCount: number;
}

export interface MhPackCatalog {
  schema: string;
  packCount: number;
  counts: {
    meshes: number;
    slots: Record<string, number>;
    skins: number;
    targets: number;
    proxies: number;
    poses: number;
    textures: number;
    thumbs: number;
  };
  packs: MhPackPackSummary[];
  meshes: MhPackMeshAsset[];
  skins: MhPackSkinAsset[];
  targets: MhPackTargetAsset[];
  proxies: MhPackProxyAsset[];
  poses: MhPackPoseAsset[];
}

export interface ParsedObjMesh {
  compactVertexCount: number;
  compactBasePositions: Float32Array;
  compactTriangles: Uint32Array;
  renderVertexCount: number;
  renderToCompact: Int32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Original unrefined compact vertex count before midpoint refinement (equals compactVertexCount if unrefined). */
  baseCompactVertexCount?: number;
  /** Flat pairs [a0, b0, a1, b1, ...] for each midpoint vertex appended after baseCompactVertexCount. */
  midpointParents?: Int32Array;
}

export interface MhcloAxisScale {
  v0: number;
  v1: number;
  denom: number;
}

export interface MhcloBindingData {
  vertexCount: number;
  zDepth: number;
  xScale: MhcloAxisScale;
  yScale: MhcloAxisScale;
  zScale: MhcloAxisScale;
  xScaleRight?: MhcloAxisScale;
  yScaleRight?: MhcloAxisScale;
  zScaleRight?: MhcloAxisScale;
  /** 1 = single base vertex copy (v0), 3 = barycentric triangle + offset. */
  rowKind: Uint8Array;
  v0: Int32Array;
  v1: Int32Array;
  v2: Int32Array;
  w0: Float32Array;
  w1: Float32Array;
  w2: Float32Array;
  dx: Float32Array;
  dy: Float32Array;
  dz: Float32Array;
  /** Global hm08 vertex indices hidden beneath this garment. */
  deleteVerts: Int32Array;
}

export interface LoadedMhPackTextures {
  diffuse?: THREE.Texture;
  normal?: THREE.Texture;
  bump?: THREE.Texture;
}
