import * as THREE from 'three';
import { getTintedHairTexture } from './hairTint';
import { CharacterConfig, MhPackSlotId } from '../../types/character';
import type { ModuleBuildContext, ModuleSlot } from '../builders/context';
import type { HumanoidRig } from '../rigSystem';
import type { Hm08BodySupport } from '../styles/types';
import {
  collectActiveMhPackMeshes,
  getLoadedMhPackBinding,
  getLoadedMhPackObj,
  getLoadedMhPackTexture,
  getMhPackProxyMeta,
  getMhPackSkinMeta,
  type ActiveMhPackSelection,
} from './assetLoader';
import {
  buildBodySurfaceAccel,
  computeConservativeGarmentOcclusion,
  refineCoarseGarmentMesh,
  resolveGarmentBodyClearance,
  resolveLayeredGarmentClearance,
  resolvePosedGarmentClearance,
  transferGarmentCompactWeightMaps,
  type FittedGarmentLayer,
  type InnerWeightSurface,
  type SurfaceAccel,
} from './garmentClearance';
import {
  computeMhcloCompactWeightMaps,
  evaluateMhcloCompactPositions,
  interpolateMhcloSkinWeights,
  packAndExpandCanonicalMaps,
} from './mhcloFitter';
import { buildExpandedRenderNormals } from './objParser';
import type {
  MhcloBindingData,
  MhPackMaterial,
  MhPackMeshAsset,
  ParsedObjMesh,
} from './types';

function expandCompactBufferToRender(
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

const LAYER_FIT_SLOTS = new Set<MhPackSlotId>([
  'top',
  'bottom',
  'dress',
  'suit',
  'underwear',
  'footwear',
  'gloves',
  'hat',
  'facewear',
  'accessory',
]);

const BODY_OCCLUDING_SLOTS = new Set<MhPackSlotId>([
  'top',
  'bottom',
  'dress',
  'suit',
  'underwear',
  'footwear',
  'gloves',
]);

export interface MhPackGarmentMorphMeta {
  meshId: string;
  binding: MhcloBindingData;
  renderToCompact: Int32Array;
  midpointParents?: Int32Array;
  compactTriangles: Uint32Array;
}

export interface MhPackPreparedPass {
  geometriesById: Map<string, THREE.BufferGeometry>;
  morphMetaById?: Map<string, MhPackGarmentMorphMeta>;
  deletedGlobalVerts: Uint8Array | null;
}

function filterRenderIndicesByHiddenCompact(
  indices: Uint32Array,
  renderToCompact: Int32Array,
  hiddenCompactVerts: Uint8Array | undefined
): Uint32Array {
  if (!hiddenCompactVerts) return indices;
  const kept: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i];
    const ib = indices[i + 1];
    const ic = indices[i + 2];
    const ca = renderToCompact[ia];
    const cb = renderToCompact[ib];
    const cc = renderToCompact[ic];
    if (
      hiddenCompactVerts[ca] &&
      hiddenCompactVerts[cb] &&
      hiddenCompactVerts[cc]
    ) {
      continue;
    }
    kept.push(ia, ib, ic);
  }
  return new Uint32Array(kept);
}

function buildBufferGeometryFromCompactState(
  obj: ParsedObjMesh,
  compactPos: Float32Array,
  skinIndex: Uint16Array,
  skinWeight: Float32Array,
  hiddenCompactVerts?: Uint8Array
): THREE.BufferGeometry {
  const renderPos = expandCompactBufferToRender(compactPos, obj.renderToCompact);
  const renderNormals = buildExpandedRenderNormals(
    compactPos,
    obj.compactTriangles,
    obj.renderToCompact
  );
  const filteredIndices = filterRenderIndicesByHiddenCompact(
    obj.indices,
    obj.renderToCompact,
    hiddenCompactVerts
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(renderPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(renderNormals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(obj.uvs, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geo.setIndex(new THREE.BufferAttribute(filteredIndices, 1));
  const vertCount = renderPos.length / 3;
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [
    new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3),
    new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3),
  ];
  return geo;
}

function fitGarmentState(
  obj: ParsedObjMesh,
  binding: MhcloBindingData,
  support: Hm08BodySupport,
  mhSlot: MhPackSlotId | undefined,
  bodyAccel: SurfaceAccel | null | undefined,
  subdivisionDelta:
    | { subdividedOriginalPositions: Float32Array; globalToCompact: Int32Array }
    | undefined
): {
  obj: ParsedObjMesh;
  compactPos: Float32Array;
  fallbackMaps: Array<Map<number, number>>;
} {
  const initialPos = evaluateMhcloCompactPositions(
    binding,
    support.fullPositions,
    subdivisionDelta,
    support.baseFullPositions
  );
  const initialMaps = computeMhcloCompactWeightMaps(binding, support.globalCanonicalWeights);
  if (!mhSlot || !bodyAccel) {
    return { obj, compactPos: initialPos, fallbackMaps: initialMaps };
  }

  const refined = refineCoarseGarmentMesh(obj, initialPos, initialMaps, mhSlot);
  resolveGarmentBodyClearance(refined.compactPos, refined.obj.compactTriangles, mhSlot, bodyAccel);
  return {
    obj: refined.obj,
    compactPos: refined.compactPos,
    fallbackMaps: refined.mhcloMaps,
  };
}

function buildSkinnedAssetGeometry(
  obj: ParsedObjMesh,
  binding: MhcloBindingData,
  support: Hm08BodySupport,
  meta?: MhPackMeshAsset,
  bodyAccel?: SurfaceAccel | null
): THREE.BufferGeometry {
  const subdivisionDelta =
    support.bodySurface?.subdividedOriginalPositions
      ? {
          subdividedOriginalPositions: support.bodySurface.subdividedOriginalPositions,
          globalToCompact: support.globalToCompact,
        }
      : undefined;

  if (meta && bodyAccel && LAYER_FIT_SLOTS.has(meta.slot)) {
    const fitted = fitGarmentState(obj, binding, support, meta.slot, bodyAccel, subdivisionDelta);
    const weightMaps = transferGarmentCompactWeightMaps(
      fitted.compactPos,
      fitted.obj.compactTriangles,
      binding,
      support,
      bodyAccel,
      meta.slot,
      fitted.fallbackMaps
    );
    const { skinIndex, skinWeight } = packAndExpandCanonicalMaps(
      weightMaps,
      fitted.obj.renderToCompact
    );
    return buildBufferGeometryFromCompactState(
      fitted.obj,
      fitted.compactPos,
      skinIndex,
      skinWeight
    );
  }

  const compactPos = evaluateMhcloCompactPositions(
    binding,
    support.fullPositions,
    subdivisionDelta,
    support.baseFullPositions
  );
  const { skinIndex, skinWeight } = interpolateMhcloSkinWeights(
    binding,
    support.globalCanonicalWeights,
    obj.renderToCompact
  );
  return buildBufferGeometryFromCompactState(obj, compactPos, skinIndex, skinWeight);
}

/**
 * Fits all active clothing/footwear/accessory layers cleanly against the live rendered
 * body surface (`mpfb2` L0/L1 or `lowpolyres`), resolves garment-to-garment layering and
 * footwear cuff tucking, transfers surface-matched skinning weights, verifies joint-flexion
 * clearance across test poses, and computes explicit + conservative interior body occlusion.
 */
export function prepareMhPackGarmentPass(
  config: CharacterConfig,
  support: Hm08BodySupport,
  totalGlobalVertices = 19158,
  rig?: HumanoidRig
): MhPackPreparedPass {
  const geometriesById = new Map<string, THREE.BufferGeometry>();
  const morphMetaById = new Map<string, MhPackGarmentMorphMeta>();
  if (!config.mhpacks.enabled) {
    return { geometriesById, morphMetaById, deletedGlobalVerts: null };
  }

  const selections = collectActiveMhPackMeshes(config);
  if (selections.length === 0) {
    return { geometriesById, morphMetaById, deletedGlobalVerts: null };
  }

  const bodyAccel = support.bodySurface
    ? buildBodySurfaceAccel(support.bodySurface)
    : null;
  const subdivisionDelta =
    support.bodySurface?.subdividedOriginalPositions
      ? {
          subdividedOriginalPositions: support.bodySurface.subdividedOriginalPositions,
          globalToCompact: support.globalToCompact,
        }
      : undefined;

  interface LayerEntry {
    layer: FittedGarmentLayer;
    obj: ParsedObjMesh;
    fallbackMaps: Array<Map<number, number>>;
  }

  const garmentEntries: LayerEntry[] = [];
  const entryByLayer = new Map<FittedGarmentLayer, LayerEntry>();
  const extraDeleteBindings: MhcloBindingData[] = [];

  for (const selection of selections) {
    const { mesh: meta, material } = selection;
    const obj = getLoadedMhPackObj(meta.obj);
    const binding = getLoadedMhPackBinding(meta.mhclo);
    if (!obj || !binding || obj.compactVertexCount !== binding.vertexCount) {
      continue;
    }

    if (!LAYER_FIT_SLOTS.has(meta.slot)) {
      if (binding.deleteVerts.length > 0) extraDeleteBindings.push(binding);
      continue;
    }

    const fitted = fitGarmentState(obj, binding, support, meta.slot, bodyAccel, subdivisionDelta);
    const hasAlphaCutout =
      material.alphaCutout !== undefined ? material.alphaCutout : material.alphaToCoverage;
    // Alpha-cutout cloth (lace dresses) still occludes the body for practical
    // purposes; only genuinely translucent materials let skin show through.
    const isOpaque =
      material.opacity >= 0.99 && (!material.transparent || hasAlphaCutout);

    const entry: LayerEntry = {
      obj: fitted.obj,
      fallbackMaps: fitted.fallbackMaps,
      layer: {
        meshId: meta.id,
        slot: SLOT_TO_MODULE_SLOT[meta.slot] as 'top' | 'bottom' | 'footwear' | 'accessories',
        mhSlot: meta.slot,
        zDepth: binding.zDepth,
        binding,
        compactPos: fitted.compactPos,
        compactTriangles: fitted.obj.compactTriangles,
        renderToCompact: fitted.obj.renderToCompact,
        isOpaque,
        canOccludeBody: BODY_OCCLUDING_SLOTS.has(meta.slot),
      },
    };
    garmentEntries.push(entry);
    entryByLayer.set(entry.layer, entry);
  }

  const layers = garmentEntries.map((entry) => entry.layer);
  const layerResult =
    bodyAccel && layers.length > 0 ? resolveLayeredGarmentClearance(layers, bodyAccel) : null;

  if (layerResult && bodyAccel) {
    for (let oi = 0; oi < layerResult.sortedLayers.length; oi++) {
      const layer = layerResult.sortedLayers[oi];
      const entry = entryByLayer.get(layer)!;
      const innerSurfaces: InnerWeightSurface[] = [];
      for (const ii of layerResult.coveredByIndex[oi]) {
        const innerLayer = layerResult.sortedLayers[ii];
        if (innerLayer.weightMaps) {
          innerSurfaces.push({
            accel: layerResult.layerAccels[ii],
            weightMaps: innerLayer.weightMaps,
          });
        }
      }
      layer.weightMaps = transferGarmentCompactWeightMaps(
        layer.compactPos,
        layer.compactTriangles,
        layer.binding,
        support,
        bodyAccel,
        layer.mhSlot,
        entry.fallbackMaps,
        innerSurfaces.length > 0 ? innerSurfaces : undefined
      );
    }
  } else {
    for (const entry of garmentEntries) {
      entry.layer.weightMaps = bodyAccel
        ? transferGarmentCompactWeightMaps(
            entry.layer.compactPos,
            entry.layer.compactTriangles,
            entry.layer.binding,
            support,
            bodyAccel,
            entry.layer.mhSlot,
            entry.fallbackMaps
          )
        : entry.fallbackMaps;
    }
  }

  if (bodyAccel && rig && layers.length > 0) {
    const anyMoved = resolvePosedGarmentClearance(layers, support, bodyAccel, rig);
    if (anyMoved && layers.length > 1) {
      resolveLayeredGarmentClearance(layers, bodyAccel);
    }
  }

  for (const entry of garmentEntries) {
    const { layer, obj, fallbackMaps } = entry;
    const weightMaps = layer.weightMaps ?? fallbackMaps;
    const { skinIndex, skinWeight } = packAndExpandCanonicalMaps(
      weightMaps,
      obj.renderToCompact
    );
    geometriesById.set(
      layer.meshId,
      buildBufferGeometryFromCompactState(
        obj,
        layer.compactPos,
        skinIndex,
        skinWeight,
        layer.hiddenCompactVerts
      )
    );
    morphMetaById.set(layer.meshId, {
      meshId: layer.meshId,
      binding: layer.binding,
      renderToCompact: obj.renderToCompact,
      midpointParents: obj.midpointParents,
      compactTriangles: obj.compactTriangles,
    });
  }

  let deletedGlobalVerts: Uint8Array | null = null;
  if (!config.rig.showBaseMesh) {
    deletedGlobalVerts = computeConservativeGarmentOcclusion(
      layers,
      support,
      totalGlobalVertices
    );

    if (extraDeleteBindings.length > 0) {
      const mask = deletedGlobalVerts ?? new Uint8Array(totalGlobalVertices);
      let anyExtra = deletedGlobalVerts !== null;
      for (const b of extraDeleteBindings) {
        for (let i = 0; i < b.deleteVerts.length; i++) {
          const gi = b.deleteVerts[i];
          if (gi >= 0 && gi < totalGlobalVertices) {
            mask[gi] = 1;
            anyExtra = true;
          }
        }
      }
      deletedGlobalVerts = anyExtra ? mask : null;
    }
  }

  return { geometriesById, morphMetaById, deletedGlobalVerts };
}

/**
 * Depth-layer rank per slot. Skinned garments are fitted a few millimetres off
 * the body, but under animation the gap can collapse at bends (elbows, hips,
 * shoulders) and the skin or an inner layer pokes through as flickering
 * stripes. A small per-layer polygon offset keeps the outer layer winning.
 */
const GARMENT_LAYER_RANK: Partial<Record<MhPackSlotId, number>> = {
  underwear: 1,
  bottom: 2,
  footwear: 2,
  gloves: 2,
  top: 3,
  dress: 3,
  suit: 3,
  hat: 3,
  eyewear: 4,
  facewear: 4,
  accessory: 4,
};

function createMaterialFromMhPack(
  ctx: ModuleBuildContext,
  slot: MhPackSlotId,
  mat: MhPackMaterial,
  isDefaultMaterial = true
): THREE.Material {
  const { config, wireframe } = ctx;
  const sourceDiffuse = mat.diffuseTexture ? getLoadedMhPackTexture(mat.diffuseTexture) : null;
  // Default hair materials follow the character's hair color (strand detail kept);
  // explicitly chosen color variants (e.g. "ash", "black") keep their own texture.
  const diffuseMap =
    slot === 'hair' && isDefaultMaterial && sourceDiffuse
      ? getTintedHairTexture(sourceDiffuse, config.hair.primaryColor) ?? sourceDiffuse
      : sourceDiffuse;
  const normalMap = mat.normalTexture ? getLoadedMhPackTexture(mat.normalTexture) : null;
  const bumpMap = !normalMap && mat.bumpTexture ? getLoadedMhPackTexture(mat.bumpTexture) : null;

  const isAlphaCutoutSlot =
    slot === 'eyelashes' ||
    slot === 'eyebrows' ||
    slot === 'facialhair';
  const hasAlphaCutout =
    mat.alphaCutout !== undefined ? mat.alphaCutout : mat.alphaToCoverage;
  const isTranslucentGlass =
    mat.transparent && mat.opacity < 0.96 && !isAlphaCutoutSlot;
  const useAlphaTest =
    Boolean(diffuseMap) &&
    !isTranslucentGlass &&
    (hasAlphaCutout || mat.transparent || isAlphaCutoutSlot);

  const fallbackColor = mat.diffuseColor;

  if (slot === 'hair') {
    // Hair cards: matte-ish fibers with a soft sheen instead of a glossy
    // dielectric, which lit every card edge seen at grazing angles as a white
    // streak (the "plastic helmet" look). Alpha-to-coverage softens card edges.
    const hairTint = new THREE.Color(config.hair.primaryColor);
    const sheenColor = '#' + hairTint.clone().lerp(new THREE.Color('#ffffff'), 0.35).getHexString();
    const hairMat = ctx.makeMat(
      {
        color: diffuseMap ? mat.diffuseColor : config.hair.primaryColor,
        map: diffuseMap,
        normalMap,
        normalScale: (mat.normalIntensity ?? 1.0) * 0.6,
        bumpMap,
        bumpScale: 0.006,
        roughness: Math.max(0.62, Math.min(0.85, mat.roughness + 0.2)),
        metalness: 0,
        sheen: 0.55,
        sheenColor,
        sheenRoughness: 0.42,
        specularIntensity: 0.22,
        transparent: false,
        opacity: 1.0,
        alphaTest: diffuseMap ? 0.42 : 0,
        alphaToCoverage: Boolean(diffuseMap),
        depthWrite: true,
        side: THREE.DoubleSide,
        isHair: true,
      },
      config,
      wireframe
    );
    if (hairMat instanceof THREE.MeshStandardMaterial) {
      // Reflections from the studio environment map were the main source of the glossy look.
      hairMat.envMapIntensity = 0.35;
    }
    return hairMat;
  }

  return ctx.makeMat(
    {
      color: fallbackColor,
      map: diffuseMap,
      normalMap,
      normalScale: mat.normalIntensity ?? 1.0,
      bumpMap,
      bumpScale: 0.012,
      roughness: mat.roughness,
      metalness: slot === 'eyewear' || slot === 'accessory' ? 0.14 : 0.04,
      transparent: isTranslucentGlass,
      opacity: isTranslucentGlass ? mat.opacity : 1.0,
      alphaTest: useAlphaTest ? 0.35 : 0,
      alphaToCoverage: useAlphaTest && hasAlphaCutout,
      depthWrite: !isTranslucentGlass,
      side: !mat.backfaceCull || isAlphaCutoutSlot || useAlphaTest ? THREE.DoubleSide : THREE.FrontSide,
      layerOffset: GARMENT_LAYER_RANK[slot] ?? 0,
    },
    config,
    wireframe
  );
}

/**
 * Collects all `hm08` global vertex indices hidden beneath equipped MakeHuman
 * clothing/footwear/gloves so covered skin triangles are omitted cleanly on
 * BOTH `mpfb2` and `lowpolyres`.
 */
export function collectMhPackDeletedGlobalVerts(
  config: CharacterConfig,
  totalGlobalVertices = 19158
): Uint8Array | null {
  if (!config.mhpacks.enabled || config.rig.showBaseMesh) return null;
  const active = collectActiveMhPackMeshes(config);
  if (active.length === 0) return null;

  let anyDeleted = false;
  const mask = new Uint8Array(totalGlobalVertices);
  for (const { mesh } of active) {
    const binding = getLoadedMhPackBinding(mesh.mhclo);
    if (!binding || binding.deleteVerts.length === 0) continue;
    for (let i = 0; i < binding.deleteVerts.length; i++) {
      const gi = binding.deleteVerts[i];
      if (gi >= 0 && gi < totalGlobalVertices) {
        mask[gi] = 1;
        anyDeleted = true;
      }
    }
  }
  return anyDeleted ? mask : null;
}

/**
 * Quad rings of skin kept visible inside every garment opening. Body skin is
 * removed under clothes to avoid poke-through, but a cut that ends exactly at
 * the collar/cuff edge opens see-through gaps as soon as the neck or wrist moves
 * relative to the fabric (and on heavier morphs that stretch the hem).
 */
const OCCLUSION_EROSION_RINGS = 1;

/**
 * Marks body quads whose 4 corners are all deleted, then erodes that hidden
 * region by `rings` quads from every visible border so openings keep a margin.
 */
export function computeHiddenBodyQuads(
  compactQuads: Uint32Array,
  compactToGlobal: Int32Array,
  deletedGlobal: Uint8Array,
  rings: number
): Uint8Array {
  const quadCount = compactQuads.length / 4;
  const hidden = new Uint8Array(quadCount);
  for (let q = 0; q < quadCount; q++) {
    const qOff = q * 4;
    let all = true;
    for (let k = 0; k < 4; k++) {
      const g = compactToGlobal[compactQuads[qOff + k]];
      if (g < 0 || deletedGlobal[g] !== 1) {
        all = false;
        break;
      }
    }
    if (all) hidden[q] = 1;
  }
  if (rings <= 0) return hidden;
  let vertCount = 0;
  for (let i = 0; i < compactQuads.length; i++) {
    if (compactQuads[i] + 1 > vertCount) vertCount = compactQuads[i] + 1;
  }
  const exposed = new Uint8Array(vertCount);
  for (let r = 0; r < rings; r++) {
    exposed.fill(0);
    for (let q = 0; q < quadCount; q++) {
      if (hidden[q]) continue;
      const qOff = q * 4;
      exposed[compactQuads[qOff]] = 1;
      exposed[compactQuads[qOff + 1]] = 1;
      exposed[compactQuads[qOff + 2]] = 1;
      exposed[compactQuads[qOff + 3]] = 1;
    }
    for (let q = 0; q < quadCount; q++) {
      if (!hidden[q]) continue;
      const qOff = q * 4;
      if (
        exposed[compactQuads[qOff]] ||
        exposed[compactQuads[qOff + 1]] ||
        exposed[compactQuads[qOff + 2]] ||
        exposed[compactQuads[qOff + 3]]
      ) {
        hidden[q] = 0;
      }
    }
  }
  return hidden;
}

/**
 * Filters `hm08` body triangle indices to hide faces whose original vertices are
 * all covered by equipped MakeHuman clothing. Works for both level-0 `hm08`
 * (`lowpolyres` and `mpfb2` subdiv=0) and level-1 Catmull-Clark (`mpfb2` subdiv=1).
 */
export function filterBodyIndicesByDeletedVerts(
  indices: Uint32Array,
  renderToCompact: Int32Array,
  compactToGlobal: Int32Array,
  deletedGlobal: Uint8Array | null | undefined,
  subdivisionLevel: 0 | 1,
  compactQuads?: Uint32Array
): Uint32Array {
  if (!deletedGlobal) return indices;

  if (subdivisionLevel === 1 && compactQuads) {
    const quadCount = compactQuads.length / 4;
    // Each original quad maps to 8 triangles (24 indices) in subdivisionLevel 1
    if (indices.length === quadCount * 24) {
      const hidden = computeHiddenBodyQuads(compactQuads, compactToGlobal, deletedGlobal, OCCLUSION_EROSION_RINGS);
      const kept: number[] = [];
      for (let q = 0; q < quadCount; q++) {
        if (hidden[q]) continue;
        const idxBase = q * 24;
        for (let k = 0; k < 24; k++) {
          kept.push(indices[idxBase + k]);
        }
      }
      return new Uint32Array(kept);
    }
  }

  const triCount = Math.floor(indices.length / 3);
  const hidden = new Uint8Array(triCount);
  let maxCompactIdx = 0;
  for (let i = 0; i < renderToCompact.length; i++) {
    if (renderToCompact[i] > maxCompactIdx) maxCompactIdx = renderToCompact[i];
  }
  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    const r0 = indices[i];
    const r1 = indices[i + 1];
    const r2 = indices[i + 2];
    const c0 = renderToCompact[r0];
    const c1 = renderToCompact[r1];
    const c2 = renderToCompact[r2];
    const g0 = c0 >= 0 && c0 < compactToGlobal.length ? compactToGlobal[c0] : -1;
    const g1 = c1 >= 0 && c1 < compactToGlobal.length ? compactToGlobal[c1] : -1;
    const g2 = c2 >= 0 && c2 < compactToGlobal.length ? compactToGlobal[c2] : -1;
    if (
      g0 >= 0 &&
      g1 >= 0 &&
      g2 >= 0 &&
      deletedGlobal[g0] === 1 &&
      deletedGlobal[g1] === 1 &&
      deletedGlobal[g2] === 1
    ) {
      hidden[t] = 1;
    }
  }

  // Keep a 1-ring visible skin border inside every garment opening (collar, cuff, hem)
  // matching L1 computeHiddenBodyQuads so coarse L0 triangles never punch see-through gaps.
  if (OCCLUSION_EROSION_RINGS > 0 && triCount > 0) {
    const exposed = new Uint8Array(maxCompactIdx + 1);
    for (let r = 0; r < OCCLUSION_EROSION_RINGS; r++) {
      exposed.fill(0);
      for (let t = 0; t < triCount; t++) {
        if (hidden[t]) continue;
        const i = t * 3;
        const c0 = renderToCompact[indices[i]];
        const c1 = renderToCompact[indices[i + 1]];
        const c2 = renderToCompact[indices[i + 2]];
        if (c0 >= 0) exposed[c0] = 1;
        if (c1 >= 0) exposed[c1] = 1;
        if (c2 >= 0) exposed[c2] = 1;
      }
      for (let t = 0; t < triCount; t++) {
        if (!hidden[t]) continue;
        const i = t * 3;
        const c0 = renderToCompact[indices[i]];
        const c1 = renderToCompact[indices[i + 1]];
        const c2 = renderToCompact[indices[i + 2]];
        if ((c0 >= 0 && exposed[c0]) || (c1 >= 0 && exposed[c1]) || (c2 >= 0 && exposed[c2])) {
          hidden[t] = 0;
        }
      }
    }
  }

  const kept: number[] = [];
  for (let t = 0; t < triCount; t++) {
    if (hidden[t]) continue;
    const i = t * 3;
    kept.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  return new Uint32Array(kept);
}

/**
 * Resolves an active MakeHuman Pack skin texture material if selected in `config.mhpacks.skinId`.
 */
export function resolveMhPackSkinTextures(
  config: CharacterConfig
): { map: THREE.Texture; normalMap?: THREE.Texture; roughness: number } | null {
  if (!config.mhpacks.enabled || !config.mhpacks.skinId) return null;
  const skin = getMhPackSkinMeta(config.mhpacks.skinId);
  if (!skin?.material.diffuseTexture) return null;
  const map = getLoadedMhPackTexture(skin.material.diffuseTexture);
  if (!map) return null;
  const normalMap = skin.material.normalTexture
    ? getLoadedMhPackTexture(skin.material.normalTexture) ?? undefined
    : undefined;
  return {
    map,
    normalMap,
    roughness: skin.material.roughness,
  };
}

/**
 * Fits and builds a MakeHuman `.proxy` substitute body mesh when `config.mhpacks.proxyId`
 * is active, returning `true` if built cleanly.
 */
export function buildMhPackProxyBody(
  ctx: ModuleBuildContext,
  support: Hm08BodySupport,
  fallbackSkinTex: THREE.Texture
): boolean {
  const { config, wireframe } = ctx;
  if (!config.mhpacks.enabled || !config.mhpacks.proxyId || config.rig.showBaseMesh) {
    return false;
  }
  const proxyMeta = getMhPackProxyMeta(config.mhpacks.proxyId);
  if (!proxyMeta) return false;
  const obj = getLoadedMhPackObj(proxyMeta.obj);
  const binding = getLoadedMhPackBinding(proxyMeta.proxy);
  if (!obj || !binding || obj.compactVertexCount !== binding.vertexCount) return false;

  ctx.clear('body');
  ctx.rig.root.updateWorldMatrix(true, true);
  const geo = buildSkinnedAssetGeometry(obj, binding, support);
  const packSkin = resolveMhPackSkinTextures(config);
  const skinMat = ctx.makeMat(
    {
      color: '#ffffff',
      map: packSkin?.map ?? fallbackSkinTex,
      normalMap: packSkin?.normalMap ?? null,
      roughness: packSkin?.roughness ?? config.materials.skinRoughness,
      metalness: 0.02,
      isSkin: true,
    },
    config,
    wireframe
  );
  const mesh = new THREE.SkinnedMesh(geo, skinMat);
  mesh.name = `MHProxy_${proxyMeta.slug}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
  const group = new THREE.Group();
  group.add(mesh);
  ctx.addOutline(group, config);
  ctx.register('body', ctx.rig.root, group);
  return true;
}

const SLOT_TO_MODULE_SLOT: Record<MhPackSlotId, ModuleSlot> = {
  hair: 'hair',
  eyebrows: 'head',
  eyelashes: 'head',
  eyes: 'head',
  teeth: 'head',
  tongue: 'head',
  facialhair: 'head',
  top: 'top',
  suit: 'top',
  dress: 'top',
  underwear: 'bottom',
  bottom: 'bottom',
  footwear: 'footwear',
  hat: 'accessories',
  gloves: 'accessories',
  eyewear: 'accessories',
  facewear: 'accessories',
  accessory: 'accessories',
};

/**
 * Fits and attaches all MakeHuman Pack meshes assigned to a given `ModuleSlot`
 * (`hair`, `top`, `bottom`, `footwear`, `accessories`, or `head` face details)
 * onto BOTH `mpfb2` and `lowpolyres`.
 */
export function buildMhPackModuleSlot(
  ctx: ModuleBuildContext,
  moduleSlot: ModuleSlot,
  support: Hm08BodySupport,
  clearFirst = true,
  preparedPass?: MhPackPreparedPass
): number {
  if (clearFirst) ctx.clear(moduleSlot);
  if (!ctx.config.mhpacks.enabled) return 0;

  const selections = collectActiveMhPackMeshes(ctx.config).filter(
    ({ mesh }) => SLOT_TO_MODULE_SLOT[mesh.slot] === moduleSlot
  );
  if (selections.length === 0) return 0;

  ctx.rig.root.updateWorldMatrix(true, true);
  const group = new THREE.Group();
  group.name = `MHPack_${moduleSlot}`;
  group.userData.moduleSlot = moduleSlot;

  const fallbackAccel =
    !preparedPass && support.bodySurface
      ? buildBodySurfaceAccel(support.bodySurface)
      : null;

  let builtCount = 0;
  for (const selection of selections) {
    const built = buildSelectionMesh(ctx, selection, support, preparedPass, fallbackAccel);
    if (built) {
      group.add(built);
      builtCount++;
    }
  }

  if (builtCount === 0) return 0;

  // Skip outline clones on alpha-cutout hair/lashes/brows so outline shells don't outline cards
  const allowOutline = moduleSlot !== 'hair' && moduleSlot !== 'head';
  if (allowOutline) {
    ctx.addOutline(group, ctx.config, 0.8);
  }
  ctx.register(moduleSlot, ctx.rig.root, group);
  return builtCount;
}

function buildSelectionMesh(
  ctx: ModuleBuildContext,
  selection: ActiveMhPackSelection,
  support: Hm08BodySupport,
  preparedPass?: MhPackPreparedPass,
  fallbackAccel?: SurfaceAccel | null
): THREE.SkinnedMesh | null {
  const { mesh: meta, material } = selection;
  const preparedGeo = preparedPass?.geometriesById.get(meta.id);
  const preparedMeta = preparedPass?.morphMetaById?.get(meta.id);
  let geo: THREE.BufferGeometry | undefined = preparedGeo;
  let morphMeta = preparedMeta;

  if (!geo) {
    const obj = getLoadedMhPackObj(meta.obj);
    const binding = getLoadedMhPackBinding(meta.mhclo);
    if (!obj || !binding || obj.compactVertexCount !== binding.vertexCount) {
      return null;
    }
    geo = buildSkinnedAssetGeometry(obj, binding, support, meta, fallbackAccel);
    morphMeta = {
      meshId: meta.id,
      binding,
      renderToCompact: obj.renderToCompact,
      midpointParents: obj.midpointParents,
      compactTriangles: obj.compactTriangles,
    };
  }

  const threeMat = createMaterialFromMhPack(
    ctx,
    meta.slot,
    material,
    !meta.defaultMaterialId || meta.defaultMaterialId === material.id
  );
  const skinned = new THREE.SkinnedMesh(geo, threeMat);
  skinned.name = `MH_${meta.slot}_${meta.slug}`;
  skinned.castShadow = meta.slot !== 'eyelashes' && meta.slot !== 'eyebrows';
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;
  if (morphMeta) {
    skinned.userData.mhcloMorphMeta = morphMeta;
  }
  skinned.bind(ctx.rig.skeleton, new THREE.Matrix4());
  return skinned;
}
