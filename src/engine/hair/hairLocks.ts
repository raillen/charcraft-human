import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId, HairTextureType } from '../../types/character';

export interface ParallelTransportLockOptions {
  points: THREE.Vector3[];
  baseWidth: number;
  tipWidth: number;
  style: ArtStyleId;
  polyDensity: number;
  thicknessRatio?: number;
  /** Initial outward skull normal at the root — anchors the ribbon's flat face cleanly against the head. */
  initialNormal?: THREE.Vector3;
  /** Root embed taper (0 = full width, 0.4 = softly pinched root embedded into scalp). */
  rootTaper?: number;
  /** Base texture preset. Explicit wave/curl controls below take precedence. */
  hairTexture?: HairTextureType;
  wavePhase?: number;
  waveAmount?: number;
  curlAmount?: number;
  strandScale?: number;
  rootColor?: string;
  midColor?: string;
  tipColor?: string;
}

interface FiberFrame {
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
}

const TEXTURE_DEFAULTS: Record<HairTextureType, { wave: number; curl: number }> = {
  straight: { wave: 0, curl: 0 },
  wavy: { wave: 0.62, curl: 0.04 },
  curly: { wave: 0.18, curl: 0.76 },
  coily: { wave: 0.04, curl: 1 },
};

function safeTangent(tangent: THREE.Vector3): THREE.Vector3 {
  if (tangent.lengthSq() < 1e-10) return new THREE.Vector3(0, -1, 0);
  return tangent.normalize();
}

/** Parallel-transport frames that stay stable through tight curls and vertical roots. */
function computeFiberFrames(
  centers: THREE.Vector3[],
  initialNormal?: THREE.Vector3
): FiberFrame[] {
  const tangents = centers.map((_, index) => {
    const before = centers[Math.max(0, index - 1)];
    const after = centers[Math.min(centers.length - 1, index + 1)];
    return safeTangent(after.clone().sub(before));
  });

  const firstTangent = tangents[0];
  const normal = initialNormal?.clone() ?? centers[0].clone().sub(new THREE.Vector3(0, centers[0].y * 0.75, 0));
  normal.addScaledVector(firstTangent, -normal.dot(firstTangent));
  if (normal.lengthSq() < 1e-6) {
    const reference = Math.abs(firstTangent.y) < 0.85
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(0, 0, 1);
    normal.crossVectors(reference, firstTangent);
  }
  normal.normalize();

  const frames: FiberFrame[] = [];
  const stepRotation = new THREE.Quaternion();
  for (let i = 0; i < centers.length; i++) {
    const tangent = tangents[i];
    if (i > 0) {
      const previous = tangents[i - 1];
      const dot = THREE.MathUtils.clamp(previous.dot(tangent), -1, 1);
      if (dot < 0.999999 && dot > -0.999999) {
        stepRotation.setFromUnitVectors(previous, tangent);
        normal.applyQuaternion(stepRotation);
      }
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-8) {
        const reference = Math.abs(tangent.y) < 0.85
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1);
        normal.crossVectors(reference, tangent);
      }
      normal.normalize();
    }
    frames.push({
      center: centers[i],
      tangent,
      normal: normal.clone(),
      binormal: new THREE.Vector3().crossVectors(tangent, normal).normalize(),
    });
  }
  return frames;
}

/**
 * Builds a low-poly fiber with a genuinely deformed centerline.
 *
 * Wavy hair follows a broad planar sine. Curly/coily hair follows a helical
 * coil around the base curve, with independent radius/turn controls. Frames and
 * normals are recomputed after deformation, so the mesh reads as coiled fibers
 * rather than a flat ribbon with a sinusoidal offset.
 */
export function createParallelTransportHairLockGeometry(
  options: ParallelTransportLockOptions
): THREE.BufferGeometry {
  const {
    points,
    baseWidth,
    tipWidth,
    style,
    polyDensity,
    thicknessRatio = 0.48,
    initialNormal,
    rootTaper = 0.35,
    hairTexture = 'straight',
    wavePhase = 0,
    rootColor,
    midColor,
    tipColor,
  } = options;
  const preset = TEXTURE_DEFAULTS[hairTexture];
  const waveAmount = THREE.MathUtils.clamp(options.waveAmount ?? preset.wave, 0, 1);
  const curlAmount = THREE.MathUtils.clamp(options.curlAmount ?? preset.curl, 0, 1);
  const strandScale = Math.max(0.2, options.strandScale ?? 1);
  const density = Math.max(0.5, Math.min(1.5, polyDensity));
  const lengthSegs = Math.max(
    10,
    Math.round((
      hairTexture === 'coily'
        ? 24
        : curlAmount > 0.35
          ? 22
          : waveAmount > 0.25
            ? 16
            : 11
    ) * density)
  );

  const baseCurve = new THREE.CatmullRomCurve3(points);
  const baseCenters = Array.from({ length: lengthSegs + 1 }, (_, index) =>
    baseCurve.getPoint(index / lengthSegs)
  );
  const baseFrames = computeFiberFrames(baseCenters, initialNormal);
  const centers: THREE.Vector3[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const frame = baseFrames[i];
    const center = frame.center.clone();
    const envelope = THREE.MathUtils.smoothstep(t, 0, 0.1) *
      (1 - THREE.MathUtils.smoothstep(t, 0.88, 1));

    if (curlAmount > 0.001) {
      const coilRadius = baseWidth * strandScale *
        (0.28 + curlAmount * 0.75) * envelope *
        (0.72 + Math.sin(t * Math.PI) * 0.28);
      const turns = 2.0 + curlAmount * 4.2;
      const angle = t * Math.PI * 2 * turns + wavePhase;
      const irregularity = hairTexture === 'coily'
        ? 1 + Math.sin(t * Math.PI * 12 + wavePhase) * 0.12
        : 1;
      center
        .addScaledVector(frame.binormal, Math.sin(angle) * coilRadius * irregularity)
        .addScaledVector(frame.normal, Math.cos(angle) * coilRadius);
    }

    if (waveAmount > 0.001) {
      const waveRadius = baseWidth * strandScale *
        (0.18 + waveAmount * 1.45) * Math.pow(Math.sin(t * Math.PI), 0.85);
      const waveTurns = 0.8 + waveAmount * 1.45;
      const angle = t * Math.PI * 2 * waveTurns + wavePhase;
      center
        .addScaledVector(frame.binormal, Math.sin(angle) * waveRadius)
        .addScaledVector(frame.normal, Math.cos(angle) * waveRadius * 0.24);
    }
    centers.push(center);
  }

  if (getStyleRules(style).blocky) {
    const curve = new THREE.CatmullRomCurve3(centers);
    const geometry = new THREE.TubeGeometry(
      curve,
      Math.max(5, Math.round(lengthSegs * 0.7)),
      Math.max(0.004, baseWidth * 0.72 * strandScale),
      4,
      false
    );
    if (rootColor) {
      const count = geometry.attributes.position.count;
      const colors = new Float32Array(count * 3);
      const color = new THREE.Color(midColor ?? rootColor);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    geometry.computeVertexNormals();
    return geometry;
  }

  const frames = computeFiberFrames(centers, initialNormal);
  const profile: Array<[number, number]> = [
    [1.0, 0.0],
    [0.64, 0.7],
    [0.0, 1.0],
    [-0.64, 0.7],
    [-1.0, 0.0],
    [-0.56, -0.34],
    [0.0, -0.42],
    [0.56, -0.34],
  ];
  const profileCount = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const useColors = Boolean(rootColor);
  const colors: number[] = [];
  const root = new THREE.Color(rootColor ?? '#ffffff');
  const middle = new THREE.Color(midColor ?? rootColor ?? '#ffffff');
  const tip = new THREE.Color(tipColor ?? midColor ?? rootColor ?? '#ffffff');
  const color = new THREE.Color();
  const vertex = new THREE.Vector3();

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const frame = frames[i];
    const rootEase = rootTaper > 0
      ? THREE.MathUtils.lerp(1 - rootTaper, 1, THREE.MathUtils.smoothstep(t, 0, 0.14))
      : 1;
    const midSwell = Math.sin(t * Math.PI) * 0.2 * baseWidth * strandScale;
    const tipPinch = i === lengthSegs ? 0.12 : 1;
    const width = Math.max(
      0.0012,
      (THREE.MathUtils.lerp(baseWidth, tipWidth, Math.pow(t, 1.25)) * strandScale + midSwell) *
        rootEase * tipPinch
    );
    const thickness = Math.max(0.0008, width * thicknessRatio);

    if (useColors) {
      if (t < 0.45) color.copy(root).lerp(middle, t / 0.45);
      else color.copy(middle).lerp(tip, (t - 0.45) / 0.55);
    }

    for (let j = 0; j < profileCount; j++) {
      const [x, y] = profile[j];
      vertex
        .copy(frame.center)
        .addScaledVector(frame.binormal, x * width)
        .addScaledVector(frame.normal, y * thickness);
      positions.push(vertex.x, vertex.y, vertex.z);
      uvs.push(j / profileCount, t);
      if (useColors) {
        const shade = THREE.MathUtils.clamp(0.92 + y * 0.09, 0.84, 1.04);
        colors.push(
          Math.min(1, color.r * shade),
          Math.min(1, color.g * shade),
          Math.min(1, color.b * shade)
        );
      }
    }
  }

  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < profileCount; j++) {
      const next = (j + 1) % profileCount;
      const a = i * profileCount + j;
      const b = i * profileCount + next;
      const c = (i + 1) * profileCount + j;
      const d = (i + 1) * profileCount + next;
      indices.push(a, c, b, b, c, d);
    }
  }

  const tipCenterIndex = positions.length / 3;
  const lastFrame = frames[frames.length - 1];
  const tipApex = lastFrame.center.clone().addScaledVector(
    lastFrame.tangent,
    Math.max(0.002, tipWidth * strandScale * 0.55)
  );
  positions.push(tipApex.x, tipApex.y, tipApex.z);
  uvs.push(0.5, 1);
  if (useColors) colors.push(tip.r, tip.g, tip.b);
  const lastRing = lengthSegs * profileCount;
  for (let j = 0; j < profileCount; j++) {
    const next = (j + 1) % profileCount;
    indices.push(lastRing + j, tipCenterIndex, lastRing + next);
  }

  const rootCenterIndex = positions.length / 3;
  positions.push(frames[0].center.x, frames[0].center.y, frames[0].center.z);
  uvs.push(0.5, 0);
  if (useColors) colors.push(root.r, root.g, root.b);
  for (let j = 0; j < profileCount; j++) {
    const next = (j + 1) % profileCount;
    indices.push(rootCenterIndex, j, next);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (useColors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Legacy wrapper retained for callers that do not need texture controls. */
export function createHairLockGeometry(
  points: THREE.Vector3[],
  baseWidth: number,
  tipWidth: number,
  style: ArtStyleId,
  polyDensity: number,
  thicknessRatio = 0.48
): THREE.BufferGeometry {
  return createParallelTransportHairLockGeometry({
    points,
    baseWidth,
    tipWidth,
    style,
    polyDensity,
    thicknessRatio,
    rootTaper: 0.12,
  });
}
