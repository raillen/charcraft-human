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
  options: ExportOptions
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
        const normalMap = options.includeTextures ? spec?.normalMap ?? null : null;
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

  const { scene: exportScene, convertedCustomShaders } = prepareExportScene(rig.root, options);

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
