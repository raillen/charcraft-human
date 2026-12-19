import * as THREE from 'three';
import { CreatureParams } from '../../types/character';
import { getHairCardStrandTexture } from './proceduralTextures';
import { FaceLandmarks } from '../anatomy/landmarks';

/**
 * Creates a Kajiya-Kay anisotropic hair & fur card ShaderMaterial inspired by
 * `AEspinosaDev/Three-Hair`. Supports tangent-aligned primary/secondary specular bands,
 * alpha-cutout tapered fur strands, and warm rim backlight with zero transparency sorting bugs.
 */
export function createAnisotropicHairCardMaterial(
  baseColorHex: string,
  tipColorHex: string,
  roughness = 0.48
): THREE.ShaderMaterial {
  const strandTex = getHairCardStrandTexture(128);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uStrandMap: { value: strandTex },
      uRootColor: { value: new THREE.Color(baseColorHex) },
      uTipColor: { value: new THREE.Color(tipColorHex) },
      uLightDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uLightColor: { value: new THREE.Color('#fff7eb') },
      uRimColor: { value: new THREE.Color('#d2dff2') },
      uRoughness: { value: roughness },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;

      attribute vec3 aHairTangent;

      uniform float uTime;

      void main() {
        vUv = uv;
        vec3 pos = position;
        float sway = uv.y * uv.y;
        pos.x += sin(uTime * 1.45 + pos.y * 9.0 + pos.z * 6.0) * 0.0028 * sway;

        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vWorldTangent = normalize(mat3(modelMatrix) * aHairTangent);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uStrandMap;
      uniform vec3 uRootColor;
      uniform vec3 uTipColor;
      uniform vec3 uLightDir;
      uniform vec3 uLightColor;
      uniform vec3 uRimColor;
      uniform float uRoughness;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;

      float kajiyaSpec(vec3 T, vec3 H, float power) {
        float dotTH = dot(T, H);
        float sinTH = sqrt(max(0.0, 1.0 - dotTH * dotTH));
        float dirAtten = smoothstep(-1.0, 0.0, dotTH);
        return dirAtten * pow(sinTH, power);
      }

      void main() {
        vec4 tex = texture2D(uStrandMap, vUv);
        if (tex.a < 0.36) discard;

        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 T = normalize(vWorldTangent);
        vec3 L = normalize(uLightDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 H = normalize(L + V);

        float strandLum = tex.r;
        float rootToTip = clamp(vUv.y, 0.0, 1.0);
        vec3 albedo = mix(uRootColor, uTipColor, smoothstep(0.1, 0.92, rootToTip)) * (0.68 + strandLum * 0.54);

        // Soft Kajiya-Kay shifted primary & warm secondary hair highlights
        float shift1 = (strandLum - 0.5) * 0.14 + 0.06;
        float shift2 = (strandLum - 0.5) * 0.16 - 0.09;
        vec3 T1 = normalize(T + N * shift1);
        vec3 T2 = normalize(T + N * shift2);
        float specPow1 = mix(72.0, 22.0, uRoughness);
        float specPow2 = mix(34.0, 12.0, uRoughness);
        float s1 = kajiyaSpec(T1, H, specPow1) * 0.22;
        float s2 = kajiyaSpec(T2, H, specPow2) * 0.14;

        float wrapDiff = clamp((dot(N, L) + 0.62) / 1.62, 0.0, 1.0);
        float hemi = 0.5 + 0.5 * N.y;
        float ao = mix(0.68, 1.04, smoothstep(0.0, 0.42, rootToTip));
        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.8) * 0.30;

        vec3 col = albedo * ao * (mix(0.32, 0.46, hemi) + 0.72 * wrapDiff * uLightColor)
                 + uLightColor * s1 * 0.42
                 + mix(uTipColor, uLightColor, 0.32) * s2 * 0.62
                 + mix(albedo, uRimColor, 0.30) * rim * 0.34;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
    depthWrite: true,
    transparent: false,
  });
  mat.userData.isAnisotropicHair = true;
  return mat;
}

/**
 * Generates a single arched tapered hair/mane card with tangent attribute along V.
 */
function buildArchedHairCard(
  root: THREE.Vector3,
  dir: THREE.Vector3,
  right: THREE.Vector3,
  length: number,
  width: number,
  archDrop: number,
  segs = 5
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const tangents: number[] = [];
  const indices: number[] = [];

  const fwd = dir.clone().normalize();
  const rVec = right.clone().normalize();
  const outNormal = new THREE.Vector3().crossVectors(rVec, fwd).normalize();

  for (let i = 0; i <= segs; i++) {
    const v = i / segs;
    const curvePos = root
      .clone()
      .addScaledVector(fwd, length * v)
      .addScaledVector(outNormal, Math.sin(v * Math.PI * 0.75) * length * 0.05)
      .add(new THREE.Vector3(0, -archDrop * v * v, 0));

    const tan = fwd
      .clone()
      .multiplyScalar(length)
      .addScaledVector(outNormal, Math.cos(v * Math.PI * 0.85) * length * 0.10)
      .add(new THREE.Vector3(0, -2 * archDrop * v, 0))
      .normalize();

    const halfW = width * 0.5 * (1.0 - v * 0.48);
    for (let j = 0; j <= 1; j++) {
      const u = j;
      const sideOffset = (u - 0.5) * 2 * halfW;
      positions.push(
        curvePos.x + rVec.x * sideOffset,
        curvePos.y + rVec.y * sideOffset,
        curvePos.z + rVec.z * sideOffset
      );
      uvs.push(u, v);
      tangents.push(tan.x, tan.y, tan.z);
    }
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b);
    indices.push(b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aHairTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merges static non-skinned hair card geometries sharing one material into a single draw call.
 */
function mergeCardGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : 0;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const tangents = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const tan = g.attributes.aHairTangent as THREE.BufferAttribute;
    const idx = g.index;
    positions.set(pos.array as Float32Array, vOff * 3);
    normals.set(nor.array as Float32Array, vOff * 3);
    uvs.set(uv.array as Float32Array, vOff * 2);
    tangents.set(tan.array as Float32Array, vOff * 3);
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[iOff + i] = idx.getX(i) + vOff;
      }
      iOff += idx.count;
    }
    vOff += pos.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('aHairTangent', new THREE.BufferAttribute(tangents, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Builds sculpted volumetric beast mane / neck ruff / cheek hackle cards anchored tightly
 * to the skull crown, occipital ridge, jawline, and neck yoke so Werewolf & Minotaur
 * have lush fur silhouettes with zero floating cardboard strips.
 */
export function buildBeastManeAndRuffGroup(
  creature: CreatureParams,
  lm: FaceLandmarks,
  cranium: { center: [number, number, number]; radii: [number, number, number] },
  baseColorHex: string,
  tipColorHex: string
): THREE.Group | null {
  if (creature.morphology !== 'werewolf' && creature.morphology !== 'minotaur') {
    return null;
  }

  const group = new THREE.Group();
  group.name = `CreatureManeRuff_${creature.morphology}`;
  const geos: THREE.BufferGeometry[] = [];
  const [cx, cy, cz] = cranium.center;
  const [rx, ry, rz] = cranium.radii;

  if (creature.morphology === 'werewolf') {
    // 2 staggered crown/brow-to-occiput fur hackle rows hugging the sloping wolf skull
    const crownRows = [
      { zOff: 0.24, yMul: 0.78, len: 0.088, w: 0.052, drop: 0.052, count: 13 },
      { zOff: -0.02, yMul: 0.88, len: 0.112, w: 0.058, drop: 0.078, count: 15 },
    ];
    for (const row of crownRows) {
      for (let i = 0; i < row.count; i++) {
        const u = i / (row.count - 1);
        const lat = (u - 0.5) * 2.0;
        const angle = lat * 0.92;
        const root = new THREE.Vector3(
          cx + Math.sin(angle) * rx * 0.64,
          cy + ry * (row.yMul - Math.abs(lat) * 0.24),
          cz + Math.cos(angle) * rz * row.zOff - 0.014
        );
        const dir = new THREE.Vector3(Math.sin(angle) * 0.24, -0.18 - Math.abs(lat) * 0.26, -0.96).normalize();
        const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
        if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
        const len = row.len + (1 - Math.abs(lat)) * 0.026;
        geos.push(buildArchedHairCard(root, dir, right, len, row.w, row.drop, 5));
      }
    }

    // Lush compact wolf nape & shoulder-yoke hackles hugging the occiput & neck cleanly
    const napeLayers = [
      { yOff: 0.44, rMul: 0.80, len: 0.082, w: 0.056, count: 15, drop: 0.058 },
      { yOff: 0.16, rMul: 0.85, len: 0.098, w: 0.062, count: 17, drop: 0.074 },
      { yOff: -0.14, rMul: 0.89, len: 0.104, w: 0.064, count: 17, drop: 0.078 },
    ];
    for (const layer of napeLayers) {
      for (let i = 0; i < layer.count; i++) {
        const u = i / (layer.count - 1);
        const ang = Math.PI * 0.68 + u * Math.PI * 1.64 - Math.PI * 0.5;
        const sx = Math.sin(ang);
        const sz = Math.cos(ang);
        if (sz > 0.12) continue;
        const root = new THREE.Vector3(
          cx + sx * rx * layer.rMul,
          cy + ry * layer.yOff,
          cz + sz * rz * 0.82 - 0.010
        );
        const dir = new THREE.Vector3(sx * 0.18, -0.82, sz * 0.54).normalize();
        const right = new THREE.Vector3(sz, 0, -sx).normalize();
        geos.push(buildArchedHairCard(root, dir, right, layer.len, layer.w, layer.drop, 5));
      }
    }

    // Swept-back cheek fur tufts framing the lupine jaw cleanly
    for (const side of [-1, 1] as const) {
      const jaw = side > 0 ? lm.jawLeft.position : lm.jawRight.position;
      for (let k = 0; k < 5; k++) {
        const root = new THREE.Vector3(
          jaw.x * (0.78 + k * 0.025),
          jaw.y + 0.008 + k * 0.016,
          jaw.z - 0.018 - k * 0.009
        );
        const dir = new THREE.Vector3(side * 0.16, -0.68 + k * 0.04, -0.72).normalize();
        const right = new THREE.Vector3(0, 1, 0);
        geos.push(buildArchedHairCard(root, dir, right, 0.056 + k * 0.005, 0.044, 0.024, 4));
      }
    }
  } else {
    // Minotaur: thick dark bull poll tuft nestled between horns + compact muscular nape mane
    const pollRows = [
      { zOff: 0.26, yMul: 0.78, len: 0.062, w: 0.052, drop: 0.036, count: 9 },
      { zOff: 0.02, yMul: 0.86, len: 0.076, w: 0.056, drop: 0.050, count: 11 },
    ];
    for (const row of pollRows) {
      for (let i = 0; i < row.count; i++) {
        const u = i / (row.count - 1);
        const lat = (u - 0.5) * 2.0;
        const root = new THREE.Vector3(
          cx + lat * rx * 0.42,
          cy + ry * (row.yMul - Math.abs(lat) * 0.16),
          cz + rz * row.zOff - 0.010
        );
        const dir = new THREE.Vector3(lat * 0.14, -0.14, -0.98).normalize();
        const right = new THREE.Vector3(1, 0, 0);
        geos.push(buildArchedHairCard(root, dir, right, row.len + (1 - Math.abs(lat)) * 0.014, row.w, row.drop, 4));
      }
    }
    const bullNapeRows = [
      { yOff: 0.34, zMul: -0.78, len: 0.082, w: 0.058, count: 13, drop: 0.054 },
      { yOff: 0.02, zMul: -0.82, len: 0.098, w: 0.062, count: 15, drop: 0.068 },
    ];
    for (const row of bullNapeRows) {
      for (let i = 0; i < row.count; i++) {
        const u = i / (row.count - 1);
        const lat = (u - 0.5) * 2.0;
        const root = new THREE.Vector3(
          cx + lat * rx * 0.62,
          cy + ry * row.yOff,
          cz + rz * row.zMul
        );
        const dir = new THREE.Vector3(lat * 0.14, -0.88, -0.45).normalize();
        const right = new THREE.Vector3(1, 0, 0);
        geos.push(buildArchedHairCard(root, dir, right, row.len, row.w, row.drop, 5));
      }
    }
  }

  if (geos.length === 0) return null;
  const merged = mergeCardGeometries(geos);
  const mat = createAnisotropicHairCardMaterial(baseColorHex, tipColorHex, 0.56);
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = `CreatureManeMesh_${creature.morphology}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.noOutline = true;
  mesh.userData.isAnisotropicHair = true;
  group.add(mesh);
  return group;
}

/**
 * Updates time & lighting uniforms on active Kajiya-Kay anisotropic hair card materials.
 */
export function updateAnisotropicHairUniforms(
  root: THREE.Object3D,
  timeSec: number,
  lightDir?: THREE.Vector3,
  lightColor?: THREE.Color,
  rimColor?: THREE.Color
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.userData.isAnisotropicHair) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.ShaderMaterial) || !mat.userData.isAnisotropicHair) return;
    if (mat.uniforms.uTime) mat.uniforms.uTime.value = timeSec;
    if (lightDir && mat.uniforms.uLightDir) (mat.uniforms.uLightDir.value as THREE.Vector3).copy(lightDir);
    if (lightColor && mat.uniforms.uLightColor) (mat.uniforms.uLightColor.value as THREE.Color).copy(lightColor);
    if (rimColor && mat.uniforms.uRimColor) (mat.uniforms.uRimColor.value as THREE.Color).copy(rimColor);
  });
}
