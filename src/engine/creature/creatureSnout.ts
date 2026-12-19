/**
 * Sculpted 3D Anatomical Beast Snout / Muzzle Assembly.
 *
 * Replaces the subtle Z-bulge human face look on full beasts (Minotaur, Werewolf)
 * with true layered 3D anatomical muzzles:
 * - Minotaur: broad muscular bovine bridge & squared muzzle, dark wet pebbled
 *   rhinarium nose pad with carved crescent nostrils & philtrum cleft, dark
 *   bovine upper/lower lips, forged aged-bronze septum nose ring, and thick
 *   curved ivory tusks seated cleanly in the lower jaw corners.
 * - Werewolf: elongated predatory lupine muzzle bridge, tapered furred snout,
 *   carved wet black canine rhinarium with comma nostrils, dark scalloped upper
 *   flews, snarling articulated lower jaw, and interlocking upper & lower
 *   canine fangs + incisors rooted in dark gumlines.
 *
 * All meshes are pure Three.js BufferGeometries attached to the head bone so
 * they animate cleanly with head rotation, export to GLB/glTF, and render fast
 * on software WebGL.
 */
import * as THREE from 'three';
import type { CharacterConfig, CreatureParams } from '../../types/character';
import { clamp } from '../../core/math';
import type { FaceLandmarks } from '../anatomy/landmarks';
import { getNoseLeatherBumpTexture, getShaggyPeltTextures } from './proceduralTextures';

/**
 * Returns true when the creature should wear a full 3D sculpted beast muzzle
 * (Minotaur bovine muzzle or full Werewolf lupine muzzle).
 * Orcs (which use `werewolf` morphology with short `snoutLength < 0.55`) keep
 * their humanoid-bestial sculpted face + standalone lower tusks.
 */
export function hasSculptedBeastSnout(creature?: CreatureParams | null): boolean {
  if (!creature || creature.morphology === 'humanoid') return false;
  if (creature.morphology === 'minotaur' && creature.snoutLength >= 0.3) return true;
  if (creature.morphology === 'werewolf' && creature.snoutLength >= 0.55) return true;
  return false;
}

/**
 * Builds a smooth lofted organic tube/capsule with custom cross-section radii
 * and optional flattened bottom or cleft along its length.
 * Winding is strictly outward CCW (positive signed volume) for front-face lighting.
 */
function buildLoftedSnoutPart(
  rings: Array<{
    y: number;
    z: number;
    rx: number;
    ryTop: number;
    ryBot: number;
    squareness?: number;
    cleft?: number;
  }>,
  radialSegs = 22
): THREE.BufferGeometry {
  const ringCount = rings.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const r = rings[i];
    const v = i / Math.max(1, ringCount - 1);
    const sq = r.squareness ?? 0;
    const cleft = r.cleft ?? 0;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Superellipse squaring for bovine muzzle / lupine bridge definition
      const exp = 1 - sq * 0.34;
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), exp);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), exp);

      const ry = sy >= 0 ? r.ryTop : r.ryBot;
      const x = sx * r.rx;
      let y = r.y + sy * ry;
      let z = r.z;

      // Subtle philtrum / nasal median cleft on the front-bottom centerline
      if (cleft > 0 && sa < 0.25) {
        const centerFactor = Math.exp(-Math.pow(ca * 3.8, 2));
        z -= cleft * centerFactor;
        y += cleft * 0.22 * centerFactor * (sa < 0 ? 1 : 0);
      }

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  // Back cap at ring 0 (normal facing -Z) so every lofted part is a watertight closed solid
  const firstRing = rings[0];
  const backIdx = positions.length / 3;
  positions.push(0, firstRing.y, firstRing.z - 0.002);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(j + 1, j, backIdx);
  }

  // Side walls: rings advance along +Z while j advances CCW around +Z -> (b-a) x (c-a) points OUTWARD!
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Front cap at last ring (normal facing +Z)
  const lastRing = rings[ringCount - 1];
  const tipIdx = positions.length / 3;
  positions.push(0, lastRing.y, lastRing.z + 0.004);
  uvs.push(0.5, 1);
  const lastBase = (ringCount - 1) * stride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(lastBase + j, lastBase + j + 1, tipIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a curved tapered ivory tusk or predatory fang with strictly outward CCW normals. */
function buildCurvedFang(
  length: number,
  baseRadius: number,
  curveUp: number,
  curveOut: number,
  curveFwd: number,
  segLen = 9,
  segRad = 8
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segLen; i++) {
    const t = i / segLen;
    const rad = baseRadius * Math.pow(1 - t, 0.78) + 0.0004;
    const cx = curveOut * t * t;
    const cy = length * t * curveUp;
    const cz = curveFwd * Math.sin(t * Math.PI * 0.85);

    for (let j = 0; j <= segRad; j++) {
      const a = (j / segRad) * Math.PI * 2;
      const lx = Math.cos(a) * rad;
      const lz = Math.sin(a) * rad * 0.88;
      positions.push(cx + lx, cy, cz + lz);
      uvs.push(j / segRad, t);
    }
  }

  const stride = segRad + 1;
  // At a=0, b-a = (0,0,+1), c-a = (0,+sign(curveUp),0).
  // For outward (+1,0,0): when curveUp >= 0 use (c-a)x(b-a) = (a,c,b); when curveUp < 0 use (a,b,c).
  for (let i = 0; i < segLen; i++) {
    for (let j = 0; j < segRad; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      if (curveUp >= 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the Minotaur's sculpted bovine muzzle, wet dark nose pad with crescent
 * nostrils, heavy lower jaw, aged-bronze septum nose ring, and ivory tusks.
 */
function buildMinotaurMuzzle(
  config: CharacterConfig,
  lm: FaceLandmarks,
  headWidth: number
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CreatureMinotaurMuzzle';

  const c = config.creature;
  const sLen = clamp(c.snoutLength, 0.35, 1.0);
  const wScale = clamp(headWidth / 0.155, 0.84, 1.28);

  const skinBase = new THREE.Color(config.body.skinColor);
  const patternCol = new THREE.Color(c.skinPatternColor || config.body.skinColor);
  // Match painted head fur tone cleanly so bridge blends seamlessly into brow & cheeks
  const muzzleFurCol = skinBase.clone().lerp(patternCol, 0.56).multiplyScalar(0.86);
  const muzzleDarkCol = muzzleFurCol.clone().multiplyScalar(0.56);
  const noseLeatherCol = new THREE.Color('#221713');
  const nostrilDarkCol = new THREE.Color('#090606');
  const ivoryCol = new THREE.Color('#EFE6CF');
  const bronzeCol = new THREE.Color('#C28D3E');

  const noseBump = getNoseLeatherBumpTexture(128);
  const peltTex = getShaggyPeltTextures(`#${muzzleFurCol.getHexString()}`, 128);

  const furMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: peltTex.map,
    normalMap: peltTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: peltTex.roughnessMap,
    roughness: 0.84,
    metalness: 0.02,
  });
  const darkLipMat = new THREE.MeshStandardMaterial({
    color: muzzleDarkCol,
    roughness: 0.54,
    metalness: 0.03,
    bumpMap: noseBump,
    bumpScale: 0.0022,
  });
  const nosePadMat = new THREE.MeshStandardMaterial({
    color: noseLeatherCol,
    roughness: 0.34,
    metalness: 0.06,
    bumpMap: noseBump,
    bumpScale: 0.0038,
  });
  const nostrilMat = new THREE.MeshStandardMaterial({
    color: nostrilDarkCol,
    roughness: 0.88,
    metalness: 0.0,
  });
  const ivoryMat = new THREE.MeshStandardMaterial({
    color: ivoryCol,
    roughness: 0.28,
    metalness: 0.04,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: bronzeCol,
    roughness: 0.32,
    metalness: 0.84,
  });

  // Head-local facial anchors (anchored off noseBridge so snout length is exact & anatomical)
  const bridge = lm.noseBridge.position;
  const tip = lm.noseTip.position;
  const mouth = lm.mouthCenter.position;
  const chin = lm.chinTip.position;

  const muzzleFrontZ = Math.max(tip.z + 0.024, bridge.z + 0.052 + sLen * 0.024);
  const muzzleCenterY = mouth.y + (tip.y - mouth.y) * 0.42;

  // 1. Broad muscular bovine nasal bridge & upper muzzle housing embedded deep into cheeks/bridge
  const upperBridgeGeo = buildLoftedSnoutPart([
    { y: bridge.y + 0.003, z: bridge.z - 0.042, rx: 0.054 * wScale, ryTop: 0.028, ryBot: 0.039, squareness: 0.20 },
    { y: bridge.y - 0.006, z: bridge.z - 0.004, rx: 0.052 * wScale, ryTop: 0.027, ryBot: 0.037, squareness: 0.36 },
    { y: muzzleCenterY + 0.009, z: (bridge.z + muzzleFrontZ) * 0.50, rx: 0.049 * wScale, ryTop: 0.026, ryBot: 0.031, squareness: 0.56 },
    { y: muzzleCenterY + 0.004, z: muzzleFrontZ - 0.018, rx: 0.051 * wScale, ryTop: 0.024, ryBot: 0.025, squareness: 0.68, cleft: 0.004 },
    { y: muzzleCenterY + 0.002, z: muzzleFrontZ - 0.004, rx: 0.045 * wScale, ryTop: 0.020, ryBot: 0.019, squareness: 0.72, cleft: 0.005 },
  ], 24);
  const upperBridge = new THREE.Mesh(upperBridgeGeo, furMat);
  upperBridge.name = 'MinotaurMuzzleBridge';
  upperBridge.castShadow = true;
  upperBridge.receiveShadow = true;
  group.add(upperBridge);

  // 2. Sculpted wet dark bovine rhinarium (broad flat nose plate with philtrum cleft)
  const nosePadGeo = buildLoftedSnoutPart([
    { y: muzzleCenterY + 0.005, z: muzzleFrontZ - 0.018, rx: 0.047 * wScale, ryTop: 0.022, ryBot: 0.017, squareness: 0.72, cleft: 0.003 },
    { y: muzzleCenterY + 0.004, z: muzzleFrontZ - 0.005, rx: 0.049 * wScale, ryTop: 0.023, ryBot: 0.018, squareness: 0.78, cleft: 0.005 },
    { y: muzzleCenterY + 0.003, z: muzzleFrontZ + 0.005, rx: 0.045 * wScale, ryTop: 0.020, ryBot: 0.016, squareness: 0.76, cleft: 0.007 },
    { y: muzzleCenterY + 0.001, z: muzzleFrontZ + 0.010, rx: 0.034 * wScale, ryTop: 0.013, ryBot: 0.011, squareness: 0.65, cleft: 0.005 },
  ], 24);
  const nosePad = new THREE.Mesh(nosePadGeo, nosePadMat);
  nosePad.name = 'MinotaurRhinarium';
  nosePad.castShadow = true;
  nosePad.receiveShadow = true;
  group.add(nosePad);

  // 3. Flared bovine nostrils (outer rim + dark deep crescent cavity on both sides)
  for (const side of [-1, 1] as const) {
    const rimGeo = new THREE.TorusGeometry(0.0105 * wScale, 0.0040, 10, 18);
    rimGeo.scale(1.18, 0.70, 0.75);
    const rim = new THREE.Mesh(rimGeo, nosePadMat);
    rim.position.set(
      side * 0.023 * wScale,
      muzzleCenterY + 0.007,
      muzzleFrontZ + 0.005
    );
    rim.rotation.set(0.18, side * 0.44, -side * 0.22);
    group.add(rim);

    const cavityGeo = new THREE.SphereGeometry(0.0088 * wScale, 12, 10);
    cavityGeo.scale(1.12, 0.62, 0.45);
    const cavity = new THREE.Mesh(cavityGeo, nostrilMat);
    cavity.position.set(
      side * 0.023 * wScale,
      muzzleCenterY + 0.0065,
      muzzleFrontZ + 0.0075
    );
    cavity.rotation.set(0.16, side * 0.44, -side * 0.22);
    group.add(cavity);
  }

  // 4. Heavy muscular bovine lower jaw & dark lips (completely hides human mouth/chin)
  const jawY = mouth.y - 0.014;
  const lowerJawGeo = buildLoftedSnoutPart([
    { y: jawY - 0.005, z: bridge.z - 0.034, rx: 0.054 * wScale, ryTop: 0.025, ryBot: 0.029, squareness: 0.35 },
    { y: jawY - 0.006, z: (bridge.z + muzzleFrontZ) * 0.46, rx: 0.046 * wScale, ryTop: 0.021, ryBot: 0.025, squareness: 0.48 },
    { y: jawY - 0.005, z: muzzleFrontZ - 0.020, rx: 0.041 * wScale, ryTop: 0.017, ryBot: 0.021, squareness: 0.56 },
    { y: jawY - 0.003, z: muzzleFrontZ - 0.004, rx: 0.033 * wScale, ryTop: 0.013, ryBot: 0.015, squareness: 0.52 },
  ], 20);
  const lowerJaw = new THREE.Mesh(lowerJawGeo, furMat);
  lowerJaw.name = 'MinotaurLowerJaw';
  lowerJaw.castShadow = true;
  lowerJaw.receiveShadow = true;
  group.add(lowerJaw);

  // Dark mouth seam & upper/lower bovine lip roll
  const lipRollGeo = buildLoftedSnoutPart([
    { y: mouth.y - 0.004, z: (bridge.z + muzzleFrontZ) * 0.50, rx: 0.046 * wScale, ryTop: 0.012, ryBot: 0.013, squareness: 0.55 },
    { y: mouth.y - 0.005, z: muzzleFrontZ - 0.011, rx: 0.043 * wScale, ryTop: 0.011, ryBot: 0.012, squareness: 0.62, cleft: 0.004 },
    { y: mouth.y - 0.005, z: muzzleFrontZ - 0.001, rx: 0.035 * wScale, ryTop: 0.0085, ryBot: 0.0095, squareness: 0.58, cleft: 0.004 },
  ], 18);
  const lipRoll = new THREE.Mesh(lipRollGeo, darkLipMat);
  lipRoll.name = 'MinotaurLips';
  group.add(lipRoll);

  // Sculpted chin boss & throat dewlap merge
  const chinGeo = new THREE.SphereGeometry(0.030 * wScale, 16, 12);
  chinGeo.scale(1.15, 0.72, 1.05);
  const chinMesh = new THREE.Mesh(chinGeo, furMat);
  chinMesh.position.set(0, Math.min(chin.y + 0.008, jawY - 0.013), muzzleFrontZ - 0.028);
  group.add(chinMesh);

  // 5. Forged aged-bronze septum nose ring seated cleanly below the bovine nostrils
  const ringRadius = 0.0165 * wScale;
  const ringGeo = new THREE.TorusGeometry(ringRadius, 0.0031 * wScale, 12, 28);
  const noseRing = new THREE.Mesh(ringGeo, bronzeMat);
  noseRing.name = 'MinotaurNoseRing';
  noseRing.position.set(0, muzzleCenterY - 0.012, muzzleFrontZ + 0.006);
  noseRing.rotation.x = 0.22;
  noseRing.castShadow = true;
  group.add(noseRing);

  // Clasp bead at bottom of the septum ring
  const beadGeo = new THREE.CylinderGeometry(0.0044 * wScale, 0.0044 * wScale, 0.0075 * wScale, 10);
  beadGeo.rotateZ(Math.PI / 2);
  const bead = new THREE.Mesh(beadGeo, bronzeMat);
  bead.position.set(
    0,
    muzzleCenterY - 0.012 - ringRadius * Math.cos(0.22),
    muzzleFrontZ + 0.006 + ringRadius * Math.sin(0.22)
  );
  group.add(bead);

  // 6. Thick curved ivory lower tusks emerging cleanly from outer dark lip corners
  if (c.fangSize > 0.08) {
    const tuskLen = 0.022 + clamp(c.fangSize, 0.1, 1.0) * 0.018;
    const tuskRad = 0.0052 + clamp(c.fangSize, 0.1, 1.0) * 0.0024;
    for (const side of [-1, 1] as const) {
      const tuskGeo = buildCurvedFang(tuskLen, tuskRad, 1.0, side * 0.012, 0.007, 10, 10);
      const tusk = new THREE.Mesh(tuskGeo, ivoryMat);
      tusk.name = side < 0 ? 'MinotaurTuskL' : 'MinotaurTuskR';
      tusk.position.set(
        side * 0.034 * wScale,
        mouth.y - 0.010,
        muzzleFrontZ - 0.018
      );
      tusk.castShadow = true;
      tusk.userData.noOutline = true;
      group.add(tusk);
    }
  }

  return group;
}

/**
 * Builds the Werewolf's sculpted predatory lupine muzzle, wet black canine nose,
 * snarling dark flews & gumline, articulated lower jaw, and interlocking fangs.
 */
function buildWerewolfMuzzle(
  config: CharacterConfig,
  lm: FaceLandmarks,
  headWidth: number
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CreatureWerewolfMuzzle';

  const c = config.creature;
  const sLen = clamp(c.snoutLength, 0.55, 1.0);
  const wScale = clamp(headWidth / 0.152, 0.84, 1.24);

  const skinBase = new THREE.Color(config.body.skinColor);
  const patternCol = new THREE.Color(c.skinPatternColor || config.body.skinColor);
  // Match painted charcoal wolf face fur cleanly
  const bridgeFurCol = skinBase.clone().lerp(patternCol, 0.54).multiplyScalar(0.88);
  const muzzleTipCol = bridgeFurCol.clone().multiplyScalar(0.52);
  const noseBlackCol = new THREE.Color('#131216');
  const gumDarkCol = new THREE.Color('#2B1216');
  const fangIvoryCol = new THREE.Color('#F5EFE0');

  const noseBump = getNoseLeatherBumpTexture(128);
  const peltTex = getShaggyPeltTextures(`#${bridgeFurCol.getHexString()}`, 128);

  const furMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: peltTex.map,
    normalMap: peltTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: peltTex.roughnessMap,
    roughness: 0.84,
    metalness: 0.02,
  });
  const darkFlewsMat = new THREE.MeshStandardMaterial({
    color: muzzleTipCol,
    roughness: 0.48,
    metalness: 0.03,
    bumpMap: noseBump,
    bumpScale: 0.0018,
  });
  const nosePadMat = new THREE.MeshStandardMaterial({
    color: noseBlackCol,
    roughness: 0.25,
    metalness: 0.08,
    bumpMap: noseBump,
    bumpScale: 0.0032,
  });
  const gumMat = new THREE.MeshStandardMaterial({
    color: gumDarkCol,
    roughness: 0.36,
    metalness: 0.02,
  });
  const fangMat = new THREE.MeshStandardMaterial({
    color: fangIvoryCol,
    roughness: 0.22,
    metalness: 0.05,
  });

  const bridge = lm.noseBridge.position;
  const tip = lm.noseTip.position;
  const mouth = lm.mouthCenter.position;

  const muzzleFrontZ = Math.max(tip.z + 0.030, bridge.z + 0.056 + sLen * 0.036);
  const upperY = mouth.y + (tip.y - mouth.y) * 0.54;

  // 1. Elongated tapered lupine upper muzzle & nasal bridge
  const upperMuzzleGeo = buildLoftedSnoutPart([
    { y: bridge.y + 0.003, z: bridge.z - 0.038, rx: 0.047 * wScale, ryTop: 0.026, ryBot: 0.032, squareness: 0.22 },
    { y: bridge.y - 0.004, z: bridge.z + 0.002, rx: 0.042 * wScale, ryTop: 0.024, ryBot: 0.027, squareness: 0.32 },
    { y: upperY + 0.006, z: (bridge.z + muzzleFrontZ) * 0.52, rx: 0.035 * wScale, ryTop: 0.020, ryBot: 0.019, squareness: 0.42 },
    { y: upperY + 0.003, z: muzzleFrontZ - 0.022, rx: 0.029 * wScale, ryTop: 0.016, ryBot: 0.014, squareness: 0.48, cleft: 0.003 },
    { y: upperY + 0.001, z: muzzleFrontZ - 0.005, rx: 0.021 * wScale, ryTop: 0.012, ryBot: 0.009, squareness: 0.45, cleft: 0.004 },
  ], 22);
  const upperMuzzle = new THREE.Mesh(upperMuzzleGeo, furMat);
  upperMuzzle.name = 'WerewolfUpperMuzzle';
  upperMuzzle.castShadow = true;
  upperMuzzle.receiveShadow = true;
  group.add(upperMuzzle);

  // 2. Dark sculpted canine flews (snarling upper lip overhang) + dark inner gumline
  const flewsGeo = buildLoftedSnoutPart([
    { y: upperY - 0.010, z: (bridge.z + muzzleFrontZ) * 0.42, rx: 0.038 * wScale, ryTop: 0.010, ryBot: 0.009, squareness: 0.45 },
    { y: upperY - 0.009, z: muzzleFrontZ - 0.024, rx: 0.030 * wScale, ryTop: 0.009, ryBot: 0.008, squareness: 0.50, cleft: 0.003 },
    { y: upperY - 0.007, z: muzzleFrontZ - 0.006, rx: 0.021 * wScale, ryTop: 0.0075, ryBot: 0.0065, squareness: 0.45, cleft: 0.004 },
  ], 18);
  const flews = new THREE.Mesh(flewsGeo, darkFlewsMat);
  flews.name = 'WerewolfUpperFlews';
  group.add(flews);

  const upperGumGeo = new THREE.CylinderGeometry(0.022 * wScale, 0.027 * wScale, 0.008, 14, 1, false, -Math.PI * 0.65, Math.PI * 1.3);
  upperGumGeo.scale(1.0, 1.0, 1.30);
  const upperGum = new THREE.Mesh(upperGumGeo, gumMat);
  upperGum.position.set(0, upperY - 0.014, muzzleFrontZ - 0.030);
  group.add(upperGum);

  // 3. Carved wet black canine rhinarium nose pad at tip of snout
  const nosePadGeo = buildLoftedSnoutPart([
    { y: upperY + 0.005, z: muzzleFrontZ - 0.011, rx: 0.020 * wScale, ryTop: 0.013, ryBot: 0.010, squareness: 0.52, cleft: 0.002 },
    { y: upperY + 0.005, z: muzzleFrontZ - 0.001, rx: 0.021 * wScale, ryTop: 0.013, ryBot: 0.011, squareness: 0.60, cleft: 0.004 },
    { y: upperY + 0.004, z: muzzleFrontZ + 0.006, rx: 0.017 * wScale, ryTop: 0.010, ryBot: 0.0085, squareness: 0.55, cleft: 0.005 },
  ], 20);
  const nosePad = new THREE.Mesh(nosePadGeo, nosePadMat);
  nosePad.name = 'WerewolfRhinarium';
  nosePad.castShadow = true;
  group.add(nosePad);

  // Comma nostrils carved into canine nose pad
  const nostrilDarkMat = new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.9 });
  for (const side of [-1, 1] as const) {
    const nostGeo = new THREE.SphereGeometry(0.0050 * wScale, 10, 8);
    nostGeo.scale(1.25, 0.68, 0.45);
    const nost = new THREE.Mesh(nostGeo, nostrilDarkMat);
    nost.position.set(side * 0.0092 * wScale, upperY + 0.0055, muzzleFrontZ + 0.0065);
    nost.rotation.set(0.12, side * 0.45, -side * 0.35);
    group.add(nost);
  }

  // 4. Snarling lower lupine jaw (slightly parted to showcase interlocking fangs)
  const jawBaseY = mouth.y - 0.017;
  const lowerJawGeo = buildLoftedSnoutPart([
    { y: jawBaseY - 0.005, z: bridge.z - 0.034, rx: 0.043 * wScale, ryTop: 0.017, ryBot: 0.021, squareness: 0.28 },
    { y: jawBaseY - 0.007, z: (bridge.z + muzzleFrontZ) * 0.48, rx: 0.031 * wScale, ryTop: 0.013, ryBot: 0.016, squareness: 0.38 },
    { y: jawBaseY - 0.008, z: muzzleFrontZ - 0.026, rx: 0.022 * wScale, ryTop: 0.010, ryBot: 0.012, squareness: 0.42 },
    { y: jawBaseY - 0.008, z: muzzleFrontZ - 0.011, rx: 0.015 * wScale, ryTop: 0.0075, ryBot: 0.0085, squareness: 0.40 },
  ], 18);
  const lowerJaw = new THREE.Mesh(lowerJawGeo, furMat);
  lowerJaw.name = 'WerewolfLowerJaw';
  lowerJaw.castShadow = true;
  lowerJaw.receiveShadow = true;
  group.add(lowerJaw);

  // Dark inner mouth cavity between upper & lower jaws
  const cavityGeo = new THREE.SphereGeometry(0.022 * wScale, 12, 10);
  cavityGeo.scale(1.05, 0.52, 1.55);
  const cavity = new THREE.Mesh(cavityGeo, gumMat);
  cavity.position.set(0, mouth.y - 0.011, muzzleFrontZ - 0.038);
  group.add(cavity);

  // 5. Interlocking upper & lower predatory canine fangs + front incisors rooted cleanly in gumlines
  const fangFactor = clamp(c.fangSize, 0.15, 1.0);
  const upperCanineLen = 0.016 + fangFactor * 0.014;
  const lowerCanineLen = 0.013 + fangFactor * 0.010;

  for (const side of [-1, 1] as const) {
    const uFangGeo = buildCurvedFang(upperCanineLen, 0.0038 + fangFactor * 0.0012, -1.0, side * 0.002, -0.0022, 8, 8);
    const uFang = new THREE.Mesh(uFangGeo, fangMat);
    uFang.name = side < 0 ? 'WerewolfUpperFangL' : 'WerewolfUpperFangR';
    uFang.position.set(side * 0.0165 * wScale, upperY - 0.012, muzzleFrontZ - 0.020);
    uFang.castShadow = true;
    uFang.userData.noOutline = true;
    group.add(uFang);

    const lFangGeo = buildCurvedFang(lowerCanineLen, 0.0032 + fangFactor * 0.0010, 1.0, side * 0.0022, 0.0014, 8, 8);
    const lFang = new THREE.Mesh(lFangGeo, fangMat);
    lFang.name = side < 0 ? 'WerewolfLowerFangL' : 'WerewolfLowerFangR';
    lFang.position.set(side * 0.0135 * wScale, jawBaseY - 0.001, muzzleFrontZ - 0.024);
    lFang.userData.noOutline = true;
    group.add(lFang);

    const pmGeo = new THREE.ConeGeometry(0.0030, 0.0085, 6);
    pmGeo.rotateX(Math.PI);
    const pm = new THREE.Mesh(pmGeo, fangMat);
    pm.position.set(side * 0.0235 * wScale, upperY - 0.014, muzzleFrontZ - 0.034);
    pm.userData.noOutline = true;
    group.add(pm);
  }

  for (let k = 0; k < 4; k++) {
    const frac = (k - 1.5) / 1.5;
    const incGeo = new THREE.ConeGeometry(0.0022, 0.0070, 6);
    incGeo.rotateX(Math.PI);
    const inc = new THREE.Mesh(incGeo, fangMat);
    inc.position.set(
      frac * 0.0090 * wScale,
      upperY - 0.013,
      muzzleFrontZ - 0.014 - Math.abs(frac) * 0.0025
    );
    inc.userData.noOutline = true;
    group.add(inc);
  }

  return group;
}

/**
 * Builds the appropriate 3D anatomical beast snout assembly in head-local space
 * if the creature's morphology warrants one, returning null otherwise.
 */
export function buildSculptedBeastSnout(
  config: CharacterConfig,
  lm: FaceLandmarks,
  headWidth: number
): THREE.Group | null {
  const c = config.creature;
  if (!hasSculptedBeastSnout(c)) return null;
  if (c.morphology === 'minotaur') {
    return buildMinotaurMuzzle(config, lm, headWidth);
  }
  if (c.morphology === 'werewolf') {
    return buildWerewolfMuzzle(config, lm, headWidth);
  }
  return null;
}
