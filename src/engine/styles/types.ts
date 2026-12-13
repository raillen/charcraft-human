import { ArtStyleId, CharacterConfig } from '../../types/character';
import { StyleRules } from '../../core/styleRules';
import { BodyMetrics } from '../anatomy/bodyMetrics';
import { FaceLandmarks } from '../anatomy/landmarks';
import { HumanoidRig } from '../rigSystem';
import { ModuleBuildContext } from '../builders/context';

/**
 * Engine-side contract of a style pack. The assembly orchestrator and the
 * shared wardrobe/hair/accessory builders consume exactly this surface
 * (rig + metrics + landmarks), never `config.artStyle` directly.
 *
 * A new style (e.g. the CC0 MakeHuman base mesh + morph targets) plugs in by
 * implementing this interface with its own backend, without touching the
 * existing styles' code paths.
 */
export interface Hm08BodySurface {
  /** Compact welded body vertex positions (xyz, meters). */
  positions: Float32Array;
  /** Compact welded body vertex normals (xyz, unit); computed on demand if omitted. */
  normals?: Float32Array;
  /** Compact triangle indices referencing `positions` / `compactWeights`. */
  triangles: Uint32Array;
  /** Canonical bone weight map per compact vertex (length = positions.length / 3). */
  compactWeights: Array<Map<number, number>>;
  /** Compact vertex index -> global hm08 base.obj vertex index (-1 for subdivided new verts). */
  compactToGlobal: Int32Array;
  /** Body mesh subdivision level (0 or 1). */
  subdivisionLevel: 0 | 1;
  /** Optional L1 positions for original compact indices (indexed via `globalToCompact[gi]`). */
  subdividedOriginalPositions?: Float32Array;
}

export interface Hm08BodySupport {
  /** Morphed & meter-normalized 19,158 base.obj vertex positions (for .mhclo / .proxy fitting). */
  fullPositions: Float32Array;
  /** Unmorphed hm08 base.obj vertex positions (19,158 * 3) for fallback scaling. */
  baseFullPositions: Float32Array;
  /** Global base.obj vertex index -> compact welded body vertex index (-1 = helper). */
  globalToCompact: Int32Array;
  /** Canonical bone weights per global base.obj vertex (0..19,157). */
  globalCanonicalWeights: Array<Map<number, number>>;
  /** Canonical bone names matching `rig.skeleton.bones.map((b) => b.name)`. */
  boneNames: string[];
  /** Live rendered body surface (matching subdivision & skin weights) for clearance & transfer. */
  bodySurface?: Hm08BodySurface;
}

export interface StyleModule {
  readonly id: ArtStyleId;
  readonly rules: StyleRules;
  /** Canonical bone names (Hips, Spine, UpperArm_L, ...) so animations retarget. */
  createRig(): HumanoidRig;
  computeMetrics(config: CharacterConfig): BodyMetrics;
  computeFaceLandmarks(config: CharacterConfig, headRadius: number): FaceLandmarks;
  /** Optional: place canonical bones on the style's own anatomy (rest pose). */
  placeRig?(rig: HumanoidRig, metrics: BodyMetrics, config: CharacterConfig): void;
  /** Optional: neurocranium ellipsoid fit in rig.head local space for hair conforming. */
  computeCraniumFit?(
    config: CharacterConfig,
    totalHeight?: number
  ): { center: [number, number, number]; radii: [number, number, number] } | undefined;
  /** Optional: preload async assets needed by `config`; returns true if a rebuild is required. */
  ensureAssets?(config: CharacterConfig): Promise<boolean>;
  /** Optional: expose morphed hm08 global vertex buffer & global skin weights for .mhclo/.proxy fitting. */
  getHm08Support?(config: CharacterConfig, rig: HumanoidRig): Hm08BodySupport | null;
  /** Optional: own body/head mesh backends; shared builders used when absent. */
  buildBody?(ctx: ModuleBuildContext): void;
  buildHead?(ctx: ModuleBuildContext): void;
}
