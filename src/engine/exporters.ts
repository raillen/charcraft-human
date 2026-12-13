import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharacterConfig, ExportOptions } from '../types/character';
import { GENERATOR_VERSION } from '../core/prng';
import { BodyMetrics, HumanoidRig, buildExportAnimationClips, getExtraArmOutward } from './rigSystem';
import { getPoseCollisionSettings } from './anatomy/poseCollision';
import { MaterialSpec } from './shaderSystem';
import { generateFacialAtlasCanvas } from './textureGenerator';
import { disposeClonedMaterials } from './dispose';
import { getBakedMpfb2Body } from './styles/mpfb2/morph';
import { getBakedBody } from './styles/lowpolyres/morph';

export interface BodyMorphDelta {
  name: string;
  /** Per-render-vertex position deltas (full strength), matching the body geometry. */
  delta: Float32Array;
  influence: number;
}

const MPFB2_MORPH_PARAMS = [
  'ancestryAfrican',
  'ancestryAsian',
  'ancestryCaucasian',
  'proportions',
  'breastCupSize',
  'breastFirmness',
  'asymmetry',
] as const;

function bakeBodyPositions(config: CharacterConfig): Float32Array | null {
  try {
    if (config.artStyle === 'mpfb2') return getBakedMpfb2Body(config).positions;
    if (config.artStyle === 'lowpolyres') return getBakedBody(config).positions;
  } catch {
    return null;
  }
  return null;
}

function maxAbsDelta(delta: Float32Array): number {
  let m = 0;
  for (let i = 0; i < delta.length; i++) {
    const a = Math.abs(delta[i]);
    if (a > m) m = a;
  }
  return m;
}

/**
 * Builds full-strength blendshape deltas for every morph that is active in the
 * config: MPFB2 scalar params (delta vs param=0, normalized by param value) and
 * MakeHuman pack morph targets (delta between weight 1 and weight 0).
 * Returns [] when body data is unavailable (not loaded yet / proxy body).
 */
export function buildConfigMorphDeltas(config: CharacterConfig): BodyMorphDelta[] {
  if (config.mhpacks.enabled && config.mhpacks.proxyId) return [];
  const base = bakeBodyPositions(config);
  if (!base) return [];
  const out: BodyMorphDelta[] = [];

  const pushDelta = (name: string, altPositions: Float32Array, scale: number, influence: number) => {
    if (altPositions.length !== base.length || scale === 0) return;
    const delta = new Float32Array(base.length);
    for (let i = 0; i < base.length; i++) delta[i] = (base[i] - altPositions[i]) / scale;
    if (maxAbsDelta(delta) < 1e-6) return;
    out.push({ name, delta, influence });
  };

  if (config.artStyle === 'mpfb2') {
    for (const param of MPFB2_MORPH_PARAMS) {
      const value = config.mpfb2[param];
      if (!value || Math.abs(value) < 1e-4) continue;
      const alt = structuredClone(config);
      alt.mpfb2[param] = 0;
      const altPos = bakeBodyPositions(alt);
      if (altPos) pushDelta(param, altPos, value, value);
      if (out.length >= 24) return out;
    }
  }

  if (config.mhpacks.enabled) {
    for (const [targetId, weight] of Object.entries(config.mhpacks.morphTargets ?? {})) {
      if (!weight || Math.abs(weight) < 1e-4) continue;
      const alt1 = structuredClone(config);
      alt1.mhpacks.morphTargets = { ...alt1.mhpacks.morphTargets, [targetId]: 1 };
      const alt0 = structuredClone(config);
      const rest = { ...(alt0.mhpacks.morphTargets ?? {}) };
      delete rest[targetId];
      alt0.mhpacks.morphTargets = rest;
      const pos1 = bakeBodyPositions(alt1);
      const pos0 = bakeBodyPositions(alt0);
      if (!pos1 || !pos0 || pos1.length !== pos0.length) continue;
      const delta = new Float32Array(pos1.length);
      for (let i = 0; i < pos1.length; i++) delta[i] = pos1[i] - pos0[i];
      if (maxAbsDelta(delta) < 1e-6) continue;
      out.push({ name: targetId.split('/').pop() ?? targetId, delta, influence: weight });
      if (out.length >= 24) return out;
    }
  }
  return out;
}

const bumpNormalCache = new Map<string, THREE.CanvasTexture>();

/** Converts a bump (height) texture to a tangent-space normal map texture (browser only). */
function bumpTextureToNormal(tex: THREE.Texture, bumpScale: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cached = bumpNormalCache.get(tex.uuid);
  if (cached) return cached;
  const image = tex.image as { width?: number; height?: number } | undefined;
  const w = image?.width ?? 0;
  const h = image?.height ?? 0;
  if (!w || !h) return null;
  try {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const sctx = srcCanvas.getContext('2d');
    if (!sctx) return null;
    sctx.drawImage(tex.image as CanvasImageSource, 0, 0);
    const src = sctx.getImageData(0, 0, w, h).data;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const octx = outCanvas.getContext('2d');
    if (!octx) return null;
    const outImg = octx.createImageData(w, h);
    const strength = THREE.MathUtils.clamp(Math.abs(bumpScale) * 120, 0.4, 3);
    const lum = (x: number, y: number): number => {
      const cx = Math.min(w - 1, Math.max(0, x));
      const cy = Math.min(h - 1, Math.max(0, y));
      const i = (cy * w + cx) * 4;
      return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
        const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
        let nx = -dx;
        let ny = dy;
        let nz = 1;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        const o = (y * w + x) * 4;
        outImg.data[o] = (nx * 0.5 + 0.5) * 255;
        outImg.data[o + 1] = (ny * 0.5 + 0.5) * 255;
        outImg.data[o + 2] = (nz * 0.5 + 0.5) * 255;
        outImg.data[o + 3] = 255;
      }
    }
    octx.putImageData(outImg, 0, 0);
    const result = new THREE.CanvasTexture(outCanvas);
    result.colorSpace = THREE.NoColorSpace;
    if (bumpNormalCache.size >= 32) {
      const oldest = bumpNormalCache.keys().next().value as string;
      bumpNormalCache.get(oldest)?.dispose();
      bumpNormalCache.delete(oldest);
    }
    bumpNormalCache.set(tex.uuid, result);
    return result;
  } catch {
    return null;
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Clones the character scene into an export-safe standard PBR representation,
 * stripping viewport-only outlines and helpers, converting custom GLSL ShaderMaterials
 * into compatible MeshStandardMaterials (preserving textures/colors), preserving SkinnedMesh
 * bindings via SkeletonUtils.clone, and applying scale / mesh merging / material consolidation.
 */
export function prepareExportScene(
  root: THREE.Group,
  options: ExportOptions,
  morphs?: BodyMorphDelta[]
): { scene: THREE.Group; convertedCustomShaders: boolean } {
  root.updateMatrixWorld(true);

  // THREE.SkeletonHelper cannot be cloned via Object3D.clone() (new this.constructor() passes undefined).
  // Temporarily detach any SkeletonHelpers before SkeletonUtils.clone() and re-attach immediately after.
  const detachedHelpers: Array<{ helper: THREE.Object3D; parent: THREE.Object3D }> = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.SkeletonHelper && obj.parent) {
      detachedHelpers.push({ helper: obj, parent: obj.parent });
    }
  });
  for (const item of detachedHelpers) {
    item.parent.remove(item.helper);
  }

  let clone: THREE.Group;
  try {
    clone = SkeletonUtils.clone(root) as THREE.Group;
  } finally {
    for (const item of detachedHelpers) {
      item.parent.add(item.helper);
    }
  }
  clone.updateMatrixWorld(true);

  let convertedCustomShaders = false;
  const toRemove: THREE.Object3D[] = [];
  const consolidatedMaterialCache = new Map<string, THREE.MeshStandardMaterial>();

  clone.traverse((obj) => {
    if (obj instanceof THREE.SkeletonHelper || obj.userData.isOutline) {
      toRemove.push(obj);
      return;
    }

    if (obj instanceof THREE.Mesh) {
      const convertMat = (m: THREE.Material): THREE.Material => {
        const spec = m.userData?.spec as MaterialSpec | undefined;
        const isCustom = Boolean(m.userData?.isCustomShader);
        if (isCustom) convertedCustomShaders = true;

        const colorHex = spec?.color ?? '#CCCCCC';
        const map = options.includeTextures ? spec?.map ?? null : null;
        let normalMap = options.includeTextures ? spec?.normalMap ?? null : null;
        let convertedBumpNormal = false;
        if (!normalMap && options.includeTextures && spec?.bumpMap) {
          const converted = bumpTextureToNormal(spec.bumpMap, spec.bumpScale ?? 1);
          if (converted) {
            normalMap = converted;
            convertedBumpNormal = true;
          }
        }
        const roughness = spec?.roughness ?? 0.68;
        const metalness = spec?.metalness ?? 0.05;

        const vertexColors = Boolean(spec?.vertexColors);
        const side = spec?.side ?? THREE.FrontSide;
        const alphaTest = spec?.alphaTest ?? 0;

        if (options.consolidateMaterials) {
          const key = `${colorHex}|${map ? map.uuid : 'nomap'}|${normalMap ? normalMap.uuid : 'nonorm'}|${roughness}|${metalness}|${vertexColors ? 'vc' : 'novc'}|${side}|${alphaTest}`;
          const cached = consolidatedMaterialCache.get(key);
          if (cached) return cached;
          const std = new THREE.MeshStandardMaterial({
            color: map ? new THREE.Color('#ffffff') : new THREE.Color(colorHex),
            map,
            normalMap,
            ...(normalMap
              ? { normalScale: new THREE.Vector2(spec?.normalScale ?? 1, spec?.normalScale ?? 1) }
              : {}),
            roughness,
            metalness,
            vertexColors,
            side,
            alphaTest,
            transparent: Boolean(spec?.transparent || spec?.isGlass),
            opacity: spec?.opacity ?? 1.0,
          });
          consolidatedMaterialCache.set(key, std);
          return std;
        }

        if (convertedBumpNormal && !isCustom && options.includeTextures) {
          const cloned = (m as THREE.MeshStandardMaterial).clone();
          cloned.normalMap = normalMap;
          cloned.bumpMap = null;
          cloned.normalScale = new THREE.Vector2(spec?.normalScale ?? 1, spec?.normalScale ?? 1);
          cloned.needsUpdate = true;
          return cloned;
        }
        if (isCustom || !options.includeTextures) {
          return new THREE.MeshStandardMaterial({
            color: map ? new THREE.Color('#ffffff') : new THREE.Color(colorHex),
            map,
            normalMap,
            ...(normalMap
              ? { normalScale: new THREE.Vector2(spec?.normalScale ?? 1, spec?.normalScale ?? 1) }
              : {}),
            roughness,
            metalness,
            vertexColors,
            side,
            alphaTest,
            transparent: Boolean(spec?.transparent || spec?.isGlass),
            opacity: spec?.opacity ?? 1.0,
          });
        }
        return m.clone();
      };

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(convertMat);
      } else {
        obj.material = convertMat(obj.material);
      }

      // Blendshapes (GLB/GLTF only): attach config morph deltas to the body
      // mesh. Skipped when meshes will be merged into one static mesh.
      if (
        morphs &&
        morphs.length > 0 &&
        (obj.name === 'MPFB2_Body' || obj.name === 'LowPolyRes_Body') &&
        !(options.mergeMeshes && !options.includeRig) &&
        obj.geometry.attributes.position.count === morphs[0].delta.length / 3
      ) {
        const geo = obj.geometry.clone();
        geo.morphAttributes.position = morphs.map(
          (m) => new THREE.BufferAttribute(m.delta, 3)
        );
        (obj as THREE.Mesh).geometry = geo;
        obj.morphTargetDictionary = Object.fromEntries(morphs.map((m, i) => [m.name, i]));
        obj.morphTargetInfluences = morphs.map((m) => m.influence);
      }

      // Optional LOD vertex quantization / simplification for static low/medium LOD exports
      // Preserve skinIndex/skinWeight intact on SkinnedMesh exports
      if (options.optimizeGeometry && options.lodLevel !== 'high' && !(obj instanceof THREE.SkinnedMesh)) {
        const tolerance = options.lodLevel === 'low' ? 0.012 : 0.004;
        const nonIdx = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
        const welded = BufferGeometryUtils.mergeVertices(nonIdx, tolerance);
        welded.computeVertexNormals();
        nonIdx.dispose();
        obj.geometry = welded;
      }
    }
  });

  for (const r of toRemove) {
    r.parent?.remove(r);
  }

  // Apply engine-friendly scale factor
  const engineScale =
    options.targetEngine === 'unreal' ? 100 : options.scale;
  clone.scale.setScalar(engineScale);
  clone.updateMatrixWorld(true);

  // If mergeMeshes is selected (and rig is not required), bake into a single static group/mesh
  if (options.mergeMeshes && !options.includeRig) {
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    const vTmp = new THREE.Vector3();

    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
        const g = obj.geometry.clone();
        if (obj instanceof THREE.SkinnedMesh) {
          obj.skeleton.update();
          const pos = g.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            vTmp.fromBufferAttribute(pos, i);
            obj.applyBoneTransform(i, vTmp);
            pos.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
          }
          pos.needsUpdate = true;
          g.computeVertexNormals();
        }
        g.applyMatrix4(obj.matrixWorld);
        const nonIndexed = g.index ? g.toNonIndexed() : g;
        if (nonIndexed !== g) {
          g.dispose();
        }
        if (!nonIndexed.attributes.uv) {
          const count = nonIndexed.attributes.position.count;
          nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
        }
        // Strip extra attributes so mergeGeometries succeeds cleanly
        for (const attr of Object.keys(nonIndexed.attributes)) {
          if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
            nonIndexed.deleteAttribute(attr);
          }
        }
        geos.push(nonIndexed);
        mats.push(obj.material);
      }
    });
    if (geos.length > 0) {
      const merged = BufferGeometryUtils.mergeGeometries(geos, true);
      if (merged) {
        const container = new THREE.Group();
        container.name = options.fileName || 'PolyForgeCharacter';
        container.add(new THREE.Mesh(merged, mats));
        geos.forEach((g) => g.dispose());
        return { scene: container, convertedCustomShaders };
      }
    }
  }

  // OBJ has no skeleton support: bake any remaining SkinnedMesh into its posed geometry
  if (options.format === 'obj') {
    const vTmp = new THREE.Vector3();
    clone.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        obj.skeleton.update();
        const g = obj.geometry.clone();
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          vTmp.fromBufferAttribute(pos, i);
          obj.applyBoneTransform(i, vTmp);
          pos.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
        }
        pos.needsUpdate = true;
        g.computeVertexNormals();
        obj.geometry = g;
      }
    });
  }

  return { scene: clone, convertedCustomShaders };
}

export interface ExportResult {
  success: boolean;
  message: string;
  convertedShaders?: boolean;
}

export async function exportCharacterAsset(params: {
  rig: HumanoidRig;
  metrics: BodyMetrics;
  config: CharacterConfig;
  options: ExportOptions;
  capturePng: (transparent: boolean, resolution: number) => Promise<Blob | null>;
}): Promise<ExportResult> {
  const { rig, metrics, config, options, capturePng } = params;
  const safeBase = (options.fileName || config.seed || 'polyforge-character')
    .replace(/[^a-zA-Z0-9_-]/g, '_');

  if (options.format === 'json') {
    const payload = {
      schema: 'polyforge-character-v1',
      generatorVersion: GENERATOR_VERSION,
      exportedAt: new Date().toISOString(),
      seed: config.seed,
      config,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `${safeBase}.json`);
    return { success: true, message: `Parâmetros e seed exportados como ${safeBase}.json.` };
  }

  if (options.format === 'atlas') {
    const canvas = generateFacialAtlasCanvas(config.eyes.eyeColor, config.eyes.eyebrowColor);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return { success: false, message: 'Falha ao gerar textura PNG do atlas facial.' };
    triggerDownload(blob, `${safeBase}_facial_atlas.png`);
    return { success: true, message: `Atlas facial 1024×1024 exportado como ${safeBase}_facial_atlas.png.` };
  }

  if (options.format === 'png') {
    const blob = await capturePng(options.pngTransparent, options.pngResolution);
    if (!blob) return { success: false, message: 'Não foi possível capturar a imagem da viewport.' };
    triggerDownload(blob, `${safeBase}.png`);
    return { success: true, message: `Screenshot PNG exportado como ${safeBase}.png.` };
  }

  const morphs =
    (options.format === 'glb' || options.format === 'gltf') && options.includeMorphTargets !== false
      ? buildConfigMorphDeltas(config)
      : undefined;
  const { scene: exportScene, convertedCustomShaders } = prepareExportScene(rig.root, options, morphs);

  if (options.format === 'obj') {
    const exporter = new OBJExporter();
    const objText = exporter.parse(exportScene);
    disposeClonedMaterials(exportScene);
    const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, `${safeBase}.obj`);
    return {
      success: true,
      convertedShaders: convertedCustomShaders,
      message: `Malha OBJ exportada como ${safeBase}.obj.`,
    };
  }

  // GLB or GLTF
  const animations =
    options.includeRig && options.includeAnimations
      ? buildExportAnimationClips(
          rig,
          metrics,
          {
            gripLeft: config.rig.gripLeft > 1e-4 ? config.rig.gripLeft : undefined,
            gripRight: config.rig.gripRight > 1e-4 ? config.rig.gripRight : undefined,
            collision: getPoseCollisionSettings(config, rig),
            externalClipId: config.rig.externalClipId ?? undefined,
            externalRootMotion: config.rig.externalRootMotion,
          },
          config.body.posture,
          getExtraArmOutward(config)
        )
      : [];

  const exporter = new GLTFExporter();
  const binary = options.format === 'glb';

  return new Promise<ExportResult>((resolve) => {
    exporter.parse(
      exportScene,
      (result) => {
        disposeClonedMaterials(exportScene);
        if (binary && result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          triggerDownload(blob, `${safeBase}.glb`);
        } else {
          const json = JSON.stringify(result, null, 2);
          const blob = new Blob([json], { type: 'model/gltf+json' });
          triggerDownload(blob, `${safeBase}.gltf`);
        }
        resolve({
          success: true,
          convertedShaders: convertedCustomShaders,
          message: `Asset 3D exportado como ${safeBase}.${options.format}${
            convertedCustomShaders ? ' (shaders customizados convertidos para PBR padrão compatível).' : '.'
          }`,
        });
      },
      (err) => {
        disposeClonedMaterials(exportScene);
        resolve({
          success: false,
          message: `Erro na exportação ${options.format.toUpperCase()}: ${String(err)}`,
        });
      },
      {
        binary,
        animations,
        onlyVisible: true,
      }
    );
  });
}
