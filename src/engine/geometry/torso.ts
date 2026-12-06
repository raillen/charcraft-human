import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId, GenderPresentation, TorsoShape } from '../../types/character';
import { LoftRing, createLoftGeometry } from './loft';
import { getRadialSegments } from './primitives';


/**
 * Builds a seamless sculpted anatomical torso flowing from pelvis saddle -> hips ->
 * tapered waist -> ribcage -> gender-aware chest/bust -> sloping trapezius -> neck base collar.
 */
export function createTorsoGeometry(params: {
  style: ArtStyleId;
  polyDensity: number;
  height: number;
  chestW: number;
  waistW: number;
  hipW: number;
  depth: number;
  neckRadius: number;
  musculature: number;
  bodyFat?: number;
  torsoShape: TorsoShape;
  gender: GenderPresentation;
  isClothing?: boolean;
  sleeveless?: boolean;
  hemFlare?: number;
  bottomExtend?: number;
  bodyNeckHeight?: number;
  bodyNeckDetail?: number;
  radialSegments?: number;
}): THREE.BufferGeometry {
  const {
    style,
    polyDensity,
    height,
    chestW,
    waistW,
    hipW,
    depth,
    neckRadius,
    musculature,
    bodyFat = 0.25,
    torsoShape,
    gender,
    isClothing = false,
    sleeveless = false,
    hemFlare = 0,
    bottomExtend = 0,
    bodyNeckHeight,
    bodyNeckDetail = 0.5,
    radialSegments,
  } = params;

  if (getStyleRules(style).blocky) {
    const h = height + bottomExtend;
    const geo = new THREE.BoxGeometry(chestW * 1.94, h, depth * 1.9);
    geo.translate(0, height * 0.5 - bottomExtend * 0.5, 0);
    return geo;
  }

  // Subtle residual refinement on top of computeBodyMetrics (which already reflects torsoShape & gender)
  const shapeMul =
    torsoShape === 'athletic'
      ? { chest: 1.03, waist: 0.94, hip: 0.98 }
      : torsoShape === 'broad'
      ? { chest: 1.04, waist: 1.02, hip: 1.01 }
      : torsoShape === 'pear'
      ? { chest: 0.97, waist: 0.95, hip: 1.03 }
      : torsoShape === 'compact'
      ? { chest: 1.01, waist: 1.02, hip: 1.02 }
      : { chest: 1.0, waist: 0.98, hip: 1.0 };

  const isFem = gender === 'feminine';
  const isMasc = gender === 'masculine';

  const sq = isMasc ? 0.18 : isFem ? 0.09 : 0.14;
  const fat = THREE.MathUtils.clamp(bodyFat, 0, 1);
  const pecBump = isMasc ? musculature * 0.024 : musculature * 0.009;
  const bustAmt = isFem ? (isClothing ? depth * 0.16 : depth * 0.2) : 0;
  const waistTaper = isFem ? 0.95 : isMasc ? 1.0 : 0.97;
  // Plus-size belly: a soft forward volume centered below the ribcage; lean+muscular
  // instead gets a subtle abdominal wall and wider lats for the V-taper.
  const bellyBulge = isClothing ? fat * depth * 0.42 : fat * depth * 0.55;
  const abWall = isClothing ? 0 : musculature * (1 - fat) * 0.012;
  const latSpread = 1 + musculature * (1 - fat) * 0.06;

  const neckCollarRx = Math.max(neckRadius * (isClothing ? 1.28 : 1.12), chestW * 0.31);
  const neckCollarRz = Math.max(neckRadius * (isClothing ? 1.2 : 1.08), depth * 0.48);

  const baseHipRx = hipW * shapeMul.hip;
  const baseHipRz = depth * (isFem ? 1.0 : 0.95);
  const segs = radialSegments ?? getRadialSegments(style, polyDensity, 20);
  const loftOptions = { axialSubdivisions: 2, smoothProfile: true, smoothUvSeam: true };

  if (bodyNeckHeight !== undefined) {
    const trap = 0.5 + 0.5 * bodyNeckDetail;
    const hip = baseHipRx;
    const waist = waistW * (1.015 - (1 - fat) * 0.035);
    const belly = depth * fat * 0.31;
    const chest = chestW * (1.005 + musculature * 0.024);
    // Broader curves in the body redistribute volume between landmarks.
    const skinRings: LoftRing[] = [
      { y: -height * 0.068, rx: hip * 0.96, rz: depth * 0.81, zOffset: -depth * 0.08, squareness: sq * 0.72 },
      { y: height * 0.135, rx: hip, rz: depth * 0.91, zOffset: -depth * 0.055, squareness: sq * 0.64 },
      { y: height * 0.278, rx: THREE.MathUtils.lerp(hip, waist, 0.44) * (1 + fat * 0.035), rz: depth * 0.93, zOffset: belly * 0.12, frontBulge: belly * 0.95 },
      { y: height * 0.407, rx: waist, rz: depth * (0.87 + fat * 0.062), zOffset: belly * 0.12, frontBulge: belly * 0.73 + abWall * 0.7 },
      { y: height * 0.555, rx: THREE.MathUtils.lerp(waist, chest, 0.47) * latSpread, rz: depth * 0.95, frontBulge: belly * 0.23 + bustAmt * 0.29, backIndent: 0.004 },
      { y: height * 0.713, rx: chest, rz: depth * 0.99 + pecBump * 0.65, zOffset: depth * 0.026, frontBulge: bustAmt * 0.61 + pecBump * 0.3, bustSplit: bustAmt * 0.51, backIndent: 0.005, squareness: sq * 0.72 },
      { y: height * 0.846, rx: chest * 0.91, rz: depth * 0.84, zOffset: -depth * 0.016, squareness: sq * 0.5 },
      { y: height * 0.925, rx: chest * (0.64 + 0.07 * trap), rz: depth * 0.66, zOffset: -depth * 0.045, squareness: 0.06 },
      { y: height * 0.983, rx: Math.max(neckRadius * (1.16 + 0.15 * trap), chestW * 0.36), rz: neckRadius * 1.17, zOffset: -neckRadius * 0.13 },
      { y: height + bodyNeckHeight * 0.3, rx: neckRadius * 0.98, rz: neckRadius * 0.98, zOffset: -neckRadius * 0.11, frontBulge: neckRadius * 0.065 * trap },
      { y: height + bodyNeckHeight * 0.82, rx: neckRadius * 0.9, rz: neckRadius * 0.95, zOffset: -neckRadius * 0.09, frontBulge: neckRadius * 0.08 * trap },
      { y: height + bodyNeckHeight + neckRadius * 0.37, rx: neckRadius, rz: neckRadius * 0.99, zOffset: -neckRadius * 0.1 },
      { y: height + bodyNeckHeight + neckRadius * 0.92, rx: neckRadius * 0.86, rz: neckRadius * 0.85, zOffset: -neckRadius * 0.06 }
    ];
    return createLoftGeometry(skinRings, segs, false, false, loftOptions);
  }

  const rings: LoftRing[] = [];
  if (isClothing) {
    const clampedFlare = Math.min(0.1, hemFlare);
    const hemRx = baseHipRx * (1.0 + clampedFlare);
    const hemRz = baseHipRz * (1.0 + clampedFlare * 0.9);
    if (bottomExtend > 0.01) {
      rings.push(
        { y: -bottomExtend, rx: hemRx * 1.05, rz: hemRz * 1.04, zOffset: -0.002, squareness: sq * 0.55 },
        { y: -bottomExtend * 0.45, rx: hemRx * 1.02, rz: hemRz * 1.01, zOffset: -0.002, squareness: sq * 0.6 }
      );
    }
    rings.push({ y: 0.0, rx: baseHipRx * 1.01, rz: baseHipRz * 0.99, zOffset: -0.002, squareness: sq * 0.68 });
  } else {
    // Deep anatomical pelvis saddle smoothly bridging between thighs (no protruding diaper shelf)
    rings.push({
      y: -0.082,
      rx: baseHipRx * 0.44,
      rz: depth * 0.44,
      zOffset: -0.002,
      squareness: 0.04,
    });
    rings.push({
      y: -0.018,
      rx: baseHipRx * 0.88,
      rz: depth * 0.84,
      zOffset: -0.004,
      squareness: sq * 0.55,
    });
  }

  rings.push(
    // Smooth iliac hip contour
    {
      y: height * 0.16,
      rx: baseHipRx * 1.0,
      rz: baseHipRz * 0.98,
      zOffset: isFem ? -0.005 : -0.002,
      squareness: sq * 0.68,
      backIndent: isClothing ? 0 : 0.006,
    },
    // Soft belly volume (plus-size) sitting low and forward; absent when lean.
    {
      y: height * 0.3,
      rx: THREE.MathUtils.lerp(baseHipRx, waistW, 0.5) * (1 + fat * 0.16),
      rz: depth * (0.86 + fat * 0.34),
      zOffset: 0.004 + bellyBulge * 0.4,
      squareness: sq * 0.6,
      frontBulge: bellyBulge,
      backIndent: isClothing ? 0.002 : 0.006 * (1 - fat * 0.6),
    },
    // Sculpted waist hollow (tight V when lean+muscular, soft when plus-size)
    {
      y: height * 0.4,
      rx: waistW * shapeMul.waist * waistTaper,
      rz: depth * (isFem ? 0.82 : 0.87) * (1 + fat * 0.2),
      zOffset: 0.002 + bellyBulge * 0.25,
      squareness: sq * 0.65,
      frontBulge: bellyBulge * 0.5 + abWall,
      backIndent: isClothing ? 0.003 : 0.01 * (1 - fat * 0.7),
    },
    // Lower ribcage expansion with muscular lat spread
    {
      y: height * 0.57,
      rx: THREE.MathUtils.lerp(waistW * waistTaper, chestW, 0.64) * shapeMul.chest * latSpread,
      rz: depth * 0.95 + pecBump * 0.3,
      zOffset: 0.007,
      squareness: sq * 0.78,
      frontBulge: bustAmt * 0.3 + abWall * 0.6,
      backIndent: isClothing ? 0.002 : 0.007,
    },
    // Bust / Pectoral apex
    {
      y: height * 0.73,
      rx: chestW * 1.01 * shapeMul.chest,
      rz: depth * (isFem ? 0.98 : 1.02) + pecBump,
      zOffset: 0.011 + pecBump * 0.3,
      squareness: sq + (isMasc ? 0.05 : 0.01),
      frontBulge: isFem ? bustAmt * 0.5 : pecBump * 0.45,
      bustSplit: isFem ? bustAmt * 0.58 : 0,
      backIndent: isClothing ? 0.002 : 0.005,
    },
    // Upper clavicle & gently rounded shoulder yoke (narrowed slightly on sleeveless tanks/vests to clear bare deltoids)
    {
      y: height * 0.85,
      rx: chestW * (isClothing && sleeveless ? 0.76 : isMasc ? 0.93 : 0.89) * shapeMul.chest,
      rz: depth * (isClothing && sleeveless ? 0.82 : 0.84),
      zOffset: 0.004,
      squareness: sq * 0.42,
    },
    // Sloping deltoid-to-trapezius shoulder ramp
    {
      y: height * 0.93,
      rx: THREE.MathUtils.lerp(chestW * (isClothing && sleeveless ? 0.62 : 0.72), neckCollarRx, 0.38),
      rz: THREE.MathUtils.lerp(depth * 0.68, neckCollarRz, 0.38),
      zOffset: 0.001,
      squareness: 0.12,
    },
    // Neck base collar seamlessly meeting the neck loft
    {
      y: height * (isClothing ? 1.005 : 1.045),
      rx: neckCollarRx,
      rz: neckCollarRz,
      zOffset: -0.002,
      squareness: 0.05,
    }
  );

  return createLoftGeometry(rings, segs, true, !isClothing, loftOptions);
}


/**
 * Seamless anatomically tapered neck loft that embeds deep into the trapezius
 * at the base and into the skull base at the top — zero step or air gap at any head rotation!
 */
export function createSculptedNeckGeometry(params: {
  style: ArtStyleId;
  polyDensity: number;
  neckRadius: number;
  neckHeight: number;
}): THREE.BufferGeometry {
  const { style, polyDensity, neckRadius, neckHeight } = params;

  if (getStyleRules(style).blocky) {
    const geo = new THREE.BoxGeometry(neckRadius * 1.95, neckHeight + 0.05, neckRadius * 1.95);
    geo.translate(0, neckHeight * 0.45, 0);
    return geo;
  }

  const rings: LoftRing[] = [
    // Deep trapezius root flare sunk into the torso so there is no collar step.
    { y: -0.085, rx: neckRadius * 1.62, rz: neckRadius * 1.44, zOffset: -0.005, squareness: 0.07 },
    // Clavicle collar transition
    { y: -0.012, rx: neckRadius * 1.18, rz: neckRadius * 1.1, zOffset: -0.002, squareness: 0.04 },
    // Graceful mid-neck curve
    { y: neckHeight * 0.5, rx: neckRadius * 0.92, rz: neckRadius * 0.95, zOffset: 0.002, squareness: 0.03 },
    // Jawline / skull-base socket embed raised to tuck under the jaw (no gap).
    { y: neckHeight + 0.095, rx: neckRadius * 1.1, rz: neckRadius * 1.12, zOffset: 0.005, squareness: 0.03 },
  ];

  return createLoftGeometry(rings, getRadialSegments(style, polyDensity, 12), true, true, {
    axialSubdivisions: 1,
    smoothProfile: true,
    smoothUvSeam: true,
  });
}
