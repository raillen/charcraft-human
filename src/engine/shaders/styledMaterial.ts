import * as THREE from 'three';
import { ShaderParams } from '../../types/character';
import { createMatCapTexture } from '../textureGenerator';
import { DEFAULT_SCENE_LIGHT_STATE, MaterialSpec, SceneLightState } from './types';
import { CUSTOM_FRAGMENT_SHADER, CUSTOM_VERTEX_SHADER } from './glsl';
import { shaderIdToMode } from './shaderMode';

const WHITE_PIXEL_TEX = (() => {
  const data = new Uint8Array([255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
})();

/**
 * Alpha-to-coverage makes three.js drop its OPAQUE define, so alpha-tested
 * cards (hair, lashes, lace) write their fractional texture alpha into the
 * framebuffer. Our canvas is created with `alpha: true`, so those texels let the
 * page behind the canvas bleed through as bright streaks along every card edge.
 * Keep colour as a plain overwrite (coverage already antialiases the edge) but
 * accumulate alpha additively: over an opaque background it saturates to 1,
 * while a transparent-background export still gets the real coverage.
 */
function keepFramebufferAlphaOpaque(mat: THREE.Material): void {
  if (!mat.alphaToCoverage || mat.transparent) return;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.ZeroFactor;
  mat.blendEquationAlpha = THREE.AddEquation;
  mat.blendSrcAlpha = THREE.OneFactor;
  mat.blendDstAlpha = THREE.OneFactor;
}

/** Pulls outer clothing layers toward the camera in depth (see MaterialSpec.layerOffset). */
function applyLayerOffset(mat: THREE.Material, spec: MaterialSpec): void {
  const layer = spec.layerOffset ?? 0;
  if (layer <= 0) return;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -layer;
  mat.polygonOffsetUnits = -layer * 4;
}

export function createStyledMaterial(
  spec: MaterialSpec,
  shader: ShaderParams,
  wireframeGlobal: boolean,
  lightState: SceneLightState = DEFAULT_SCENE_LIGHT_STATE
): THREE.Material {
  const active = shader.activeShader;
  const wireframe = wireframeGlobal || active === 'wireframe';

  // Optical glass / sunglasses visor handling
  if (spec.isGlass) {
    const glassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.color),
      roughness: 0.14,
      metalness: 0.28,
      transparent: true,
      opacity: spec.opacity ?? 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      wireframe,
    });
    glassMat.userData.spec = spec;
    return glassMat;
  }

  // Standard PBR, Flat Shading, or Wireframe use Three's PBR pipeline
  if (active === 'standard' || active === 'flat' || active === 'wireframe') {
    const usePhysical =
      active === 'standard' &&
      (spec.roughnessMap !== undefined ||
        spec.sheen !== undefined ||
        spec.clearcoat !== undefined ||
        spec.specularIntensity !== undefined ||
        spec.ior !== undefined);

    const commonParams: THREE.MeshStandardMaterialParameters = {
      color: spec.map ? new THREE.Color('#ffffff') : new THREE.Color(spec.color),
      map: spec.map ?? null,
      normalMap: spec.normalMap ?? null,
      ...(spec.normalMap
        ? { normalScale: new THREE.Vector2(spec.normalScale ?? 1, spec.normalScale ?? 1) }
        : {}),
      aoMap: spec.aoMap ?? null,
      roughnessMap: spec.roughnessMap ?? null,
      bumpMap: spec.bumpMap ?? null,
      bumpScale: spec.bumpScale ?? 0.015,
      roughness: spec.roughness ?? 0.66,
      metalness: spec.metalness ?? 0.05,
      flatShading: active === 'flat' || Boolean(spec.flatShading),
      transparent: Boolean(spec.transparent),
      opacity: spec.opacity ?? 1.0,
      side: spec.side ?? THREE.FrontSide,
      vertexColors: Boolean(spec.vertexColors),
      alphaTest: spec.alphaTest ?? 0,
      alphaToCoverage: Boolean(spec.alphaToCoverage),
      depthWrite: spec.depthWrite ?? !spec.transparent,
      wireframe,
    };

    const mat = usePhysical
      ? new THREE.MeshPhysicalMaterial({
          ...commonParams,
          sheen: spec.sheen ?? 0,
          sheenColor: new THREE.Color(spec.sheenColor ?? '#ffffff'),
          sheenRoughness: spec.sheenRoughness ?? 0.6,
          clearcoat: spec.clearcoat ?? 0,
          clearcoatRoughness: spec.clearcoatRoughness ?? 0.1,
          specularIntensity: spec.specularIntensity ?? 0.5,
          ior: spec.ior ?? 1.5,
        })
      : new THREE.MeshStandardMaterial(commonParams);

    keepFramebufferAlphaOpaque(mat);
    applyLayerOffset(mat, spec);
    mat.userData.spec = spec;
    return mat;
  }

  const mode = shaderIdToMode(active);
  const hasMap = Boolean(spec.map);
  const hasBump = Boolean(spec.bumpMap);
  const isRetroPs1 = active === 'retro_ps1';

  const uniforms: Record<string, THREE.IUniform> = {
    uMode: { value: mode },
    uColor: { value: hasMap ? new THREE.Color('#ffffff') : new THREE.Color(spec.color) },
    uMap: { value: spec.map ?? WHITE_PIXEL_TEX },
    uHasMap: { value: hasMap ? 1.0 : 0.0 },
    uBumpMap: { value: spec.bumpMap ?? WHITE_PIXEL_TEX },
    uHasBump: { value: hasBump ? 1.0 : 0.0 },
    uBumpScale: { value: spec.bumpScale ?? 0.012 },
    uMatCap: { value: createMatCapTexture() },
    uLightDir: { value: lightState.keyDir.clone() },
    uKeyColor: { value: lightState.keyColor.clone() },
    uFillSkyColor: { value: lightState.fillSkyColor.clone() },
    uFillGroundColor: { value: lightState.fillGroundColor.clone() },
    uRimColor: { value: lightState.rimColor.clone() },
    uLightIntensity: { value: shader.lightIntensity },
    uShadowSteps: { value: shader.shadowSteps },
    uSaturation: { value: shader.saturation },
    uContrast: { value: shader.contrast },
    uDithering: { value: shader.dithering },
    uGrain: { value: shader.grain },
    uPosterize: { value: shader.posterize },
    uSpecular: { value: shader.specularStrength },
    uRoughness: { value: spec.roughness ?? 0.65 },
    uMetalness: { value: spec.metalness ?? 0.05 },
    uIsSkin: { value: spec.isSkin ? 1.0 : 0.0 },
    uIsHair: { value: spec.isHair ? 1.0 : 0.0 },
    uVirtualRes: { value: shader.virtualResolution },
    uAoStrength: { value: shader.aoStrength },
    uVertexSnap: { value: isRetroPs1 ? Math.max(0.25, shader.ps1VertexSnap) : 0.0 },
    uAffineWarp: { value: isRetroPs1 ? shader.ps1AffineWarp : 0.0 },
    uJitter: { value: isRetroPs1 ? shader.ps1Jitter : 0.0 },
    uTime: { value: 0 },
    uOpacity: { value: spec.opacity ?? 1.0 },
    uAlphaTest: { value: spec.alphaTest ?? 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: CUSTOM_VERTEX_SHADER,
    fragmentShader: CUSTOM_FRAGMENT_SHADER,
    transparent: Boolean(spec.transparent),
    side: spec.side ?? THREE.FrontSide,
    vertexColors: Boolean(spec.vertexColors),
    wireframe,
  });

  applyLayerOffset(mat, spec);
  mat.userData.spec = spec;
  mat.userData.isCustomShader = true;
  return mat;
}
