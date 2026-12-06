import * as THREE from 'three';
import { HairTextureType } from '../../types/character';

export interface HairCardOptions {
  points: THREE.Vector3[];
  baseWidth: number;
  tipWidth: number;
  initialNormal?: THREE.Vector3;
  /** Cross-sectional arch depth as a fraction of half-width (0.18..0.42 gives 3D lock volume). */
  camber?: number;
  /** Optional axial twist in radians from root to tip. */
  twist?: number;
  polyDensity?: number;
  hairTexture?: HairTextureType;
  wavePhase?: number;
  waveAmount?: number;
  curlAmount?: number;
  strandScale?: number;
  rootColor?: string;
  midColor?: string;
  tipColor?: string;
  /** Layer depth multiplier (darkens inner under-cards for parallax & crevice contrast). */
  depthShade?: number;
  /** Width subdivisions across each card (default 4 for curved low-poly arch). */
  widthSegs?: number;
  /** Length subdivisions override. */
  lengthSegs?: number;
}

const TEXTURE_CARD_DEFAULTS: Record<HairTextureType, { wave: number; curl: number }> = {
  straight: { wave: 0.04, curl: 0.0 },
  wavy: { wave: 0.42, curl: 0.06 },
  curly: { wave: 0.25, curl: 0.52 },
  coily: { wave: 0.14, curl: 0.85 },
};

function computeCardFrames(
  centers: THREE.Vector3[],
  initialNormal?: THREE.Vector3
): Array<{ center: THREE.Vector3; tangent: THREE.Vector3; normal: THREE.Vector3; binormal: THREE.Vector3 }> {
  const count = centers.length;
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const prev = centers[Math.max(0, i - 1)];
    const next = centers[Math.min(count - 1, i + 1)];
    const tangent = new THREE.Vector3().subVectors(next, prev);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, -1, 0);
    else tangent.normalize();
    tangents.push(tangent);
  }

  let normal = initialNormal ? initialNormal.clone() : new THREE.Vector3(0, 0, 1);
  normal.addScaledVector(tangents[0], -normal.dot(tangents[0]));
  if (normal.lengthSq() < 1e-6) {
    const fallback = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    normal = new THREE.Vector3().crossVectors(tangents[0], fallback);
  }
  normal.normalize();

  const frames: Array<{ center: THREE.Vector3; tangent: THREE.Vector3; normal: THREE.Vector3; binormal: THREE.Vector3 }> = [];
  for (let i = 0; i < count; i++) {
    const tangent = tangents[i];
    if (i > 0) {
      const axis = new THREE.Vector3().crossVectors(tangents[i - 1], tangent);
      const axisLen = axis.length();
      if (axisLen > 1e-5) {
        axis.divideScalar(axisLen);
        const angle = Math.acos(THREE.MathUtils.clamp(tangents[i - 1].dot(tangent), -1, 1));
        normal = normal.clone().applyAxisAngle(axis, angle);
      }
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-6) {
        const fallback = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        normal = new THREE.Vector3().crossVectors(tangent, fallback);
      }
      normal.normalize();
    }
    const binormal = new THREE.Vector3().crossVectors(normal, tangent).normalize();
    frames.push({ center: centers[i], tangent, normal: normal.clone(), binormal });
  }
  return frames;
}

/**
 * Builds a cambered low-poly hair card mesh along a 3D spline with parallel-transport
 * framing, wave/curl centerline motion, and UV `v = 1 -> 0` root-to-tip orientation.
 */
export function createHairCardGeometry(options: HairCardOptions): THREE.BufferGeometry {
  const {
    points,
    baseWidth,
    tipWidth,
    initialNormal,
    camber = 0.28,
    twist = 0,
    polyDensity = 1,
    hairTexture = 'straight',
    wavePhase = 0,
    strandScale = 1,
    rootColor = '#3a2b22',
    midColor = '#564134',
    tipColor = '#7b614e',
    depthShade = 1,
    widthSegs = 4,
  } = options;

  const preset = TEXTURE_CARD_DEFAULTS[hairTexture];
  const waveAmount = THREE.MathUtils.clamp(options.waveAmount ?? preset.wave, 0, 1);
  const curlAmount = THREE.MathUtils.clamp(options.curlAmount ?? preset.curl, 0, 1);
  const density = THREE.MathUtils.clamp(polyDensity, 0.5, 1.5);
  const lengthSegs = options.lengthSegs ?? Math.max(
    5,
    Math.round((curlAmount > 0.35 ? 11 : waveAmount > 0.2 ? 8 : 6) * density)
  );

  const curve = new THREE.CatmullRomCurve3(points);
  const baseCenters = Array.from({ length: lengthSegs + 1 }, (_, i) => curve.getPoint(i / lengthSegs));
  const baseFrames = computeCardFrames(baseCenters, initialNormal);

  const centers: THREE.Vector3[] = [];
  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const frame = baseFrames[i];
    const center = frame.center.clone();
    const rootEase = THREE.MathUtils.smoothstep(t, 0, 0.22);

    // Helical coil bends need enough segments along the card to curve smoothly;
    // short shingle/bang cards stay smooth instead of forming sawtooth kinks.
    if (curlAmount > 0.01 && lengthSegs >= 8) {
      const coilR = baseWidth * (0.08 + curlAmount * 0.16) * rootEase * (1 - t * 0.2);
      const turns = 1.2 + curlAmount * 2.0;
      const angle = t * Math.PI * 2 * turns + wavePhase;
      center
        .addScaledVector(frame.binormal, Math.sin(angle) * coilR)
        .addScaledVector(frame.normal, Math.cos(angle) * coilR * 0.48);
    }

    if (waveAmount > 0.01) {
      const waveR = baseWidth * (0.08 + waveAmount * 0.28) * Math.sin(t * Math.PI * 0.92) * rootEase;
      const waveTurns = lengthSegs >= 8 ? 0.65 + waveAmount * 0.85 : 0.55;
      const angle = t * Math.PI * 2 * waveTurns + wavePhase;
      center
        .addScaledVector(frame.binormal, Math.sin(angle) * waveR)
        .addScaledVector(frame.normal, Math.cos(angle) * waveR * 0.18);
    }
    centers.push(center);
  }

  const frames = computeCardFrames(centers, initialNormal);
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const root = new THREE.Color(rootColor);
  const middle = new THREE.Color(midColor);
  const tip = new THREE.Color(tipColor);
  const cTmp = new THREE.Color();
  const vertex = new THREE.Vector3();

  const wCount = Math.max(2, widthSegs);
  const stride = wCount + 1;

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const frame = frames[i];
    const roll = twist * t;
    const cosR = Math.cos(roll);
    const sinR = Math.sin(roll);
    const nDir = frame.normal.clone().multiplyScalar(cosR).addScaledVector(frame.binormal, sinR).normalize();
    const bDir = frame.binormal.clone().multiplyScalar(cosR).addScaledVector(frame.normal, -sinR).normalize();

    const width = Math.max(
      0.004,
      THREE.MathUtils.lerp(baseWidth, tipWidth, Math.pow(t, 1.15)) * strandScale
    );
    const archHeight = width * camber * (1 - t * 0.35);

    if (t < 0.45) cTmp.copy(root).lerp(middle, t / 0.45);
    else cTmp.copy(middle).lerp(tip, (t - 0.45) / 0.55);

    for (let j = 0; j <= wCount; j++) {
      const u = j / wCount;
      const signedU = u * 2 - 1; // [-1, 1]
      const arch = (1 - signedU * signedU) * archHeight;
      vertex
        .copy(frame.center)
        .addScaledVector(bDir, signedU * width * 0.5)
        .addScaledVector(nDir, arch);

      positions.push(vertex.x, vertex.y, vertex.z);
      uvs.push(u, 1 - t);

      // Subtle edge-darken + root-to-tip depth shade gives cards sculpted separation
      const edgeShade = 0.88 + (1 - Math.abs(signedU)) * 0.14;
      const shade = depthShade * edgeShade;
      colors.push(
        Math.min(1, cTmp.r * shade),
        Math.min(1, cTmp.g * shade),
        Math.min(1, cTmp.b * shade)
      );
    }
  }

  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < wCount; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
