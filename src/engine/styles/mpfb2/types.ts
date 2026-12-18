import { Mpfb2RigPreset } from '../../../types/character';

export interface Mpfb2BaseMesh {
  /** Welded body vertex positions (13,380 vertices). */
  positions: Float32Array;
  /** Welded body quad vertex indices (4 indices per quad, 13,378 quads). */
  compactQuads: Uint32Array;
  /** Welded triangle indices referencing `positions` (for seamless normal computation). */
  compactIndices: Uint32Array;
  /** UV-split render triangle indices referencing `renderToCompact` / `uvs`. */
  indices: Uint32Array;
  /** UV-split render quad corners (4 render vertex indices per quad). */
  renderQuadCorners: Uint32Array;
  /** UV coordinates (2 floats per render vertex). */
  uvs: Float32Array;
  /** Render vertex index -> compact welded body vertex index. */
  renderToCompact: Int32Array;
  /** Compact welded body vertex index -> global base.obj vertex index. */
  compactToGlobal: Int32Array;
  /** Global base.obj vertex index -> compact welded body vertex index (-1 = helper/joint). */
  globalToCompact: Int32Array;
  /** Total global vertices in base.obj (body + helpers + joint cubes). */
  totalGlobalVertices: number;
  /** Global vertex indices for MakeHuman/MPFB2 eyeball helper groups. */
  eyeHelpers: {
    left: number[];
    right: number[];
  };
}

export type Mpfb2VertexGroups = Record<string, number[]>;
export type Mpfb2VertexDeltas = Map<number, [number, number, number]>;
export type Mpfb2WeightsMap = Record<string, Array<[number, number]>>;

export interface Mpfb2RigJointLocator {
  strategy: 'CUBE' | 'VERTEX' | 'MEAN';
  cube_name?: string;
  vertex_index?: number;
  vertex_indices?: number[];
  default_position?: [number, number, number];
}

export interface Mpfb2RigBoneSpec {
  head: Mpfb2RigJointLocator;
  tail: Mpfb2RigJointLocator;
  parent: string;
  roll?: number;
}

export type Mpfb2RigDefinition = Record<string, Mpfb2RigBoneSpec>;

export interface Mpfb2MacroPart {
  lowest: number;
  highest: number;
  low: string;
  high: string;
}

export interface Mpfb2MacroConfig {
  macrotargets: Record<string, { label: string; parts: Mpfb2MacroPart[] }>;
}

export interface Mpfb2MaskBuffers {
  size: number;
  sss: Uint8Array;
  lips: Uint8Array;
  fingernails: Uint8Array;
  toenails: Uint8Array;
  eyelids: Uint8Array;
  ears: Uint8Array;
  face: Uint8Array;
  aureolae: Uint8Array;
}

export interface Mpfb2EyeHelperFit {
  center: [number, number, number];
  radius: number;
}

export interface Mpfb2FacePoints {
  noseBridge: [number, number, number];
  noseTip: [number, number, number];
  mouthCenter: [number, number, number];
  mouthCornerL: [number, number, number];
  mouthCornerR: [number, number, number];
  browL: [number, number, number];
  browR: [number, number, number];
  earL: [number, number, number];
  earR: [number, number, number];
  earLobeL: [number, number, number];
  earLobeR: [number, number, number];
  chinTip: [number, number, number];
  forehead: [number, number, number];
  crown: [number, number, number];
  nape: [number, number, number];
  templeL: [number, number, number];
  templeR: [number, number, number];
  jawL: [number, number, number];
  jawR: [number, number, number];
}

export interface Mpfb2ResolvedBoneSegment {
  head: [number, number, number];
  tail: [number, number, number];
}

export interface Mpfb2BakedBody {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  compactPositions: Float32Array;
  /** Morphed & meter-normalized hm08 global vertex positions (19,158 * 3) for .mhclo/.proxy fitting. */
  fullPositions: Float32Array;
  renderToCompact: Int32Array;
  subdivisionLevel: 0 | 1;
  rigPreset: Mpfb2RigPreset;
  height: number;
  hipY: number;
  kneeY: number;
  ankleY: number;
  shoulderY: number;
  elbowY: number;
  wristY: number;
  neckY: number;
  headBaseY: number;
  headCenterY: number;
  headCenterZ: number;
  headRadius: number;
  headWidth: number;
  headHeight: number;
  headDepth: number;
  shoulderX: number;
  hipOffsetX: number;
  chestW: number;
  waistW: number;
  hipW: number;
  torsoDepth: number;
  armRadius: number;
  legRadius: number;
  upperArmLen: number;
  forearmLen: number;
  thighLen: number;
  shinLen: number;
  /** Resolved MPFB2 bone head/tail positions in baked meter world space. */
  rigBones: Record<string, Mpfb2ResolvedBoneSegment>;
  eyeHelpers: {
    left: Mpfb2EyeHelperFit;
    right: Mpfb2EyeHelperFit;
  };
  facePoints: Mpfb2FacePoints;
  cranium: {
    center: [number, number, number];
    radii: [number, number, number];
  };
  waistRim?: {
    waistCutY: number;
    waistRimRx: number;
    waistRimRz: number;
    waistRimCenterX: number;
    waistRimCenterZ: number;
    ankleCutY?: number;
    ankleRingL?: { cx: number; cy: number; cz: number; rx: number; rz: number; side: 1 | -1 };
    ankleRingR?: { cx: number; cy: number; cz: number; rx: number; rz: number; side: 1 | -1 };
  };
}
