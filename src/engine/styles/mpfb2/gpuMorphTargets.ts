import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { evaluateMhcloCompactPositions } from '../../mhpacks/mhcloFitter';
import { expandGarmentCompactWithMidpoints } from '../../mhpacks/garmentClearance';
import type { MhcloBindingData } from '../../mhpacks/types';
import { getMpfb2BaseMesh, getMpfb2FullPositions, isMpfb2Ready } from './data';
import { computeMpfb2BaseStature, evaluateMpfb2CompactAndFullPositions } from './morph';
import { evaluateCatmullClarkPositions, getMpfb2SubdivisionData } from './subdivision';

export interface MhcloMorphMeta {
  meshId: string;
  binding: MhcloBindingData;
  renderToCompact: Int32Array;
  midpointParents?: Int32Array;
  compactTriangles: Uint32Array;
}

export interface SliderRangeSpec {
  min: number;
  max: number;
}

const SLIDER_RANGE_SPECS: Record<string, SliderRangeSpec> = {
  'body.height': { min: 0.72, max: 1.25 },
  'body.weight': { min: 0.7, max: 1.35 },
  'body.musculature': { min: 0, max: 1 },
  'body.muscleDefinition': { min: 0, max: 1 },
  'body.bodyFat': { min: 0, max: 1 },
  'body.build': { min: 0, max: 1 },
  'body.headRatio': { min: 0.75, max: 1.45 },
  'body.torsoLength': { min: 0.82, max: 1.2 },
  'body.armLength': { min: 0.8, max: 1.2 },
  'body.legLength': { min: 0.8, max: 1.25 },
  'body.shoulderWidth': { min: 0.75, max: 1.35 },
  'body.shoulderSlope': { min: 0, max: 1 },
  'body.chestDepth': { min: 0.75, max: 1.35 },
  'body.bustVolume': { min: 0, max: 1 },
  'body.waistWidth': { min: 0.72, max: 1.35 },
  'body.abdomenVolume': { min: 0, max: 1 },
  'body.hipWidth': { min: 0.75, max: 1.35 },
  'body.gluteVolume': { min: 0, max: 1 },
  'body.thighThickness': { min: 0.75, max: 1.35 },
  'body.calfThickness': { min: 0.75, max: 1.35 },
  'body.armThickness': { min: 0.75, max: 1.35 },
  'body.neckLength': { min: 0.75, max: 1.4 },
  'body.neckWidth': { min: 0.75, max: 1.3 },
  'body.neckDefinition': { min: 0, max: 1 },
  'body.handSize': { min: 0.75, max: 1.35 },
  'body.footSize': { min: 0.8, max: 1.3 },
  'body.fingerLength': { min: 0.78, max: 1.28 },
  'body.palmWidth': { min: 0.82, max: 1.23 },
  'body.fingerThickness': { min: 0.76, max: 1.24 },
  'head.faceWidth': { min: 0.8, max: 1.2 },
  'head.faceHeight': { min: 0.86, max: 1.16 },
  'head.faceDepth': { min: 0.85, max: 1.15 },
  'head.foreheadWidth': { min: 0.82, max: 1.2 },
  'head.jawWidth': { min: 0.7, max: 1.25 },
  'head.jawAngle': { min: 0, max: 1 },
  'head.chinWidth': { min: 0.72, max: 1.26 },
  'head.chinLength': { min: 0.75, max: 1.25 },
  'head.chinProjection': { min: 0, max: 1 },
  'head.cheekbone': { min: 0, max: 1 },
  'head.cheekFullness': { min: 0, max: 1 },
  'head.browProminence': { min: 0, max: 1 },
  'head.eyeSocketDepth': { min: 0, max: 1 },
  'head.philtrum': { min: 0.7, max: 1.3 },
  'head.noseSize': { min: 0.6, max: 1.4 },
  'head.noseWidth': { min: 0.72, max: 1.34 },
  'head.noseProjection': { min: 0.6, max: 1.45 },
  'head.noseBridge': { min: 0, max: 1 },
  'head.earSize': { min: 0.6, max: 1.4 },
  'head.earTilt': { min: -15, max: 15 },
  'head.earForward': { min: -1, max: 1 },
  'eyes.eyeScale': { min: 0.65, max: 1.4 },
  'eyes.eyeSpacing': { min: 0.75, max: 1.3 },
  'eyes.eyeHeight': { min: -0.15, max: 0.15 },
  'eyes.eyeRoundness': { min: 0.7, max: 1.3 },
  'eyes.mouthScale': { min: 0.65, max: 1.4 },
  'eyes.mouthWidth': { min: 0.8, max: 1.2 },
  'eyes.mouthHeight': { min: -0.15, max: 0.15 },
  'eyes.lipFullness': { min: 0, max: 1 },
  'mpfb2.ancestryAfrican': { min: 0, max: 1 },
  'mpfb2.ancestryAsian': { min: 0, max: 1 },
  'mpfb2.ancestryCaucasian': { min: 0, max: 1 },
  'mpfb2.proportions': { min: 0, max: 1 },
  'mpfb2.breastCupSize': { min: 0, max: 1 },
  'mpfb2.breastFirmness': { min: 0, max: 1 },
  'mpfb2.asymmetry': { min: 0, max: 1 },
};

/**
 * Clones `config` and patches a single numeric slider identified by dot path.
 */
export function patchNumericSliderPath(
  config: CharacterConfig,
  path: string,
  value: number
): CharacterConfig | null {
  if (path.startsWith('mhpacks.morphTargets.')) {
    const targetId = path.slice('mhpacks.morphTargets.'.length);
    return {
      ...config,
      mhpacks: {
        ...config.mhpacks,
        morphTargets: {
          ...config.mhpacks.morphTargets,
          [targetId]: value,
        },
      },
    };
  }
  const dot = path.indexOf('.');
  if (dot <= 0) return null;
  const section = path.slice(0, dot) as keyof CharacterConfig;
  const field = path.slice(dot + 1);
  if (section !== 'body' && section !== 'head' && section !== 'eyes' && section !== 'mpfb2') {
    return null;
  }
  const currentSection = config[section] as unknown as Record<string, unknown>;
  if (typeof currentSection[field] !== 'number') return null;
  return {
    ...config,
    [section]: {
      ...currentSection,
      [field]: value,
    },
  };
}

/**
 * Reads a numeric slider value from `config` by dot path.
 */
export function readNumericSliderPath(config: CharacterConfig, path: string): number | null {
  if (path.startsWith('mhpacks.morphTargets.')) {
    const targetId = path.slice('mhpacks.morphTargets.'.length);
    return config.mhpacks.morphTargets[targetId] ?? 0;
  }
  const dot = path.indexOf('.');
  if (dot <= 0) return null;
  const section = path.slice(0, dot) as keyof CharacterConfig;
  const field = path.slice(dot + 1);
  if (section !== 'body' && section !== 'head' && section !== 'eyes' && section !== 'mpfb2') {
    return null;
  }
  const val = (config[section] as unknown as Record<string, unknown>)[field];
  return typeof val === 'number' ? val : null;
}

/**
 * Resolves the sample endpoints `[loVal, hiVal]` around `baseVal` for building
 * a piecewise-linear two-sided GPU morph basis for `sliderPath`.
 */
export function resolveSliderSampleBounds(
  sliderPath: string,
  baseVal: number
): { loVal: number; hiVal: number; spanNeg: number; spanPos: number } {
  const spec = sliderPath.startsWith('mhpacks.morphTargets.')
    ? { min: 0, max: 1 }
    : (SLIDER_RANGE_SPECS[sliderPath] ?? { min: Math.min(0, baseVal - 0.5), max: Math.max(1, baseVal + 0.5) });

  const totalSpan = Math.max(0.2, spec.max - spec.min);
  const probeStep = Math.max(0.12, totalSpan * 0.45);
  const hiVal = clamp(baseVal + probeStep, spec.min, spec.max);
  const loVal = clamp(baseVal - probeStep, spec.min, spec.max);

  return {
    loVal,
    hiVal,
    spanNeg: Math.max(0, baseVal - loVal),
    spanPos: Math.max(0, hiVal - baseVal),
  };
}

/**
 * Computes `[posWeight, negWeight]` GPU morph target influences for `nextVal`
 * relative to a session anchored at `baseVal` with spans `(spanPos, spanNeg)`.
 */
export function computeTwoSidedMorphWeights(
  baseVal: number,
  nextVal: number,
  spanPos: number,
  spanNeg: number
): [number, number] {
  const diff = nextVal - baseVal;
  if (Math.abs(diff) <= 1e-6) return [0, 0];
  if (diff > 0) {
    if (spanPos > 1e-5) {
      return [clamp(diff / spanPos, 0, 2.5), 0];
    }
    if (spanNeg > 1e-5) {
      return [0, clamp(-diff / spanNeg, -2.5, 0)];
    }
    return [0, 0];
  }
  if (spanNeg > 1e-5) {
    return [0, clamp(-diff / spanNeg, 0, 2.5)];
  }
  if (spanPos > 1e-5) {
    return [clamp(diff / spanPos, -2.5, 0), 0];
  }
  return [0, 0];
}

function computeDeltaBuffer(
  a: Float32Array,
  b: Float32Array
): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i] - b[i];
  }
  return out;
}

function expandCompactToRender(
  compact: Float32Array,
  renderToCompact: Int32Array
): Float32Array {
  const rCount = renderToCompact.length;
  const out = new Float32Array(rCount * 3);
  const cCount = compact.length / 3;
  for (let ri = 0; ri < rCount; ri++) {
    const ci = renderToCompact[ri];
    if (ci < 0 || ci >= cCount) continue;
    const ro = ri * 3;
    const co = ci * 3;
    out[ro] = compact[co];
    out[ro + 1] = compact[co + 1];
    out[ro + 2] = compact[co + 2];
  }
  return out;
}

/**
 * Pre-attaches two zero-initialized relative morph target attributes to a
 * `BufferGeometry` before its first render so WebGL compiles `USE_MORPHTARGETS`
 * up front without mid-drag shader compilation stutter.
 */
export function prepareGeometryForGpuMorphs(geo: THREE.BufferGeometry): void {
  const posAttr = geo.attributes.position;
  if (!posAttr) return;
  const count = posAttr.count;
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [
    new THREE.BufferAttribute(new Float32Array(count * 3), 3),
    new THREE.BufferAttribute(new Float32Array(count * 3), 3),
  ];
}

/**
 * Installs `[posDelta, negDelta]` onto a mesh's `BufferGeometry` while cleanly
 * invalidating Three.js `WebGLMorphtargets`'s cached `DataArrayTexture`.
 *
 * Three.js r150+ only rebuilds its per-geometry morph `DataArrayTexture` when
 * `morphTargetsCount` changes (`entry.count !== morphTargetsCount`), disposing
 * the stale texture automatically without touching any vertex VBOs.
 */
function installTwoSidedMorphAttributes(
  mesh: THREE.Mesh,
  posDelta: Float32Array,
  negDelta: Float32Array
): void {
  const geo = mesh.geometry;
  const vertCount = geo.attributes.position?.count ?? 0;
  if (vertCount === 0 || posDelta.length !== vertCount * 3 || negDelta.length !== vertCount * 3) {
    return;
  }
  const prevLen = geo.morphAttributes.position?.length ?? 0;
  const posAttr = new THREE.BufferAttribute(posDelta, 3);
  const negAttr = new THREE.BufferAttribute(negDelta, 3);
  geo.morphTargetsRelative = true;
  if (prevLen === 2) {
    // Toggle count 2 -> 3 with a zero-weight dummy slot so WebGLMorphtargets disposes & rebuilds its DataArrayTexture.
    const dummy = new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3);
    geo.morphAttributes.position = [posAttr, negAttr, dummy];
  } else {
    geo.morphAttributes.position = [posAttr, negAttr];
  }
  mesh.updateMorphTargets();
  if (mesh.morphTargetInfluences) {
    for (let i = 0; i < mesh.morphTargetInfluences.length; i++) {
      mesh.morphTargetInfluences[i] = 0;
    }
  }
}

/**
 * Decides which side(s) of a two-sided GPU morph basis should be evaluated eagerly
 * on the first drag frame based on the initial pointer direction.
 */
export function resolveLazyMorphSide(
  initialDeltaHint: number | undefined,
  spanPos: number,
  spanNeg: number
): 'pos' | 'neg' | 'both' {
  if (initialDeltaHint === undefined || Math.abs(initialDeltaHint) <= 1e-6) return 'both';
  if (initialDeltaHint > 0) {
    return spanPos > 1e-5 ? 'pos' : spanNeg > 1e-5 ? 'neg' : 'both';
  }
  return spanNeg > 1e-5 ? 'neg' : spanPos > 1e-5 ? 'pos' : 'both';
}

interface ActiveGpuMorphSession {
  kind: 'morph' | 'heightScale';
  sliderPath: string;
  baseConfig: CharacterConfig;
  baseVal: number;
  loVal: number;
  hiVal: number;
  spanPos: number;
  spanNeg: number;
  baseStature: number;
  trackedMeshes: THREE.Mesh[];
  bodyMeshes: THREE.Mesh[];
  outlineMeshes: THREE.Mesh[];
  garmentMeshes: Array<{ mesh: THREE.Mesh; meta: MhcloMorphMeta }>;
  bodyRenderToCompact: Int32Array;
  basis: CachedBasisEntry | null;
}

interface CachedBasisEntry {
  baseCompact: Float32Array;
  baseFull: Float32Array;
  posCompactDelta: Float32Array | null;
  negCompactDelta: Float32Array | null;
  posFull: Float32Array | null;
  negFull: Float32Array | null;
  loVal: number;
  hiVal: number;
  spanPos: number;
  spanNeg: number;
}

interface CachedBaseAnchor {
  signature: string;
  compactPositions: Float32Array;
  fullPositions: Float32Array;
  garmentBaseCompact: Map<string, Float32Array>;
}

/**
 * Drives real-time 60 FPS GPU morph target deformation on `MPFB2_Body` and all
 * equipped MakeHuman clothing/hair/accessory meshes during slider drags.
 */
export class Mpfb2GpuMorphController {
  private session: ActiveGpuMorphSession | null = null;
  private basisCache = new Map<string, CachedBasisEntry>();
  private baseAnchorCache: CachedBaseAnchor | null = null;
  private lastConfigSignature = '';

  public isActiveFor(sliderPath: string): boolean {
    return this.session !== null && this.session.sliderPath === sliderPath;
  }

  public hasActiveSession(): boolean {
    return this.session !== null;
  }

  public invalidateCache(): void {
    this.basisCache.clear();
    this.baseAnchorCache = null;
    this.lastConfigSignature = '';
  }

  /**
   * Pre-warms the base compact & full positions on slider `pointerdown` so the
   * very first `pointermove` frame skips evaluating the anchor morph state.
   */
  public prewarmBaseAnchor(baseConfig: CharacterConfig, configSignature: string): void {
    if (baseConfig.artStyle !== 'mpfb2' || !isMpfb2Ready(baseConfig.mpfb2.rigPreset)) return;
    if (this.baseAnchorCache && this.baseAnchorCache.signature === configSignature) return;
    const baseFast = evaluateMpfb2CompactAndFullPositions(baseConfig, undefined, {
      skipRigBones: true,
    });
    this.baseAnchorCache = {
      signature: configSignature,
      compactPositions: baseFast.compactPositions,
      fullPositions: baseFast.fullPositions,
      garmentBaseCompact: new Map(),
    };
  }

  private getOrComputeBaseAnchor(
    baseConfig: CharacterConfig,
    configSignature: string
  ): CachedBaseAnchor {
    if (this.baseAnchorCache && this.baseAnchorCache.signature === configSignature) {
      return this.baseAnchorCache;
    }
    const baseFast = evaluateMpfb2CompactAndFullPositions(baseConfig, undefined, {
      skipRigBones: true,
    });
    const anchor: CachedBaseAnchor = {
      signature: configSignature,
      compactPositions: baseFast.compactPositions,
      fullPositions: baseFast.fullPositions,
      garmentBaseCompact: new Map(),
    };
    this.baseAnchorCache = anchor;
    return anchor;
  }

  private ensureBasisSide(
    basis: CachedBasisEntry,
    baseConfig: CharacterConfig,
    sliderPath: string,
    side: 'pos' | 'neg'
  ): boolean {
    if (side === 'pos' && basis.posCompactDelta !== null) return false;
    if (side === 'neg' && basis.negCompactDelta !== null) return false;

    const base = getMpfb2BaseMesh();
    const subLevel: 0 | 1 = baseConfig.mpfb2.subdivisionLevel === 1 ? 1 : 0;
    const subData = subLevel === 1 ? getMpfb2SubdivisionData(base) : undefined;
    const targetVertCount = subData ? subData.subdividedVertexCount : base.positions.length / 3;

    if (side === 'pos') {
      if (basis.spanPos <= 1e-5) {
        basis.posCompactDelta = new Float32Array(targetVertCount * 3);
        basis.posFull = basis.baseFull;
        return true;
      }
      const posConfig = patchNumericSliderPath(baseConfig, sliderPath, basis.hiVal);
      if (!posConfig) {
        basis.posCompactDelta = new Float32Array(targetVertCount * 3);
        basis.posFull = basis.baseFull;
        return true;
      }
      const posFast = evaluateMpfb2CompactAndFullPositions(posConfig, undefined, {
        skipRigBones: true,
      });
      const rawPosDelta = computeDeltaBuffer(posFast.compactPositions, basis.baseCompact);
      basis.posCompactDelta = subData
        ? evaluateCatmullClarkPositions(rawPosDelta, base.compactQuads, subData)
        : rawPosDelta;
      basis.posFull = posFast.fullPositions;
      return true;
    }

    if (basis.spanNeg <= 1e-5) {
      basis.negCompactDelta = new Float32Array(targetVertCount * 3);
      basis.negFull = basis.baseFull;
      return true;
    }
    const negConfig = patchNumericSliderPath(baseConfig, sliderPath, basis.loVal);
    if (!negConfig) {
      basis.negCompactDelta = new Float32Array(targetVertCount * 3);
      basis.negFull = basis.baseFull;
      return true;
    }
    const negFast = evaluateMpfb2CompactAndFullPositions(negConfig, undefined, {
      skipRigBones: true,
    });
    const rawNegDelta = computeDeltaBuffer(negFast.compactPositions, basis.baseCompact);
    basis.negCompactDelta = subData
      ? evaluateCatmullClarkPositions(rawNegDelta, base.compactQuads, subData)
      : rawNegDelta;
    basis.negFull = negFast.fullPositions;
    return true;
  }

  private installSessionMorphs(
    session: ActiveGpuMorphSession,
    basis: CachedBasisEntry,
    anchor: CachedBaseAnchor
  ): void {
    const bodyVertCount = session.bodyRenderToCompact.length;
    const bodyPosRenderDelta = basis.posCompactDelta
      ? expandCompactToRender(basis.posCompactDelta, session.bodyRenderToCompact)
      : new Float32Array(bodyVertCount * 3);
    const bodyNegRenderDelta = basis.negCompactDelta
      ? expandCompactToRender(basis.negCompactDelta, session.bodyRenderToCompact)
      : new Float32Array(bodyVertCount * 3);

    const trackedMeshes: THREE.Mesh[] = [];
    for (const bodyMesh of session.bodyMeshes) {
      installTwoSidedMorphAttributes(bodyMesh, bodyPosRenderDelta, bodyNegRenderDelta);
      trackedMeshes.push(bodyMesh);
    }

    const baseFullPositions = getMpfb2FullPositions();
    for (const { mesh, meta } of session.garmentMeshes) {
      let baseGarmentCompact = anchor.garmentBaseCompact.get(meta.meshId);
      if (!baseGarmentCompact) {
        baseGarmentCompact = evaluateMhcloCompactPositions(
          meta.binding,
          basis.baseFull,
          undefined,
          baseFullPositions
        );
        anchor.garmentBaseCompact.set(meta.meshId, baseGarmentCompact);
      }
      const gVertCount = meta.renderToCompact.length;
      let renderPosDelta: Float32Array;
      if (basis.posFull && basis.posFull !== basis.baseFull) {
        const posGarmentCompact = evaluateMhcloCompactPositions(
          meta.binding,
          basis.posFull,
          undefined,
          baseFullPositions
        );
        const rawPosGDelta = computeDeltaBuffer(posGarmentCompact, baseGarmentCompact);
        const refinedPosDelta = expandGarmentCompactWithMidpoints(rawPosGDelta, meta.midpointParents);
        renderPosDelta = expandCompactToRender(refinedPosDelta, meta.renderToCompact);
      } else {
        renderPosDelta = new Float32Array(gVertCount * 3);
      }

      let renderNegDelta: Float32Array;
      if (basis.negFull && basis.negFull !== basis.baseFull) {
        const negGarmentCompact = evaluateMhcloCompactPositions(
          meta.binding,
          basis.negFull,
          undefined,
          baseFullPositions
        );
        const rawNegGDelta = computeDeltaBuffer(negGarmentCompact, baseGarmentCompact);
        const refinedNegDelta = expandGarmentCompactWithMidpoints(rawNegGDelta, meta.midpointParents);
        renderNegDelta = expandCompactToRender(refinedNegDelta, meta.renderToCompact);
      } else {
        renderNegDelta = new Float32Array(gVertCount * 3);
      }

      installTwoSidedMorphAttributes(mesh, renderPosDelta, renderNegDelta);
      trackedMeshes.push(mesh);
    }

    for (const outlineMesh of session.outlineMeshes) {
      installTwoSidedMorphAttributes(outlineMesh, bodyPosRenderDelta, bodyNegRenderDelta);
      trackedMeshes.push(outlineMesh);
    }

    session.trackedMeshes = trackedMeshes;
  }

  /**
   * Starts (or reuses) a GPU morph session for `sliderPath` anchored at `baseConfig`.
   * Evaluates only the dragged direction eagerly when `initialDeltaHint` is provided,
   * cutting first-drag-frame CPU work in half.
   */
  public activateSession(
    root: THREE.Object3D,
    baseConfig: CharacterConfig,
    sliderPath: string,
    configSignature: string,
    initialDeltaHint?: number
  ): boolean {
    if (baseConfig.artStyle !== 'mpfb2' || !isMpfb2Ready(baseConfig.mpfb2.rigPreset)) {
      return false;
    }

    if (this.session && this.session.sliderPath === sliderPath) {
      return true;
    }

    // Reset any previous session before switching sliders
    this.reset(root);

    const baseVal = readNumericSliderPath(baseConfig, sliderPath);
    if (baseVal === null) return false;

    // Fast GPU root scale path for height slider (0.01ms per frame)
    if (sliderPath === 'body.height') {
      const baseStature = computeMpfb2BaseStature(baseConfig);
      this.session = {
        kind: 'heightScale',
        sliderPath,
        baseConfig,
        baseVal,
        loVal: baseVal,
        hiVal: baseVal,
        spanPos: 1,
        spanNeg: 1,
        baseStature,
        trackedMeshes: [],
        bodyMeshes: [],
        outlineMeshes: [],
        garmentMeshes: [],
        bodyRenderToCompact: new Int32Array(0),
        basis: null,
      };
      return true;
    }

    if (this.lastConfigSignature !== configSignature) {
      this.basisCache.clear();
      this.baseAnchorCache = null;
      this.lastConfigSignature = configSignature;
    }

    const base = getMpfb2BaseMesh();
    const subLevel: 0 | 1 = baseConfig.mpfb2.subdivisionLevel === 1 ? 1 : 0;
    const subData = subLevel === 1 ? getMpfb2SubdivisionData(base) : undefined;
    const bodyRenderToCompact = subData ? subData.renderToCompact : base.renderToCompact;
    const expectedVertCount = bodyRenderToCompact.length;

    const bodyMeshes: THREE.Mesh[] = [];
    const outlineMeshes: THREE.Mesh[] = [];
    const garmentMeshes: Array<{ mesh: THREE.Mesh; meta: MhcloMorphMeta }> = [];
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.userData.isOutline) {
        if ((obj.geometry.attributes.position?.count ?? 0) === expectedVertCount) {
          outlineMeshes.push(obj);
        }
        return;
      }
      if (obj.name === 'MPFB2_Body') {
        bodyMeshes.push(obj);
      } else if (obj.userData.mhcloMorphMeta) {
        garmentMeshes.push({ mesh: obj, meta: obj.userData.mhcloMorphMeta as MhcloMorphMeta });
      }
    });

    if (bodyMeshes.length === 0) return false;
    if ((bodyMeshes[0].geometry.attributes.position?.count ?? 0) !== expectedVertCount) {
      return false;
    }

    const anchor = this.getOrComputeBaseAnchor(baseConfig, configSignature);
    let basis = this.basisCache.get(sliderPath);
    if (!basis) {
      const bounds = resolveSliderSampleBounds(sliderPath, baseVal);
      if (bounds.spanPos <= 1e-5 && bounds.spanNeg <= 1e-5) return false;

      basis = {
        baseCompact: anchor.compactPositions,
        baseFull: anchor.fullPositions,
        posCompactDelta: null,
        negCompactDelta: null,
        posFull: null,
        negFull: null,
        loVal: bounds.loVal,
        hiVal: bounds.hiVal,
        spanPos: bounds.spanPos,
        spanNeg: bounds.spanNeg,
      };
      if (this.basisCache.size >= 16) {
        const oldest = this.basisCache.keys().next().value;
        if (oldest !== undefined) this.basisCache.delete(oldest);
      }
      this.basisCache.set(sliderPath, basis);
    }

    const side = resolveLazyMorphSide(initialDeltaHint, basis.spanPos, basis.spanNeg);
    if (side === 'pos' || side === 'both') {
      this.ensureBasisSide(basis, baseConfig, sliderPath, 'pos');
    }
    if (side === 'neg' || side === 'both') {
      this.ensureBasisSide(basis, baseConfig, sliderPath, 'neg');
    }

    const session: ActiveGpuMorphSession = {
      kind: 'morph',
      sliderPath,
      baseConfig,
      baseVal,
      loVal: basis.loVal,
      hiVal: basis.hiVal,
      spanPos: basis.spanPos,
      spanNeg: basis.spanNeg,
      baseStature: 1,
      trackedMeshes: [],
      bodyMeshes,
      outlineMeshes,
      garmentMeshes,
      bodyRenderToCompact,
      basis,
    };

    this.installSessionMorphs(session, basis, anchor);
    this.session = session;
    return true;
  }

  /**
   * Updates GPU morph target influences (or GPU height scale) in <0.05 ms with
   * zero CPU vertex iteration. Lazily fills the opposite morph side if the user
   * reverses across `baseVal` mid-drag.
   */
  public applyValue(root: THREE.Object3D, nextConfig: CharacterConfig): boolean {
    const s = this.session;
    if (!s) return false;

    if (s.kind === 'heightScale') {
      const nextStature = computeMpfb2BaseStature(nextConfig);
      const ratio = clamp(nextStature / Math.max(0.2, s.baseStature), 0.55, 1.6);
      root.scale.setScalar(ratio);
      return true;
    }

    const nextVal = readNumericSliderPath(nextConfig, s.sliderPath);
    if (nextVal === null) return false;
    const [wPos, wNeg] = computeTwoSidedMorphWeights(s.baseVal, nextVal, s.spanPos, s.spanNeg);

    if (s.basis && this.baseAnchorCache) {
      let needsReinstall = false;
      if (Math.abs(wPos) > 1e-6 && s.basis.posCompactDelta === null) {
        needsReinstall = this.ensureBasisSide(s.basis, s.baseConfig, s.sliderPath, 'pos') || needsReinstall;
      }
      if (Math.abs(wNeg) > 1e-6 && s.basis.negCompactDelta === null) {
        needsReinstall = this.ensureBasisSide(s.basis, s.baseConfig, s.sliderPath, 'neg') || needsReinstall;
      }
      if (needsReinstall) {
        this.installSessionMorphs(s, s.basis, this.baseAnchorCache);
      }
    }

    for (const mesh of s.trackedMeshes) {
      const inf = mesh.morphTargetInfluences;
      if (!inf || inf.length < 2) continue;
      inf[0] = wPos;
      inf[1] = wNeg;
      if (inf.length > 2) inf[2] = 0;
    }
    return true;
  }

  /**
   * Resets all active GPU morph influences and root scale back to neutral.
   */
  public reset(root: THREE.Object3D): void {
    if (this.session) {
      if (this.session.kind === 'heightScale') {
        root.scale.set(1, 1, 1);
      } else {
        for (const mesh of this.session.trackedMeshes) {
          const inf = mesh.morphTargetInfluences;
          if (!inf) continue;
          for (let i = 0; i < inf.length; i++) inf[i] = 0;
        }
      }
      this.session = null;
    } else if (
      root.scale.x !== 1 ||
      root.scale.y !== 1 ||
      root.scale.z !== 1
    ) {
      root.scale.set(1, 1, 1);
    }
  }
}
