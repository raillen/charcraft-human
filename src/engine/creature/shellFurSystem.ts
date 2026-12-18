import * as THREE from 'three';
import { CreatureParams } from '../../types/character';
import { clamp } from '../../core/math';
import { getFurStrandAlphaTexture } from './proceduralTextures';

export interface ShellFurProfile {
  enabled: boolean;
  shellCount: number;
  maxLength: number;
  thickness: number;
  tileRepeat: number;
  gravity: number;
  baseColor: string;
  tipColor: string;
}

function adjustHexLightness(hex: string, delta: number, minL: number, maxL = 0.85): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, clamp(hsl.s * 0.96, 0, 0.82), clamp(hsl.l + delta, minL, maxL));
  return `#${c.getHexString()}`;
}

function mixHex(aHex: string, bHex: string, t: number): string {
  const a = new THREE.Color(aHex);
  const b = new THREE.Color(bHex);
  a.lerp(b, clamp(t, 0, 1));
  return `#${a.getHexString()}`;
}

/**
 * Resolves optimized adaptive shell-fur parameters per creature morphology and poly density
 * (inspired by `piellardj/fur-threejs`). Matches root/tip hues tightly to the character's
 * PBR skin palette with high-frequency strand tiling so fur reads as rich velvety pelt.
 */
export function resolveCreatureShellFurProfile(
  creature: CreatureParams | undefined,
  skinColorHex: string,
  polyDensity: number
): ShellFurProfile {
  if (!creature || creature.skinPattern !== 'fur' || creature.skinPatternIntensity <= 0.12) {
    return {
      enabled: false,
      shellCount: 0,
      maxLength: 0,
      thickness: 0,
      tileRepeat: 36,
      gravity: 0,
      baseColor: '#4c3a32',
      tipColor: '#6d5649',
    };
  }

  const qualityBoost = polyDensity > 1.2 ? 1 : polyDensity < 0.8 ? -1 : 0;
  const intensity = clamp(creature.skinPatternIntensity, 0, 1);

  if (creature.morphology === 'werewolf') {
    const baseBlend = mixHex(creature.skinPatternColor, skinColorHex, 0.65);
    return {
      enabled: true,
      shellCount: clamp(5 + qualityBoost, 3, 6),
      maxLength: 0.0082 * (0.75 + intensity * 0.30),
      thickness: 0.78,
      tileRepeat: 40,
      gravity: 0.0032,
      baseColor: adjustHexLightness(baseBlend, -0.02, 0.19, 0.56),
      tipColor: adjustHexLightness(skinColorHex, 0.055, 0.30, 0.68),
    };
  }

  if (creature.morphology === 'minotaur') {
    const baseBlend = mixHex(creature.skinPatternColor, skinColorHex, 0.45);
    return {
      enabled: true,
      shellCount: clamp(4 + qualityBoost, 3, 5),
      maxLength: 0.0056 * (0.75 + intensity * 0.28),
      thickness: 0.76,
      tileRepeat: 44,
      gravity: 0.0018,
      baseColor: adjustHexLightness(baseBlend, -0.04, 0.18, 0.42),
      tipColor: adjustHexLightness(skinColorHex, -0.02, 0.30, 0.50),
    };
  }

  if (creature.morphology === 'faun') {
    const baseBlend = mixHex(creature.skinPatternColor, '#6E4A32', 0.38);
    return {
      enabled: true,
      shellCount: clamp(5 + qualityBoost, 3, 6),
      maxLength: 0.0076 * (0.75 + intensity * 0.32),
      thickness: 0.78,
      tileRepeat: 42,
      gravity: 0.0024,
      baseColor: adjustHexLightness(baseBlend, -0.01, 0.19, 0.50),
      tipColor: adjustHexLightness(baseBlend, 0.08, 0.31, 0.62),
    };
  }

  return {
    enabled: false,
    shellCount: 0,
    maxLength: 0,
    thickness: 0,
    tileRepeat: 38,
    gravity: 0.002,
    baseColor: creature.skinPatternColor,
    tipColor: skinColorHex,
  };
}

function classifySkeletonBoneMasks(skeleton: THREE.Skeleton): {
  headBones: Set<number>;
  neckBones: Set<number>;
  handBones: Set<number>;
  footBones: Set<number>;
} {
  const headBones = new Set<number>();
  const neckBones = new Set<number>();
  const handBones = new Set<number>();
  const footBones = new Set<number>();

  skeleton.bones.forEach((b, idx) => {
    const n = b.name.toLowerCase();
    if (/(^|[_\s])head([_\s]|$)|jaw|eye|lid|brow|tongue|lip|cheek/.test(n)) {
      headBones.add(idx);
    } else if (/neck/.test(n)) {
      neckBones.add(idx);
    } else if (/hand|wrist|thumb|index|middle|ring|pinky|finger|metacarp/.test(n)) {
      handBones.add(idx);
    } else if (/foot|toe|ball|ankle/.test(n)) {
      footBones.add(idx);
    }
  });
  return { headBones, neckBones, handBones, footBones };
}

function smoothRange(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function evaluateFurMask(
  x: number,
  y: number,
  z: number,
  headWeight: number,
  neckWeight: number,
  handWeight: number,
  footWeight: number,
  hipY: number,
  neckY: number,
  ankleCutY: number,
  morphology: CreatureParams['morphology'],
  hasBottomGarment: boolean
): number {
  if (footWeight > 0.25) return 0;
  // Smooth feathered wrist taper instead of hard mid-forearm sleeve cutoff!
  const handFade = 1 - smoothRange(0.06, 0.36, handWeight);
  if (handFade <= 0.02) return 0;

  // Terminate strictly above the hoof/paw weld ring so ZERO fur specks hover over ankles/hooves!
  const minFurY = ankleCutY + 0.055;
  if (y < minFurY) return 0;
  const botFade = smoothRange(minFurY, minFurY + 0.10, y);

  if (morphology === 'faun') {
    const maxY = hasBottomGarment ? hipY - 0.10 : hipY + 0.03;
    if (y > maxY) return 0;
    const fadeTop = smoothRange(maxY, maxY - 0.12, y);
    return fadeTop * botFade * handFade;
  }

  if (morphology === 'minotaur') {
    if (headWeight > 0.14 || y > neckY + 0.05) return 0;
    const yNeckFade = smoothRange(neckY + 0.05, neckY - 0.16, y);
    const neckFade = (1 - smoothRange(0.08, 0.56, neckWeight) * (z > 0.008 ? 1 : 0.48)) * yNeckFade;
    const upperBoost = 0.80 + 0.20 * smoothRange(neckY - 0.28, neckY - 0.10, y);
    const backBoost = 0.86 + 0.14 * smoothRange(0.06, -0.06, z);
    // Smooth elliptical sternum/pectoral fade (replaces sharp rectangular box edge on chest!)
    const coreX = 1 - smoothRange(0.06, 0.18, Math.abs(x));
    const coreY = smoothRange(hipY + 0.02, hipY + 0.16, y) * (1 - smoothRange(neckY - 0.22, neckY - 0.06, y));
    const coreZ = smoothRange(0.02, 0.10, z);
    const frontCoreRelief = 1 - 0.34 * coreX * coreY * coreZ;
    return clamp(upperBoost * backBoost * neckFade * frontCoreRelief * botFade * handFade * 0.90, 0, 1);
  }

  // Werewolf: keep central snout/eyes/lips crisp while carpeting shoulders, back, chest, arms & legs!
  if (headWeight > 0.18 && z > 0.008) return 0;
  if (headWeight > 0.44 && y > neckY + 0.08) return 0;
  const shoulderMane = 0.90 + 0.14 * smoothRange(neckY - 0.26, neckY - 0.10, y) * (1 - smoothRange(neckY + 0.02, neckY + 0.09, y));
  const faceFade = 1 - smoothRange(0.08, 0.34, headWeight);
  return clamp(shoulderMane * faceFade * botFade * handFade, 0, 1);
}

export interface ShellFurBuildInput {
  bodyGeometry: THREE.BufferGeometry;
  skeleton: THREE.Skeleton;
  hipY: number;
  neckY: number;
  ankleCutY?: number;
  /** Minimum outward offset in meters so coarse L0 fur shells never slice through L1 subdivided body. */
  baseOffset?: number;
  hasBottomGarment?: boolean;
  creature: CreatureParams;
  skinColorHex: string;
  polyDensity: number;
}

/**
 * Builds a single-draw-call skinned multi-shell 3D fur mesh (`fur-threejs` technique)
 * using fine directional bristle tiling, harmonized root-to-tip pelt shading, vertex bone
 * masks (subdivision-safe!), tone-mapped sRGB output, and adaptive triangle budget caps.
 */
export function buildCreatureShellFurMesh(input: ShellFurBuildInput): THREE.SkinnedMesh | null {
  const profile = resolveCreatureShellFurProfile(
    input.creature,
    input.skinColorHex,
    input.polyDensity
  );
  if (!profile.enabled || profile.shellCount <= 0) return null;

  const srcPos = input.bodyGeometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const srcNorm = input.bodyGeometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const srcUv = input.bodyGeometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const srcSI = input.bodyGeometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const srcSW = input.bodyGeometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const srcIndex = input.bodyGeometry.getIndex();
  if (!srcPos || !srcNorm || !srcUv || !srcSI || !srcSW || !srcIndex) return null;

  const idxArr = srcIndex.array;
  const vertCount = srcPos.count;
  const { headBones, neckBones, handBones, footBones } = classifySkeletonBoneMasks(input.skeleton);
  const ankleCutY = input.ankleCutY ?? (input.creature.morphology === 'minotaur' ? 0.175 : 0.155);

  const maskPerVert = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    let hw = 0;
    let nw = 0;
    let handW = 0;
    let footW = 0;
    for (let k = 0; k < 4; k++) {
      const bi =
        k === 0 ? srcSI.getX(i) : k === 1 ? srcSI.getY(i) : k === 2 ? srcSI.getZ(i) : srcSI.getW(i);
      const bw =
        k === 0 ? srcSW.getX(i) : k === 1 ? srcSW.getY(i) : k === 2 ? srcSW.getZ(i) : srcSW.getW(i);
      if (bw <= 0) continue;
      if (headBones.has(bi)) hw += bw;
      else if (neckBones.has(bi)) nw += bw;
      else if (handBones.has(bi)) handW += bw;
      else if (footBones.has(bi)) footW += bw;
    }

    maskPerVert[i] = evaluateFurMask(
      srcPos.getX(i),
      srcPos.getY(i),
      srcPos.getZ(i),
      hw,
      nw,
      handW,
      footW,
      input.hipY,
      input.neckY,
      ankleCutY,
      input.creature.morphology,
      Boolean(input.hasBottomGarment)
    );
  }

  const keptTris: number[] = [];
  const usedMap = new Int32Array(vertCount).fill(-1);
  const compactVerts: number[] = [];

  const minFurY = ankleCutY + 0.055;
  for (let t = 0; t < idxArr.length; t += 3) {
    const a = idxArr[t];
    const b = idxArr[t + 1];
    const c = idxArr[t + 2];
    // STRICT: discard ANY triangle touching a masked-out ankle/foot/hand vertex so zero specks float near hooves!
    if (maskPerVert[a] <= 0.14 || maskPerVert[b] <= 0.14 || maskPerVert[c] <= 0.14) continue;
    if (srcPos.getY(a) < minFurY || srcPos.getY(b) < minFurY || srcPos.getY(c) < minFurY) continue;
    for (const v of [a, b, c]) {
      if (usedMap[v] === -1) {
        usedMap[v] = compactVerts.length;
        compactVerts.push(v);
      }
      keptTris.push(usedMap[v]);
    }
  }

  if (compactVerts.length < 3 || keptTris.length < 3) return null;

  const baseV = compactVerts.length;
  const baseT = keptTris.length;
  const triCountPerShell = baseT / 3;
  const budgetMaxShells = triCountPerShell > 40000 ? 2 : triCountPerShell > 24000 ? 3 : profile.shellCount;
  const shells = Math.max(2, Math.min(profile.shellCount, budgetMaxShells));

  const positions = new Float32Array(baseV * shells * 3);
  const normals = new Float32Array(baseV * shells * 3);
  const uvs = new Float32Array(baseV * shells * 2);
  const skinIndex = new Uint16Array(baseV * shells * 4);
  const skinWeight = new Float32Array(baseV * shells * 4);
  const layers = new Float32Array(baseV * shells);
  const furMasks = new Float32Array(baseV * shells);
  const indices = new Uint32Array(baseT * shells);

  for (let s = 0; s < shells; s++) {
    const layerVal = (s + 1) / shells;
    const vOff = s * baseV;
    const iOff = s * baseT;

    for (let k = 0; k < baseV; k++) {
      const sv = compactVerts[k];
      const dv = vOff + k;
      positions[dv * 3] = srcPos.getX(sv);
      positions[dv * 3 + 1] = srcPos.getY(sv);
      positions[dv * 3 + 2] = srcPos.getZ(sv);
      normals[dv * 3] = srcNorm.getX(sv);
      normals[dv * 3 + 1] = srcNorm.getY(sv);
      normals[dv * 3 + 2] = srcNorm.getZ(sv);
      uvs[dv * 2] = srcUv.getX(sv);
      uvs[dv * 2 + 1] = srcUv.getY(sv);
      skinIndex[dv * 4] = srcSI.getX(sv);
      skinIndex[dv * 4 + 1] = srcSI.getY(sv);
      skinIndex[dv * 4 + 2] = srcSI.getZ(sv);
      skinIndex[dv * 4 + 3] = srcSI.getW(sv);
      skinWeight[dv * 4] = srcSW.getX(sv);
      skinWeight[dv * 4 + 1] = srcSW.getY(sv);
      skinWeight[dv * 4 + 2] = srcSW.getZ(sv);
      skinWeight[dv * 4 + 3] = srcSW.getW(sv);
      layers[dv] = layerVal;
      furMasks[dv] = maskPerVert[sv];
    }

    for (let t = 0; t < baseT; t++) {
      indices[iOff + t] = keptTris[t] + vOff;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geo.setAttribute('aShellLayer', new THREE.BufferAttribute(layers, 1));
  geo.setAttribute('aFurMask', new THREE.BufferAttribute(furMasks, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const furTex = getFurStrandAlphaTexture(256);
  const baseOffset = input.baseOffset ?? 0.0012;
  const morph = input.creature.morphology;
  const albedoScale = morph === 'minotaur' ? 0.34 : morph === 'werewolf' ? 0.42 : 0.72;
  const satScale = morph === 'minotaur' ? 0.62 : morph === 'werewolf' ? 0.45 : 0.82;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uFurMap: { value: furTex },
      uBaseColor: { value: new THREE.Color(profile.baseColor) },
      uTipColor: { value: new THREE.Color(profile.tipColor) },
      uAlbedoScale: { value: albedoScale },
      uSatScale: { value: satScale },
      uFurLength: { value: profile.maxLength },
      uBaseOffset: { value: baseOffset },
      uMinFurY: { value: minFurY },
      uTileRepeat: { value: profile.tileRepeat },
      uGravity: { value: profile.gravity },
      uThickness: { value: profile.thickness },
      uTime: { value: 0 },
      uLightDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uLightColor: { value: new THREE.Color('#fff7eb') },
      uRimColor: { value: new THREE.Color('#d2dff2') },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>

      attribute float aShellLayer;
      attribute float aFurMask;

      uniform float uFurLength;
      uniform float uBaseOffset;
      uniform float uGravity;
      uniform float uTime;

      varying vec2 vUv;
      varying float vLayer;
      varying float vMask;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vLayer = aShellLayer;
        vMask = aFurMask;

        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>

        #include <begin_vertex>
        float edgeTaper = smoothstep(0.14, 0.72, aFurMask);
        float outDist = (uBaseOffset * edgeTaper + uFurLength * aShellLayer * edgeTaper);
        transformed += normalize(objectNormal) * outDist;

        #include <skinning_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float tipBend = aShellLayer * aShellLayer * aFurMask;
        wp.y -= uGravity * tipBend;
        wp.x += sin(uTime * 1.5 + wp.y * 5.5 + wp.z * 3.0) * 0.001 * tipBend;

        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * transformedNormal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uFurMap;
      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      uniform float uAlbedoScale;
      uniform float uSatScale;
      uniform float uMinFurY;
      uniform float uTileRepeat;
      uniform float uThickness;
      uniform vec3 uLightDir;
      uniform vec3 uLightColor;
      uniform vec3 uRimColor;

      varying vec2 vUv;
      varying float vLayer;
      varying float vMask;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        if (vMask < 0.16) discard;
        if (vWorldPos.y < uMinFurY) discard;

        vec2 fuv = vUv * uTileRepeat;
        float strand = texture2D(uFurMap, fuv).r;
        // Smooth edge feathering melts fur naturally into skin at wrists, ankles, hem, and neck yoke!
        float edgeFade = smoothstep(0.16, 0.80, vMask);
        float coreThreshold = mix(0.14, 0.66, vLayer) / max(0.5, uThickness);
        float threshold = mix(0.86, coreThreshold, edgeFade);
        if (strand < threshold) discard;

        float ao = mix(0.62, 1.0, pow(vLayer, 0.72));
        float microShade = 0.86 + strand * 0.22;
        vec3 baseCol = mix(uBaseColor, uTipColor, smoothstep(0.18, 0.96, vLayer)) * microShade;
        float lum = dot(baseCol, vec3(0.2126, 0.7152, 0.0722));
        baseCol = mix(vec3(lum), baseCol, uSatScale) * uAlbedoScale;

        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uLightDir);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Calibrated PBR-matched lighting so shell fur blends seamlessly with dark chocolate & charcoal skin!
        float ndl = clamp((dot(N, L) + 0.48) / 1.48, 0.0, 1.0);
        float hemi = 0.5 + 0.5 * N.y;
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * (0.14 + 0.28 * vLayer);

        vec3 lit = baseCol * ao * (mix(0.26, 0.40, hemi) + 0.68 * ndl * uLightColor);
        lit += mix(baseCol, uRimColor, 0.22) * rim * 0.14;

        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.FrontSide,
    depthWrite: true,
    transparent: false,
  });
  mat.userData.isShellFur = true;

  const furMesh = new THREE.SkinnedMesh(geo, mat);
  furMesh.name = `CreatureShellFur_${input.creature.morphology}`;
  furMesh.castShadow = false;
  furMesh.receiveShadow = false;
  furMesh.frustumCulled = false;
  furMesh.userData.noOutline = true;
  furMesh.userData.isShellFur = true;
  furMesh.bind(input.skeleton, new THREE.Matrix4());
  return furMesh;
}

export function updateShellFurUniforms(
  root: THREE.Object3D,
  timeSec: number,
  lightDir?: THREE.Vector3,
  lightColor?: THREE.Color,
  rimColor?: THREE.Color
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.userData.isShellFur) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.ShaderMaterial) || !mat.userData.isShellFur) return;
    if (mat.uniforms.uTime) mat.uniforms.uTime.value = timeSec;
    if (lightDir && mat.uniforms.uLightDir) (mat.uniforms.uLightDir.value as THREE.Vector3).copy(lightDir);
    if (lightColor && mat.uniforms.uLightColor) (mat.uniforms.uLightColor.value as THREE.Color).copy(lightColor);
    if (rimColor && mat.uniforms.uRimColor) (mat.uniforms.uRimColor.value as THREE.Color).copy(rimColor);
  });
}
