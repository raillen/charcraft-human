import * as THREE from 'three';
import type { CharacterConfig } from '../../types/character';
import type { BodyMetrics } from '../anatomy/bodyMetrics';
import { BONE_INDEX, createContinuousArmGeometry, createContinuousLegGeometry, SkinWeightSample } from '../anatomy/skinWeights';
import { isLegsCoveredByBottom, isTorsoCoveredByTop } from '../garments/coverage';
import { resolveBottomLegCutoff, resolveSleeveEndY } from '../garments/fitting';
import { addArticulatedHand } from './articulatedHand';
import { blendWeights, rigidWeight, sideOpening, SkinSurface, splitRim } from './skinSurface';
import { createTorsoGeometry } from './torso';

const smooth = THREE.MathUtils.smoothstep;

function importedWeights(geometry: THREE.BufferGeometry) {
  const indices = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  return (_: THREE.Vector3, i: number): SkinWeightSample => ({
    indices: [indices.getX(i), indices.getY(i), indices.getZ(i), indices.getW(i)],
    weights: [weights.getX(i), weights.getY(i), weights.getZ(i), weights.getW(i)],
  });
}

function addBareFoot(surface: SkinSurface, m: BodyMetrics, side: -1 | 1, ankle: number[]): void {
  const foot = rigidWeight(side > 0 ? BONE_INDEX.footL : BONE_INDEX.footR);
  const shin = rigidWeight(side > 0 ? BONE_INDEX.shinL : BONE_INDEX.shinR);
  const ankleCenter = new THREE.Vector3(side * m.hipOffsetX, m.hipY - 0.01 - m.thighLen - m.shinLen, 0);
  const height = Math.max(0.023, ankleCenter.y);
  const rows = [
    { y: -height * 0.99, w: 0.047, d: 0.096, z: 0.04, arch: 0.8 },
    { y: -height * 0.8, w: 0.055, d: 0.108, z: 0.042, arch: 0.58 },
    { y: -height * 0.53, w: 0.051, d: 0.103, z: 0.037, arch: 0.24 },
    { y: -height * 0.23, w: 0.043, d: 0.062, z: 0.014, arch: 0 },
  ].map((ring, i) => Array.from({ length: ankle.length }, (_, j) => {
    const a = j / ankle.length * Math.PI * 2;
    const x = Math.cos(a);
    const z = Math.sin(a);
    const front = Math.max(0, z);
    const toes = Math.max(0, 1 - Math.abs(x * side + 0.33));
    const point = new THREE.Vector3(
      x * ring.w * (0.84 + front * 0.24),
      ring.y + ring.arch * height * 0.12 * Math.max(0, -side * x) * (1 - Math.abs(z)),
      z * ring.d + ring.z + toes * front ** 4 * ring.d * 0.12,
    );
    point.x *= m.footSize;
    point.z *= m.footSize;
    return surface.vertex(point.add(ankleCenter), i === 3 ? blendWeights(foot, shin, 0.13) : foot);
  }));
  surface.cap(rows[0], false);
  rows.push(ankle);
  surface.rows(rows);
}

export function createBodySurface(config: CharacterConfig, m: BodyMetrics, fullSurface = false): THREE.BufferGeometry {
  const { artStyle: style, body, materials: { polyDensity } } = config;
  const segments = polyDensity < 0.77 ? 16 : polyDensity > 1.24 ? 48 : 32;
  const surface = new SkinSurface();
  const torsoHeight = m.torsoHeight;
  const neckY = m.hipY + torsoHeight;
  const torso = createTorsoGeometry({
    style, polyDensity, height: torsoHeight, ...m, depth: m.torsoDepth,
    musculature: body.musculature, bodyFat: body.bodyFat, torsoShape: body.torsoShape, gender: body.gender,
    bodyNeckHeight: m.neckHeight, bodyNeckDetail: body.neckDefinition, radialSegments: segments,
  });
  torso.translate(0, m.hipY, 0);
  const torsoLoops = surface.importLoft(torso, segments, (p) => {
    const t = (p.y - m.hipY) / torsoHeight;
    const acrossChest = Math.abs(p.x) / m.chestW;
    const ridge = Math.exp(-((t - (0.94 - acrossChest * 0.12)) ** 2) / 0.0021);
    const clavicle = smooth(acrossChest, 0.12, 0.42) * (1 - smooth(acrossChest, 0.62, 0.96));
    const upperBack = Math.exp(-((t - 0.76) ** 2) / 0.011);
    const scapula = smooth(acrossChest, 0.17, 0.45) * (1 - smooth(acrossChest, 0.62, 0.91));
    const degree = body.neckDefinition * 0.6 + body.musculature * (1 - body.bodyFat) * 0.4;
    if (p.z > 0) p.z += m.torsoDepth * 0.14 * degree * ridge * clavicle * smooth(p.z / m.torsoDepth, 0.14, 0.62);
    else p.z -= m.torsoDepth * 0.13 * degree * upperBack * scapula * smooth(-p.z / m.torsoDepth, 0.14, 0.72);
    const chest = smooth(t, 0.32, 0.79);
    const hips = 1 - smooth(t, 0.05, 0.46);
    const trunk: SkinWeightSample = {
      indices: [BONE_INDEX.hips, BONE_INDEX.spine, BONE_INDEX.chest, 0],
      weights: [hips * (1 - chest), (1 - hips) * (1 - chest), chest, 0],
    };
    const neck = smooth(p.y, neckY - m.neckRadius * 0.67, neckY + m.neckHeight * 0.55);
    const head = smooth(p.y, neckY + m.neckHeight * 0.72, neckY + m.neckHeight + m.neckRadius * 0.75);
    return blendWeights(blendWeights(trunk, rigidWeight(BONE_INDEX.neck), neck), rigidWeight(BONE_INDEX.head), head);
  });
  surface.cap(torsoLoops[torsoLoops.length - 1], true);

  const hideTorso = !fullSurface && isTorsoCoveredByTop(config) && resolveSleeveEndY(config, m) !== null;
  const sleeve = fullSurface ? null : resolveSleeveEndY(config, m);
  const bottom = fullSurface ? null : resolveBottomLegCutoff(config, m);
  const includeLegs = fullSurface || !isLegsCoveredByBottom(config);
  const includeHands = fullSurface || config.accessories.hands !== 'gloves';
  // The opening spans the upper rib cage through the beginning of the trapezius.
  const openings = [-1, 1].map((side) => sideOpening(torsoLoops, 14, 19, side === 1 ? 0 : segments / 2, segments / 8));
  surface.rows(torsoLoops, hideTorso ? (a, b, c) => (a.y + b.y + c.y) / 3 >= neckY - torsoHeight * 0.155 : undefined,
    (row, col) => openings.some((opening) => opening.cuts(row, col)));

  const hips = splitRim(torsoLoops[0], [segments / 4]);
  const crotch = surface.vertex(new THREE.Vector3(0, m.hipY - Math.min(torsoHeight * 0.109, m.thighLen * 0.148), -m.torsoDepth * 0.11), rigidWeight(BONE_INDEX.hips));
  hips[0].splice(segments / 4 + 1, 0, crotch);
  hips[1].push(crotch);
  const pelvisJunction = new Set([crotch, ...torsoLoops[0], ...torsoLoops[1], ...torsoLoops[2]]);
  const shoulderJunction = new Set(openings.flatMap((opening) => opening.loop));
  for (let row = 13; row <= 20; row++) {
    for (let col = 0; col < segments; col++) {
      const sideAngle = col / segments * Math.PI * 2;
      if (Math.abs(Math.cos(sideAngle)) > 0.5) shoulderJunction.add(torsoLoops[row][col]);
    }
  }
  const wristJunction = new Set<number>();
  const ankleJunction = new Set<number>();

  for (const side of [-1, 1] as const) {
    const left = side > 0;
    const armBone = left ? BONE_INDEX.upperArmL : BONE_INDEX.upperArmR;
    const clavicle = left ? BONE_INDEX.shoulderL : BONE_INDEX.shoulderR;
    const armGeometry = createContinuousArmGeometry({
      ...m, style, polyDensity, side, musculature: body.musculature, bodyFat: body.bodyFat, surfaceSegments: segments,
    });
    const armWeights = importedWeights(armGeometry);
    const wrist = new THREE.Vector3(side * m.shoulderX, m.shoulderY - m.upperArmLen - m.forearmLen, 0);
    const arm = surface.importLoft(armGeometry, segments, (point, i) =>
      blendWeights(armWeights(point, i), rigidWeight(left ? BONE_INDEX.handL : BONE_INDEX.handR),
        includeHands ? 0.55 * (1 - smooth(point.y, wrist.y, wrist.y + m.armRadius * 0.59)) : 0));
    const root = arm[arm.length - 1];
    for (const id of arm[0]) {
      const point = surface.points[id];
      point.x = THREE.MathUtils.lerp(wrist.x, point.x, 0.89);
      point.z *= 0.81;
    }
    // Tilt the proximal deltoid loop so its outside rises to follow the shoulder.
    for (let row = arm.length - 5; row < arm.length; row++) {
      const proximal = (row - arm.length + 5) / 5;
      for (const id of arm[row]) {
        const point = surface.points[id];
        const x = point.x - side * m.shoulderX;
        point.x += (side * m.armRadius * 0.20 - x * 0.34) * proximal;
        point.y += (side * x * 0.47 + m.armRadius * 0.13) * proximal;
        shoulderJunction.add(id);
        surface.weights[id] = blendWeights(rigidWeight(armBone), rigidWeight(clavicle),
          proximal * (0.25 + 0.43 * (1 - smooth(side * x, -m.armRadius * 0.4, m.armRadius * 0.75))));
      }
    }
    const opening = openings[left ? 1 : 0].loop;
    for (const id of opening) {
      const p = surface.points[id];
      const blend = 0.46 * smooth(side * p.x, m.shoulderX * 0.58, m.shoulderX * 1.05);
      surface.weights[id] = blendWeights(surface.weights[id], rigidWeight(clavicle), blend);
    }
    surface.bridge(root, opening, sleeve === null || !hideTorso);
    surface.rows(arm, sleeve === null ? undefined : (a, b, c) => (a.y + b.y + c.y) / 3 <= sleeve + 0.021);
    if (includeHands) {
      addArticulatedHand(surface, m, side, wrist, arm[0]).forEach((id) => wristJunction.add(id));
      arm.slice(0, 2).flat().forEach((id) => wristJunction.add(id));
    } else surface.cap(arm[0], false);

    const legGeometry = createContinuousLegGeometry({
      ...m, style, polyDensity, side, musculature: body.musculature, bodyFat: body.bodyFat, surfaceSegments: segments,
    });
    const legWeights = importedWeights(legGeometry);
    const foot = rigidWeight(left ? BONE_INDEX.footL : BONE_INDEX.footR);
    const barefoot = fullSurface || config.footwear.style === 'barefoot';
    const ankle = m.hipY - 0.01 - m.thighLen - m.shinLen;
    const thighSocket = m.hipY - 0.01;
    const leg = surface.importLoft(legGeometry, segments, (p, i) => {
      const proximal = (thighSocket - p.y) / m.thighLen;
      const pelvis = 0.69 * (1 - smooth(proximal, 0.112, 0.35));
      const lower = blendWeights(legWeights(p, i), foot,
        barefoot ? 0.6 * (1 - smooth(p.y, ankle, ankle + m.legRadius * 0.72)) : 0);
      return blendWeights(lower, rigidWeight(BONE_INDEX.hips), pelvis);
    });
    for (const id of hips[left ? 0 : 1]) {
      if (id === crotch) continue;
      const point = surface.points[id];
      const lateral = smooth(side * point.x, m.hipOffsetX * 0.24, m.hipOffsetX * 1.28);
      const index = left ? BONE_INDEX.thighL : BONE_INDEX.thighR;
      surface.weights[id] = blendWeights(surface.weights[id], rigidWeight(index), lateral * 0.18);
    }
    const legVisible = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) =>
      includeLegs && (bottom === null || (a.y + b.y + c.y) / 3 <= bottom + 0.035);
    surface.rows(leg, legVisible);
    surface.bridge(leg[leg.length - 1], hips[left ? 0 : 1], !hideTorso && bottom === null);
    leg.slice(-3).flat().forEach((id) => pelvisJunction.add(id));
    if (barefoot) {
      const start = surface.points.length;
      addBareFoot(surface, m, side, leg[0]);
      leg.slice(0, 2).flat().forEach((id) => ankleJunction.add(id));
      for (let id = start + segments * 2; id < start + segments * 4; id++) ankleJunction.add(id);
    } else surface.cap(leg[0], false, includeLegs);
  }
  surface.smoothArea(shoulderJunction, 11, 0.67);
  surface.smoothArea(pelvisJunction, 9, 0.68);
  surface.smoothArea(wristJunction, 5, 0.54);
  surface.smoothArea(ankleJunction, 5, 0.56);
  return surface.finish();
}
