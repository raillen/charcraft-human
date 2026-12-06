import { resolveHeadCenterY } from '../../core/headProfiles';
import { DEFAULT_CHARACTER_CONFIG } from '../../core/catalog';
import * as THREE from 'three';
import {
  CharacterConfig,
  HairTextureType,
  HeadwearId,
} from '../../types/character';
import { hashSeed, SeededRandom } from '../../core/prng';
import { deformHeadPoint, HeadSurfaceParams } from '../anatomy/faceSurface';
import { FaceLandmarks } from '../anatomy/landmarks';

export interface HeadwearHairFit {
  /** Radial/vertical crown compression multiplier applied to scalp & upper hair */
  crownScale: number;
  /** Whether to suppress tall top locks (spiky, pompadour, buns, crown fins) that would pierce a closed dome */
  suppressTopLocks: boolean;
  /** Whether to hide scalp/locks completely (closed helmet) */
  suppressAllHair: boolean;
  /** Afro volume compression multiplier when wearing headwear */
  afroScale: number;
  /** Whether forehead bangs should be suppressed completely (snug beanie cuff / helmet) */
  suppressBangs: boolean;
  /** Forward/downward tuck amount for bangs peeking cleanly under a cap/fedora/beret brim */
  bangsTuck: number;
  /** Spherical elevation (radians) above which the hat covers and hides top hair, or null when open */
  coverElevation: number | null;
}

/**
 * Returns deterministic headwear-hair interaction rules so hats, caps, beanies,
 * helmets, and crowns fit harmoniously without hair poking through domes.
 */
export function getHeadwearHairFit(headwear: HeadwearId): HeadwearHairFit {
  switch (headwear) {
    case 'helmet':
      return {
        crownScale: 0.9,
        suppressTopLocks: true,
        suppressAllHair: true,
        afroScale: 0.65,
        suppressBangs: true,
        bangsTuck: 1.0,
        coverElevation: null,
      };
    case 'beanie':
      return {
        crownScale: 0.935,
        suppressTopLocks: true,
        suppressAllHair: false,
        afroScale: 0.84,
        suppressBangs: false,
        bangsTuck: 0.68,
        coverElevation: 0.32,
      };
    case 'cap':
      return {
        crownScale: 0.945,
        suppressTopLocks: true,
        suppressAllHair: false,
        afroScale: 0.84,
        suppressBangs: false,
        bangsTuck: 0.55,
        coverElevation: 0.28,
      };
    case 'fedora':
      return {
        crownScale: 0.95,
        suppressTopLocks: true,
        suppressAllHair: false,
        afroScale: 0.86,
        suppressBangs: false,
        bangsTuck: 0.38,
        coverElevation: 0.38,
      };
    case 'wizard_hat':
      return {
        crownScale: 0.95,
        suppressTopLocks: true,
        suppressAllHair: false,
        afroScale: 0.86,
        suppressBangs: false,
        bangsTuck: 0.32,
        coverElevation: 0.38,
      };
    case 'beret':
      return {
        crownScale: 0.975,
        suppressTopLocks: false,
        suppressAllHair: false,
        afroScale: 0.92,
        suppressBangs: false,
        bangsTuck: 0.18,
        coverElevation: 0.68,
      };
    case 'crown':
      return {
        crownScale: 1.0,
        suppressTopLocks: false,
        suppressAllHair: false,
        afroScale: 0.96,
        suppressBangs: false,
        bangsTuck: 0.0,
        coverElevation: null,
      };
    case 'headband':
      return {
        crownScale: 1.0,
        suppressTopLocks: false,
        suppressAllHair: false,
        afroScale: 0.98,
        suppressBangs: false,
        bangsTuck: 0.0,
        coverElevation: null,
      };
    default:
      return {
        crownScale: 1.0,
        suppressTopLocks: false,
        suppressAllHair: false,
        afroScale: 1.0,
        suppressBangs: false,
        bangsTuck: 0.0,
        coverElevation: null,
      };
  }
}

export interface HairCrownEnvelope {
  /** Cranial center Y in head local coordinates */
  centerY: number;
  /** Highest outer surface Y of the hair crown (used to elevate crowns/hats cleanly) */
  topY: number;
  /** Horizontal half-width at temple/crown band */
  rx: number;
  /** Horizontal half-depth at forehead/occiput band */
  rz: number;
  /** Forehead hairline anchor Y */
  foreheadY: number;
  /** Forehead hairline anchor Z */
  foreheadZ: number;
  /** Brow clearance Y (brims & cuffs stay cleanly above this) */
  browClearY: number;
}

/**
 * Computes the effective outer cranial + hair volume envelope from the real deformed head
 * and active hair configuration so every headwear piece fits cleanly without clipping.
 */
export function getHairCrownEnvelope(
  config: CharacterConfig,
  surfaceParams: HeadSurfaceParams,
  landmarks: FaceLandmarks
): HairCrownEnvelope {
  const r = surfaceParams.radius;
  const hs = config.hair.style;
  const vol = config.hair.volume;
  const fit = getHeadwearHairFit(config.accessories.headwear);

  const crownPos = landmarks.crownTop.position;
  const foreheadPos = landmarks.foreheadCenter.position;
  const templeX = Math.max(Math.abs(landmarks.leftTemple.position.x), Math.abs(landmarks.rightTemple.position.x));
  const napeZ = Math.abs(landmarks.napeCenter.position.z);
  const browY = Math.max(landmarks.leftBrow.position.y, landmarks.rightBrow.position.y);

  const isBald = hs === 'bald' || fit.suppressAllHair;
  const isAfro = hs === 'curly_afro';
  const isPomp = hs === 'pompadour';
  const isSpiky = hs === 'spiky' && !fit.suppressTopLocks;
  const isHighBun = hs === 'high_bun' && !fit.suppressTopLocks;
  const isMohawk = hs === 'mohawk' && !fit.suppressTopLocks;
  const isShortCurl = hs === 'short_curly';
  const isLongCurl = hs === 'long_curly';
  const isQuiff = hs === 'quiff';
  const isFauxhawk = hs === 'fauxhawk';
  const isSpaceBuns = hs === 'space_buns';
  const isLocs = hs === 'locs';

  let extraTop = isBald ? r * 0.015 : r * (0.07 + Math.max(0, vol - 0.85) * 0.14) * fit.crownScale;
  let extraRad = isBald ? r * 0.015 : r * (0.065 + Math.max(0, vol - 0.85) * 0.1) * fit.crownScale;

  if (fit.coverElevation !== null) {
    extraTop = isAfro ? r * 0.11 : r * 0.065;
    extraRad = isAfro ? r * (0.14 * vol) : r * 0.075;
  } else if (isAfro) {
    const afroVol = THREE.MathUtils.clamp(vol, 0.72, 1.38) * fit.afroScale;
    extraTop = r * (0.34 * afroVol + 0.06);
    extraRad = r * (0.28 * afroVol + 0.06);
  } else if (isPomp && !fit.suppressTopLocks) {
    extraTop = r * (0.24 * vol);
  } else if (isShortCurl) {
    extraTop = r * (0.14 * vol);
    extraRad = r * (0.11 * vol);
  } else if (isLongCurl || isLocs) {
    extraTop = r * (0.12 * vol);
    extraRad = r * (0.1 * vol);
  } else if (isQuiff || isFauxhawk) {
    extraTop = r * (0.2 * vol);
    extraRad = r * (0.08 * vol);
  } else if (isSpaceBuns) {
    extraTop = r * (0.26 * vol);
    extraRad = r * (0.16 * vol);
  } else if (isHighBun) {
    extraTop = r * (0.2 * vol);
  } else if (isSpiky || isMohawk) {
    extraTop = r * (0.14 * vol);
  }

  return {
    centerY: surfaceParams.craniumFit ? surfaceParams.craniumFit.center[1] : resolveHeadCenterY(surfaceParams.head, r),
    topY: crownPos.y + extraTop,
    rx: Math.max(templeX + extraRad, r * 0.96 * surfaceParams.head.faceWidth + extraRad * 0.5),
    rz: Math.max((foreheadPos.z + napeZ) * 0.5 + extraRad, r * 0.98 + extraRad * 0.5),
    foreheadY: foreheadPos.y,
    foreheadZ: foreheadPos.z + (isBald ? r * 0.02 : r * 0.06),
    browClearY: browY + r * 0.06,
  };
}

/**
 * Reconciles normals across the closed UV seam (col=0 and col=widthSegs) on grid-indexed spheres/caps.
 */
function reconcileGridSeamNormals(geo: THREE.BufferGeometry, rows: number, cols: number): void {
  const norm = geo.attributes.normal;
  if (!norm) return;
  const stride = cols + 1;
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const i0 = rIdx * stride;
    const i1 = rIdx * stride + cols;
    if (i1 >= norm.count) continue;
    const nx = norm.getX(i0) + norm.getX(i1);
    const ny = norm.getY(i0) + norm.getY(i1);
    const nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      const ix = nx / len;
      const iy = ny / len;
      const iz = nz / len;
      norm.setXYZ(i0, ix, iy, iz);
      norm.setXYZ(i1, ix, iy, iz);
    }
  }
  norm.needsUpdate = true;
}

/**
 * Computes a clean, organic hairline boundary in spherical unit-Y (ny) for a given azimuth around the head.
 * `frontFactor` is 1 at +Z (center forehead), 0 at sides (±X), -1 at -Z (nape).
 */
export function evaluateHairlineNy(
  nx: number,
  nz: number,
  sidePart: number,
  styleVariant: 'standard' | 'afro' | 'mohawk_base' = 'standard'
): number {
  const frontness = Math.max(0, nz); // 1 at front forehead, 0 at sides/back
  const backness = Math.max(0, -nz); // 1 at back nape
  const absX = Math.abs(nx);

  if (styleVariant === 'mohawk_base') {
    // Clean tapered center strip along the sagittal plane from forehead to nape
    return 0.44 + frontness * 0.14 - backness * 0.58;
  }

  // Natural curved forehead arch: clears eyebrows & eyes cleanly with subtle side-part dip
  const partShift = sidePart * 0.28;
  const partDip = Math.exp(-Math.pow((nx - partShift) / 0.24, 2)) * 0.045 * frontness;
  const templeArch = Math.exp(-Math.pow((absX - 0.58) / 0.22, 2)) * 0.065 * frontness;

  // Ear cutout: arches neatly above/behind ear so hair doesn't slice straight through the ear helix
  const earZone = Math.exp(-Math.pow((absX - 0.92) / 0.16, 2)) * Math.exp(-Math.pow((nz + 0.04) / 0.34, 2));
  const earLift = earZone * (styleVariant === 'afro' ? 0.12 : 0.15);

  if (styleVariant === 'afro') {
    // Plush rounded afro hairline: stays cleanly above brows in front, frames temples & nape warmly
    const frontNy = 0.42 + templeArch * 0.6;
    const sideNy = -0.14 + earLift;
    const backNy = -0.52;
    const ny =
      frontness > 0
        ? THREE.MathUtils.lerp(sideNy, frontNy, Math.pow(frontness, 0.78))
        : THREE.MathUtils.lerp(sideNy, backNy, Math.pow(backness, 0.82));
    return ny;
  }

  const frontNy = 0.44 + partDip + templeArch;
  const sideNy = -0.06 + earLift;
  const backNy = -0.46;

  return frontness > 0
    ? THREE.MathUtils.lerp(sideNy, frontNy, Math.pow(frontness, 0.8))
    : THREE.MathUtils.lerp(sideNy, backNy, Math.pow(backness, 0.85));
}

export interface ConformingHairCapParams {
  radius: number;
  faceWidth: number;
  volume: number;
  hatScale: number;
  segments: number;
  sidePart?: number;
  /** Optional real head surface parameters — when provided, cap conforms exactly to deformHeadPoint! */
  surfaceParams?: HeadSurfaceParams;
  /** Optional vertex-color gradient palette (linear-friendly via THREE.Color) */
  primaryColor?: string;
  secondaryColor?: string;
  highlights?: number;
  /** Optional variant: standard cap or shaved center strip for mohawk */
  variant?: 'standard' | 'mohawk_base';
  /** Optional upward hairline inset (0..0.3) so an interior shadow under-base stays hidden beneath outer hair cards */
  hairlineInset?: number;
  /** Optional vertex-color shade multiplier (default 1.0) for deep under-layer shadow */
  depthShade?: number;
  /** Optional base radial thickness override */
  baseOffset?: number;
}

/**
 * Builds a cranial hair cap that conforms directly to the real sculpted head surface
 * (`deformHeadPoint`) across all head shapes, with an organic hairline (forehead arch,
 * temple clearance, ear tuck, low nape), inward-tucked volumetric rim, and optional
 * smooth vertex-color shading gradient. Seam is placed cleanly at -Z with reconciled normals.
 */
export function createConformingHairCapGeometry(
  params: ConformingHairCapParams
): THREE.BufferGeometry {
  const {
    radius,
    faceWidth,
    volume,
    hatScale,
    segments,
    sidePart = 0.25,
    surfaceParams,
    primaryColor,
    secondaryColor,
    highlights = 0,
    variant = 'standard',
    hairlineInset = 0,
    depthShade = 1.0,
    baseOffset,
  } = params;

  const widthSegs = Math.max(20, segments);
  const heightSegs = Math.max(16, Math.round(segments * 0.85));

  // Synthesize default surfaceParams when called through legacy signature (keeps test #26 100% compatible)
  const resolvedSurface: HeadSurfaceParams = surfaceParams ?? {
    style: 'makehuman',
    radius,
    gender: 'neutral',
    head: {
      ...DEFAULT_CHARACTER_CONFIG.head,
      headShape: 'oval',
      faceWidth,
      chinLength: 1.0,
      jawWidth: 1.0,
      cheekFullness: 0.45,
      noseStyle: 'button',
      noseSize: 1.0,
      earStyle: 'round',
      earSize: 1.0,
    },
  };

  // phiStart = -PI/2 puts u=0.5 squarely at +Z (front) and seam cleanly at -Z (back of head)
  const geo = new THREE.SphereGeometry(1.0, widthSegs, heightSegs, -Math.PI / 2, Math.PI * 2);
  const pos = geo.attributes.position;

  const skullPt = new THREE.Vector3();
  const cFit = resolvedSurface.craniumFit;
  const center = cFit
    ? new THREE.Vector3(cFit.center[0], cFit.center[1], cFit.center[2])
    : new THREE.Vector3(0, resolveHeadCenterY(resolvedSurface.head, radius), 0);
  const outDir = new THREE.Vector3();

  const useVertColors = Boolean(primaryColor);
  const baseCol = new THREE.Color(primaryColor ?? '#ffffff');
  const secCol = new THREE.Color(secondaryColor ?? primaryColor ?? '#ffffff');
  const rootCol = baseCol.clone().multiplyScalar(0.84);
  const crownCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.06);
  const blendCol = new THREE.Color();
  const colors = useVertColors ? new Float32Array(pos.count * 3) : null;

  const volPad = radius * (0.048 + Math.max(0, volume - 0.85) * 0.085);
  const partShift = sidePart * 0.28;

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    const horizLen = Math.hypot(ux, uz);
    const nxH = horizLen > 1e-6 ? ux / horizLen : 0;
    const nzH = horizLen > 1e-6 ? uz / horizLen : 1;

    // Remap latitude uy in [-1, 1] onto [hairlineNy, 1.0] so ALL rings cover the hair scalp
    // with a clean volumetric tucked hem at the bottom edge (t near 0)
    const rimFrac = THREE.MathUtils.clamp((uy + 1.0) * 0.5, 0, 1); // 0 at hairline hem, 1 at crown pole
    const hairlineNy = Math.min(
      0.86,
      evaluateHairlineNy(nxH, nzH, sidePart, variant) + hairlineInset
    );

    // Reserve bottom 10% of remapped rows for a clean inward-tucked hairline rim
    const isRim = rimFrac < 0.1;
    const scalpT = isRim ? 0.0 : (rimFrac - 0.1) / 0.9;
    const mappedNy = THREE.MathUtils.lerp(hairlineNy, 1.0, Math.pow(scalpT, 0.92));
    const mappedHoriz = Math.sqrt(Math.max(0, 1.0 - mappedNy * mappedNy));
    const sx = nxH * mappedHoriz;
    const sy = mappedNy;
    const sz = nzH * mappedHoriz;

    // Sample the EXACT deformed skull surface at (sx, sy, sz)
    deformHeadPoint(sx, sy, sz, resolvedSurface, skullPt);

    outDir.copy(skullPt).sub(center);
    const outLen = outDir.length();
    if (outLen > 1e-5) outDir.divideScalar(outLen);
    else outDir.set(0, 1, 0);

    // Sculptural thickness: thick lush volume over crown & upper sides, tapering cleanly at hairline rim
    const edgeSoft = THREE.MathUtils.smoothstep(scalpT, 0.0, 0.26);
    const crownLift = Math.pow(Math.max(0, sy), 1.4) * radius * 0.045 * volume;
    const partCrease =
      variant === 'standard'
        ? Math.exp(-Math.pow((sx - partShift) / 0.14, 2)) *
          Math.max(0, sy) *
          Math.max(0, sz + 0.35) *
          radius *
          0.022
        : 0;

    // Subtle longitudinal sculpted hair-flow ridges (zero chaotic noise)
    const flowAngle = Math.atan2(sx, sz);
    const flowRidge = Math.sin(flowAngle * 16 + partShift * 3.0) * radius * 0.01 * edgeSoft * (1 - sy * 0.7);

    let offset: number;
    if (baseOffset !== undefined) {
      offset = isRim
        ? THREE.MathUtils.lerp(-radius * 0.012, baseOffset * 0.85, rimFrac / 0.1)
        : baseOffset * hatScale;
    } else if (isRim) {
      // Tuck the rim inward right into the skull surface so there is ZERO floating gap or raw thin edge!
      const tuck = rimFrac / 0.1; // 0 at deepest tucked inner edge, 1 at hairline crest
      offset = THREE.MathUtils.lerp(-radius * 0.028, volPad * 0.55, tuck);
    } else {
      offset = (volPad * (0.55 + 0.55 * edgeSoft) + crownLift - partCrease + flowRidge) * hatScale;
    }

    // For mohawk base strip, gently taper thickness to flush outside center strip
    if (variant === 'mohawk_base') {
      const stripMask = Math.exp(-Math.pow(sx / 0.24, 2));
      offset *= THREE.MathUtils.lerp(0.18, 0.85, stripMask);
    }

    // Compress crown slightly downward when wearing a hat/beanie/cap so zero hair pokes through the dome
    const yCompress = hatScale < 0.99 ? Math.max(0, sy - 0.15) * (1.0 - hatScale) * radius * 0.55 : 0;

    const px = skullPt.x + outDir.x * offset;
    const py = skullPt.y + outDir.y * offset - yCompress;
    const pz = skullPt.z + outDir.z * offset;
    pos.setXYZ(i, px, py, pz);

    if (colors) {
      // Smooth painterly gradient: slightly darker roots near hairline/nape, luminous crown
      const heightShade = THREE.MathUtils.smoothstep(scalpT, 0.0, 0.72);
      blendCol.copy(rootCol).lerp(crownCol, heightShade);
      if (highlights > 0.05) {
        // Subtle cohesive sheen along the upper crown & parting — never polka dots!
        const sheenBand =
          Math.exp(-Math.pow((sy - 0.68) / 0.32, 2)) *
          (0.45 + 0.55 * Math.exp(-Math.pow((sx - partShift) / 0.45, 2)));
        blendCol.lerp(secCol, THREE.MathUtils.clamp(highlights * 0.28 * sheenBand, 0, 0.34));
      }
      colors[i * 3] = Math.min(1, blendCol.r * depthShade);
      colors[i * 3 + 1] = Math.min(1, blendCol.g * depthShade);
      colors[i * 3 + 2] = Math.min(1, blendCol.b * depthShade);
    }
  }

  pos.needsUpdate = true;
  if (colors) {
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  geo.computeVertexNormals();
  reconcileGridSeamNormals(geo, heightSegs + 1, widthSegs);
  return geo;
}

export interface CohesiveAfroParams {
  surfaceParams: HeadSurfaceParams;
  volume: number;
  length: number;
  hatScale: number;
  afroScale: number;
  polyDensity: number;
  seed: string;
  primaryColor: string;
  secondaryColor: string;
  highlights: number;
  hairTexture: HairTextureType;
  coverElevation?: number | null;
}

/**
 * Replaces the legacy 24-26 loose IcosahedronGeometry balls with a SINGLE cohesive
 * sculpted afro volume conforming to the real cranium (`deformHeadPoint`), featuring
 * a deterministic multi-frequency curl-cluster bump field, organic forehead/ear clearance,
 * tucked hairline hem, and rich crevice-AO + subtle crown highlight vertex shading!
 */
export function createCohesiveAfroGeometry(params: CohesiveAfroParams): THREE.BufferGeometry {
  const {
    surfaceParams,
    volume,
    length,
    hatScale,
    afroScale,
    polyDensity,
    seed,
    primaryColor,
    secondaryColor,
    highlights,
    hairTexture,
    coverElevation = null,
  } = params;

  const r = surfaceParams.radius;
  const rng = new SeededRandom(hashSeed(`${seed}|hair|curly_afro|surface`));

  // Deterministic sculpted curl-puff lobes distributed across the upper/side/back dome (Fibonacci + jitter)
  const clusterCount = hairTexture === 'coily' ? 38 : 32;
  const clusters: Array<{ dx: number; dy: number; dz: number; amp: number; sharp: number }> = [];
  for (let c = 0; c < clusterCount; c++) {
    const phi = Math.acos(1 - (2 * (c + 0.5)) / clusterCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * c + rng.range(-0.16, 0.16);
    const dx = Math.sin(phi) * Math.sin(theta);
    const dy = Math.cos(phi);
    const dz = Math.sin(phi) * Math.cos(theta);
    // Keep clusters cleanly outside the front eye/face cavity
    if (dz > 0.48 && dy < 0.46) continue;
    clusters.push({
      dx,
      dy,
      dz,
      amp: rng.range(0.84, 1.18),
      sharp: rng.range(2.9, 4.4),
    });
  }

  const phaseA = rng.range(0, Math.PI * 2);
  const phaseB = rng.range(0, Math.PI * 2);
  const phaseC = rng.range(0, Math.PI * 2);

  // Clean stylized tessellation (34x26 = ~1,750 tris in 1 single draw call!)
  const widthSegs = Math.max(30, Math.round(34 * Math.min(1.15, polyDensity)));
  const heightSegs = Math.max(22, Math.round(26 * Math.min(1.15, polyDensity)));

  const geo = new THREE.SphereGeometry(1.0, widthSegs, heightSegs, -Math.PI / 2, Math.PI * 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const baseCol = new THREE.Color(primaryColor);
  const secCol = new THREE.Color(secondaryColor);
  const creviceCol = baseCol.clone().multiplyScalar(0.58);
  const peakCol = afroScale < 0.35
    ? baseCol.clone().multiplyScalar(0.75)
    : baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.1);
  const vertCol = new THREE.Color();

  const skullPt = new THREE.Vector3();
  const cFitA = surfaceParams.craniumFit;
  const center = cFitA
    ? new THREE.Vector3(cFitA.center[0], cFitA.center[1], cFitA.center[2])
    : new THREE.Vector3(0, resolveHeadCenterY(surfaceParams.head, r), 0);
  const outDir = new THREE.Vector3();

  const effectiveVol = THREE.MathUtils.clamp(volume * THREE.MathUtils.lerp(0.92, 1.12, length - 0.5), 0.72, 1.42);
  const scaleFactor = Math.max(0.08, afroScale);
  const maxThick = r * (0.2 + 0.14 * effectiveVol) * scaleFactor;

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    const horizLen = Math.hypot(ux, uz);
    const nxH = horizLen > 1e-6 ? ux / horizLen : 0;
    const nzH = horizLen > 1e-6 ? uz / horizLen : 1;

    const rimFrac = THREE.MathUtils.clamp((uy + 1.0) * 0.5, 0, 1);
    const hairlineNy = evaluateHairlineNy(nxH, nzH, 0, 'afro');

    const isRim = rimFrac < 0.08;
    const scalpT = isRim ? 0.0 : (rimFrac - 0.08) / 0.92;
    const mappedNy = THREE.MathUtils.lerp(hairlineNy, 1.0, Math.pow(scalpT, 0.9));
    const mappedHoriz = Math.sqrt(Math.max(0, 1.0 - mappedNy * mappedNy));
    const sx = nxH * mappedHoriz;
    const sy = mappedNy;
    const sz = nzH * mappedHoriz;

    deformHeadPoint(sx, sy, sz, surfaceParams, skullPt);

    outDir.copy(skullPt).sub(center);
    const outLen = outDir.length();
    if (outLen > 1e-5) outDir.divideScalar(outLen);
    else outDir.set(0, 1, 0);

    // Rounder iconic afro halo: fuller top crown & soft rounded sides, less flat overhang above brows
    const edgeFade = THREE.MathUtils.smoothstep(scalpT, 0.0, 0.22);
    const haloBias =
      0.94 +
      Math.max(0, sy) * 0.36 +
      Math.abs(sx) * 0.1 -
      Math.max(0, sz) * 0.24;

    // Sculpted curl-billow field: smooth Voronoi-like max-of-lobes with crisp curl creases!
    let bestLobe = 0;
    let secondLobe = 0;
    for (let c = 0; c < clusters.length; c++) {
      const cl = clusters[c];
      const d = Math.max(0, sx * cl.dx + sy * cl.dy + sz * cl.dz);
      const v = Math.pow(d, cl.sharp) * cl.amp;
      if (v > bestLobe) {
        secondLobe = bestLobe;
        bestLobe = v;
      } else if (v > secondLobe) {
        secondLobe = v;
      }
    }
    // Emphasize the rounded dome of each curl and carve a subtle crease where two curls meet
    const creaseDip = Math.max(0, 1.0 - Math.abs(bestLobe - secondLobe) * 4.2);
    const micro =
      0.5 +
      0.32 * Math.sin(sx * 16.0 + sy * 13.0 + phaseA) * Math.cos(sz * 15.0 + phaseB) +
      0.2 * Math.sin(sy * 21.0 - sz * 17.0 + phaseC);
    const curlHeight = THREE.MathUtils.clamp(bestLobe * 0.92 - creaseDip * 0.28 + micro * 0.26, 0, 1.2);

    let offset: number;
    if (isRim) {
      const tuck = rimFrac / 0.08;
      offset = THREE.MathUtils.lerp(-r * 0.025, r * 0.052 * Math.min(1, scaleFactor * 2.2) * effectiveVol, tuck);
    } else {
    const baseMass = maxThick * haloBias * (0.24 + 0.76 * edgeFade);
    const bumpAmp = r * (0.11 + 0.045 * effectiveVol) * scaleFactor * edgeFade;
    offset = (baseMass + (curlHeight - 0.32) * bumpAmp) * hatScale;
    }

    // Extra crown compression when wearing cap/beanie/fedora so afro stays cleanly tucked inside
    // the hat while lower sides/nape remain visible beneath the rim.
    const coverSy = coverElevation !== null ? Math.sin(coverElevation) : 2.0;
    const hatMask = coverElevation !== null
      ? 1 - THREE.MathUtils.smoothstep(sy, coverSy - 0.12, coverSy + 0.12)
      : 1;
    offset = THREE.MathUtils.lerp(r * 0.048, offset, hatMask);
    const hatSquash =
      hatScale < 0.99
        ? Math.max(0, sy - 0.18) * (1.0 - hatScale) * r * 1.25
        : 0;

    const px = skullPt.x + outDir.x * offset;
    const py = skullPt.y + outDir.y * offset + (isRim ? 0 : r * 0.025 * scaleFactor * effectiveVol * edgeFade) - hatSquash;
    const pz = skullPt.z + outDir.z * offset - (isRim ? 0 : r * 0.018 * scaleFactor * effectiveVol * edgeFade);

    pos.setXYZ(i, px, py, pz);

    // Rich sculptural vertex shading: deep warm AO in curl valleys + sunlit billow crests + subtle cohesive highlights
    const aoT = THREE.MathUtils.clamp(curlHeight * 0.85 - creaseDip * 0.2 + Math.max(0, sy) * 0.18, 0, 1);
    vertCol.copy(creviceCol).lerp(peakCol, aoT);
    if (highlights > 0.05) {
      const tipMask =
        THREE.MathUtils.smoothstep(curlHeight, 0.56, 1.05) *
        THREE.MathUtils.smoothstep(sy, 0.05, 0.8);
      vertCol.lerp(secCol, THREE.MathUtils.clamp(highlights * 0.42 * tipMask, 0, 0.46));
    }
    colors[i * 3] = vertCol.r;
    colors[i * 3 + 1] = vertCol.g;
    colors[i * 3 + 2] = vertCol.b;
  }

  pos.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  reconcileGridSeamNormals(geo, heightSegs + 1, widthSegs);
  return geo;
}

export interface ConformingBobShellParams {
  surfaceParams: HeadSurfaceParams;
  volume: number;
  drop: number;
  hatScale: number;
  segments: number;
  tuckTip: boolean;
  wavy: boolean;
  primaryColor: string;
  secondaryColor: string;
  highlights: number;
}

/**
 * Builds a lush, cohesive hair curtain wrapping sides and back for bob, wavy_shoulder,
 * and long_straight styles, conforming directly to the real skull width/depth and
 * shaded with a smooth root-to-tip vertex color gradient.
 */
export function createConformingBobShellGeometry(
  params: ConformingBobShellParams
): THREE.BufferGeometry {
  const {
    surfaceParams,
    volume,
    drop,
    hatScale,
    segments,
    tuckTip,
    wavy,
    primaryColor,
    secondaryColor,
    highlights,
  } = params;

  const r = surfaceParams.radius;
  const fw = surfaceParams.head.faceWidth * (surfaceParams.gender === 'feminine' ? 0.96 : 1.0);
  const cols = Math.max(18, segments);
  const rows = wavy ? 11 : 9;
  const cy = surfaceParams.craniumFit
    ? surfaceParams.craniumFit.center[1]
    : resolveHeadCenterY(surfaceParams.head, r);
  const cz = surfaceParams.craniumFit ? surfaceParams.craniumFit.center[2] : 0;

  // Wraps around left cheek -> back -> right cheek, cleanly framing face & clearing eyes/ears
  const startTheta = 0.72;
  const endTheta = Math.PI * 2 - 0.72;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const baseCol = new THREE.Color(primaryColor);
  const secCol = new THREE.Color(secondaryColor);
  const rootCol = baseCol.clone().multiplyScalar(0.84);
  const tipCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.06);
  const vertCol = new THREE.Color();

  const topY = cy + r * 0.56 * hatScale;
  const botY = cy - drop;
  const baseR = r * (1.07 + Math.max(0, volume - 0.85) * 0.14) * THREE.MathUtils.lerp(1.0, hatScale, 0.5);

  for (let rIdx = 0; rIdx <= rows; rIdx++) {
    const t = rIdx / rows;
    const y = THREE.MathUtils.lerp(topY, botY, t);

    let rFactor = 1.0;
    if (t < 0.25) {
      rFactor = THREE.MathUtils.lerp(0.94, 1.07, t / 0.25);
    } else if (tuckTip) {
      const k = (t - 0.25) / 0.75;
      rFactor = 1.07 + Math.sin(k * Math.PI) * 0.06 - k * k * 0.15;
    } else {
      const k = (t - 0.25) / 0.75;
      rFactor = 1.07 + k * 0.08 + (wavy ? Math.sin(k * Math.PI * 3.0) * 0.055 : 0);
    }

    for (let cIdx = 0; cIdx <= cols; cIdx++) {
      const u = cIdx / cols;
      const theta = THREE.MathUtils.lerp(startTheta, endTheta, u);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const edgeT = Math.min(u, 1 - u);
      const edgeBlend = edgeT < 0.12 ? edgeT / 0.12 : 1.0;
      const edgeTuck = THREE.MathUtils.lerp(0.91, 1.0, edgeBlend);

      const waveFreq = wavy ? 10 : 7;
      const waveAmp = wavy ? 0.048 : 0.025;
      const wave = Math.sin(u * Math.PI * waveFreq + t * (wavy ? 4.5 : 0)) * r * waveAmp * t;
      const hemScallop = Math.abs(Math.sin(u * Math.PI * 6)) * r * 0.055 * t;

      const x = sinT * baseR * rFactor * edgeTuck * fw + sinT * wave;
      const z = cz + cosT * baseR * rFactor * edgeTuck * (cosT < 0 ? 1.06 : 1.0) - r * 0.03 + cosT * wave;

      positions.push(x, y + hemScallop, z);
      uvs.push(u, 1 - t);

      // Smooth root-to-tip + soft shoulder highlight gradient
      vertCol.copy(rootCol).lerp(tipCol, THREE.MathUtils.smoothstep(t, 0.05, 0.78));
      if (highlights > 0.05) {
        const hlRibbon =
          Math.pow(0.5 + 0.5 * Math.sin(u * Math.PI * 5.0), 2) *
          THREE.MathUtils.smoothstep(t, 0.25, 0.88);
        vertCol.lerp(secCol, THREE.MathUtils.clamp(highlights * 0.36 * hlRibbon, 0, 0.4));
      }
      colors.push(vertCol.r, vertCol.g, vertCol.b);
    }
  }

  const stride = cols + 1;
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const a = rIdx * stride + cIdx;
      const b = a + 1;
      const c = (rIdx + 1) * stride + cIdx;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
