import * as THREE from 'three';
import { CharacterConfig, CreaturePupilShape } from '../../types/character';
import { ModuleBuildContext } from '../builders/context';
import { FaceLandmarks } from '../anatomy/landmarks';
import { shiftHex } from '../colorUtils';
import { getKeratinHornTextures } from './proceduralTextures';
import { buildBeastManeAndRuffGroup } from './anisotropicHairShader';
import { parseHexColorRgb } from './creatureSkinOverlay';
import { buildSculptedBeastSnout, hasSculptedBeastSnout } from './creatureSnout';
import { clamp } from '../../core/math';

export interface CreatureHeadAttachmentInput {
  ctx: ModuleBuildContext;
  group: THREE.Group;
  config: CharacterConfig;
  wireframe: boolean;
  landmarks: FaceLandmarks;
  headOrigin: [number, number, number];
  cranium?: {
    center: [number, number, number];
    radii: [number, number, number];
  };
  /** Baked world-space `hm08` compact positions so horns sample & embed directly into the sculpted skull. */
  skullPositions?: Float32Array;
}

/**
 * Samples the actual sculpted `hm08` cranium surface in `rig.head` local space closest to a
 * desired outward ray direction from `cranium.center`, returning the exact skin point & outward normal.
 * Eliminates floating horn bosses completely!
 */
function sampleSkullSurfaceAnchor(
  skullPositions: Float32Array | undefined,
  headOrigin: [number, number, number],
  craniumCenter: [number, number, number],
  craniumRadii: [number, number, number],
  targetDir: THREE.Vector3,
  fallback: THREE.Vector3
): { point: THREE.Vector3; normal: THREE.Vector3 } {
  const dir = targetDir.clone().normalize();
  if (!skullPositions || skullPositions.length < 18) {
    return { point: fallback.clone(), normal: dir };
  }

  const [cx, cy, cz] = craniumCenter;
  const [rx, ry, rz] = craniumRadii;
  const hx = headOrigin[0];
  const hy = headOrigin[1];
  const hz = headOrigin[2];
  const maxR = Math.max(rx, ry, rz) * 1.45;
  const minY = cy - ry * 0.28;

  let bestDot = -Infinity;
  let bestPt = fallback.clone();
  let bestDist = 0;

  // Stride slightly on large meshes for instant sampling while maintaining sub-millimeter precision
  const vertCount = skullPositions.length / 3;
  const step = vertCount > 20000 ? 2 : 1;
  for (let i = 0; i < vertCount; i += step) {
    const lx = skullPositions[i * 3] - hx;
    const ly = skullPositions[i * 3 + 1] - hy;
    const lz = skullPositions[i * 3 + 2] - hz;
    if (ly < minY) continue;
    const dx = lx - cx;
    const dy = ly - cy;
    const dz = lz - cz;
    const d = Math.hypot(dx, dy, dz);
    if (d < ry * 0.45 || d > maxR) continue;
    const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
    if (dot > bestDot || (dot > bestDot - 0.015 && d > bestDist)) {
      bestDot = dot;
      bestDist = d;
      bestPt.set(lx, ly, lz);
    }
  }

  if (bestDot < 0.65) {
    return { point: fallback.clone(), normal: dir };
  }
  return { point: bestPt, normal: dir };
}

/**
 * Generates a swept, longitudinally fluted, transversely annulated keratin horn/spine mesh
 * with a dramatically flared root collar (`t = 0..0.14`) so the shaft emerges seamlessly
 * straight out of the skull skin with ZERO detached floating spheres!
 */
function buildSweptHornGeometry(
  curvePoints: THREE.Vector3[],
  radiusFn: (t: number) => number,
  segments = 24,
  radialSegments = 14,
  ridgeStrength = 0.075,
  fluteCount = 0,
  rootFlare = 0.28
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(curvePoints, false, 'centripetal');
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    // Smooth keratin root flare embedded directly inside skull temple + strong annulation rings
    const flare = rootFlare > 0 ? 1.0 + rootFlare * Math.exp(-Math.pow(t / 0.12, 2)) : 1.0;
    const ridgeFade = Math.pow(clamp(1 - t * 0.85, 0, 1), 0.72);
    const ridge = ridgeStrength > 0 ? 1 + ridgeStrength * Math.sin(t * Math.PI * 18) * ridgeFade : 1;
    const baseR = Math.max(0.001, radiusFn(t) * flare * ridge);

    // Subtle vertex-color melanin AO: darker porous root fading cleanly to rich keratin shaft & glossy tip
    const rootDark = 0.62 + 0.38 * clamp(t / 0.22, 0, 1);
    const ringShade = 1.0 - 0.12 * (0.5 - 0.5 * Math.sin(t * Math.PI * 18)) * ridgeFade;
    const tipDark = t > 0.78 ? 1.0 - ((t - 0.78) / 0.22) * 0.24 : 1.0;
    const cVal = rootDark * ringShade * tipDark;

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Slight elliptical cross-section + longitudinal flutes for authentic ram/bull/devil keratin
      const flute = fluteCount > 0 ? 1.0 + 0.045 * Math.sin(a * fluteCount + t * 5.0) * ridgeFade : 1.0;
      const rx = baseR * 0.92 * flute;
      const ry = baseR * 1.08 * flute;
      positions.push(
        center.x + N.x * ca * rx + B.x * sa * ry,
        center.y + N.y * ca * rx + B.y * sa * ry,
        center.z + N.z * ca * rx + B.z * sa * ry
      );
      uvs.push(u, t);
      colors.push(cVal, cVal, cVal);
    }
  }

  const ringStride = radialSegments + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + j + 1;
      const d = i * ringStride + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  // Cap embedded root (watertight!)
  const rootCenterIdx = positions.length / 3;
  const startPt = curve.getPointAt(0);
  positions.push(startPt.x, startPt.y, startPt.z);
  uvs.push(0.5, 0);
  colors.push(0.42, 0.42, 0.42);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(j + 1, rootCenterIdx, j);
  }

  // Cap tapered tip cleanly
  const tipCenterIdx = positions.length / 3;
  const endPt = curve.getPointAt(1);
  const endTan = curve.getTangentAt(1);
  positions.push(endPt.x + endTan.x * 0.004, endPt.y + endTan.y * 0.004, endPt.z + endTan.z * 0.004);
  uvs.push(0.5, 1);
  colors.push(0.52, 0.52, 0.52);
  const lastRingStart = segments * ringStride;
  for (let j = 0; j < radialSegments; j++) {
    indices.push(lastRingStart + j, tipCenterIdx, lastRingStart + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a true 3D sculpted concave parametric beast ear pinna (`bovine`, `lupine`, `feline`)
 * with rolled thickened helix rim, deep acoustic concha bowl, tapered tip, broad skull-seated
 * cartilage root, and natural vertex-color outer-fur -> inner-pink-brown gradient!
 */
function buildSculptedPinnaGeometry(
  style: 'bovine' | 'lupine' | 'feline',
  outerHex: string,
  innerHex: string,
  side: 1 | -1
): THREE.BufferGeometry {
  const isBovine = style === 'bovine';
  const isCat = style === 'feline';
  const rows = 12;
  const cols = 12;
  const len = isBovine ? 0.112 : isCat ? 0.072 : 0.104;
  const maxWidth = isBovine ? 0.044 : isCat ? 0.036 : 0.034;
  const thickness = isBovine ? 0.0075 : 0.0055;
  const bowlDepth = isBovine ? 0.019 : isCat ? 0.014 : 0.017;

  const [oR, oG, oB] = parseHexColorRgb(outerHex);
  const [iR, iG, iB] = parseHexColorRgb(innerHex);
  const tmpCol = new THREE.Color();

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // Two closed surfaces stitched seamlessly along left/right helix edges (front concave inner + back convex outer)
  const sampleProfile = (v: number): { w: number; bendY: number; bendZ: number } => {
    if (isBovine) {
      // Teardrop leaf ear curving gracefully outward/slightly forward & gently drooping tip
      const w = maxWidth * (0.42 + Math.sin(Math.pow(v, 0.72) * Math.PI) * 0.72) * (1 - Math.pow(v, 2.8) * 0.65);
      const bendY = Math.sin(v * Math.PI * 0.85) * 0.008 - v * v * 0.022;
      const bendZ = Math.sin(v * Math.PI * 0.6) * 0.012;
      return { w, bendY, bendZ };
    }
    // Lupine / feline pointed triangular-leaf ear curving forward softly
    const w = maxWidth * Math.pow(Math.max(0.02, 1 - v), 0.78) * (0.85 + Math.sin(v * Math.PI * 0.75) * 0.25);
    const bendY = 0;
    const bendZ = Math.sin(v * Math.PI * 0.55) * 0.009;
    return { w, bendY, bendZ };
  };

  for (let face = 0; face < 2; face++) {
    const isInner = face === 0;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows; // 0 = skull root (buried deep inside head!), 1 = tip
      const { w, bendY, bendZ } = sampleProfile(v);

      for (let j = 0; j <= cols; j++) {
        const uNorm = j / cols;
        const u = uNorm * 2 - 1; // -1..+1 across ear width
        const cup = (1 - u * u) * Math.sin(Math.pow(v, 0.75) * Math.PI);
        const rimRoll = Math.pow(Math.abs(u), 2.4) * Math.sin(v * Math.PI) * 0.004;

        let x: number;
        let y: number;
        let z: number;

        const halfThick = thickness * (0.55 + 0.45 * (1 - v)) * (0.4 + 0.6 * Math.abs(u));
        const depthOffset = isInner
          ? -cup * bowlDepth + halfThick * 0.35 + rimRoll
          : -cup * bowlDepth - halfThick - rimRoll * 0.35;

        if (isBovine) {
          // Extends laterally along `side * X` with concave inner bowl facing forward (`+Z`)
          x = side * (v * len - 0.02); // -0.02 embeds root deeply inside temporal skull!
          y = u * w + bendY;
          z = depthOffset + bendZ;
        } else {
          // Upright pointed ear extending along `+Y`, tilted slightly outward with hollow bowl facing `+Z`
          x = u * w * side;
          y = v * len - 0.016; // -0.016 embeds cartilage root deep inside skull!
          z = depthOffset + bendZ;
        }

        positions.push(x, y, z);
        uvs.push(uNorm, v);

        // Rich shading: deep inner concha bowl blends warm pink-brown darkened by acoustic cavity AO
        const cavity = isInner ? clamp((1 - Math.abs(u) * 1.15) * Math.sin(v * Math.PI), 0, 1) : 0;
        const ao = isInner ? 1.0 - cavity * 0.38 : 0.92 + v * 0.08;
        const innerMix = isInner ? clamp(cavity * 1.18, 0, 1) : 0;
        const r = (oR * (1 - innerMix) + iR * innerMix) * ao;
        const g = (oG * (1 - innerMix) + iG * innerMix) * ao;
        const b = (oB * (1 - innerMix) + iB * innerMix) * ao;
        tmpCol.setRGB(clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255, THREE.SRGBColorSpace);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }
  }

  const stride = cols + 1;
  const faceVerts = (rows + 1) * stride;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      // Inner face (+Z normal)
      const a0 = i * stride + j;
      const b0 = (i + 1) * stride + j;
      const c0 = (i + 1) * stride + j + 1;
      const d0 = i * stride + j + 1;
      indices.push(a0, d0, b0, b0, d0, c0);
      // Outer face (-Z normal)
      const a1 = faceVerts + a0;
      const b1 = faceVerts + b0;
      const c1 = faceVerts + c0;
      const d1 = faceVerts + d0;
      indices.push(a1, b1, d1, b1, c1, d1);
    }
  }

  // Stitch left & right helix rims watertight!
  for (let i = 0; i < rows; i++) {
    const lI0 = i * stride;
    const lI1 = (i + 1) * stride;
    const lO0 = faceVerts + lI0;
    const lO1 = faceVerts + lI1;
    indices.push(lI0, lI1, lO0, lO0, lI1, lO1);

    const rI0 = i * stride + cols;
    const rI1 = (i + 1) * stride + cols;
    const rO0 = faceVerts + rI0;
    const rO1 = faceVerts + rI1;
    indices.push(rI0, rO0, rI1, rO0, rO1, rI1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds specialized eye pupil & glow accents inside `eyePivot` so reptilian,
 * feline, goat/bovine, and luminescent creature eyes read unmistakably at all distances.
 */
export function buildCreatureEyePupil(
  eyeRadius: number,
  irisAngle: number,
  pupilSize: number,
  pupilShape: CreaturePupilShape,
  pupilMat: THREE.Material,
  irisMat: THREE.Material
): { meshes: THREE.Mesh[]; emissiveIrisBoost: boolean } {
  const meshes: THREE.Mesh[] = [];
  const scaleFactor = THREE.MathUtils.clamp(pupilSize, 0.55, 1.35);

  if (pupilShape === 'slit_vertical') {
    const heightR = Math.sin(irisAngle * 0.86) * eyeRadius * 1.025;
    const widthR = heightR * 0.24 * scaleFactor;
    const geo = new THREE.SphereGeometry(1, 14, 10);
    geo.scale(widthR, heightR, eyeRadius * 0.12);
    const slit = new THREE.Mesh(geo, pupilMat);
    slit.position.z = eyeRadius * 0.965;
    slit.userData.noOutline = true;
    meshes.push(slit);
  } else if (pupilShape === 'goat_horizontal') {
    const widthR = Math.sin(irisAngle * 0.82) * eyeRadius * 0.95;
    const heightR = widthR * 0.34 * scaleFactor;
    const geo = new THREE.SphereGeometry(1, 14, 10);
    geo.scale(widthR, heightR, eyeRadius * 0.12);
    const bar = new THREE.Mesh(geo, pupilMat);
    bar.position.z = eyeRadius * 0.965;
    bar.userData.noOutline = true;
    meshes.push(bar);
  } else if (pupilShape === 'glow') {
    const auraGeo = new THREE.SphereGeometry(
      eyeRadius * 1.022,
      18,
      10,
      0,
      Math.PI * 2,
      0,
      irisAngle * 0.72
    );
    auraGeo.rotateX(Math.PI / 2);
    const auraMat = irisMat.clone();
    if (auraMat instanceof THREE.MeshStandardMaterial) {
      auraMat.emissive.copy(auraMat.color);
      auraMat.emissiveIntensity = 0.85;
    }
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.userData.noOutline = true;
    meshes.push(aura);

    const slitH = Math.sin(irisAngle * 0.78) * eyeRadius;
    const slitGeo = new THREE.SphereGeometry(1, 12, 8);
    slitGeo.scale(slitH * 0.2 * scaleFactor, slitH, eyeRadius * 0.11);
    const slit = new THREE.Mesh(slitGeo, pupilMat);
    slit.position.z = eyeRadius * 0.975;
    slit.userData.noOutline = true;
    meshes.push(slit);
  } else {
    const pupilAngle = irisAngle * 0.46 * scaleFactor;
    const pupilGeo = new THREE.SphereGeometry(eyeRadius * 1.024, 16, 8, 0, Math.PI * 2, 0, pupilAngle);
    pupilGeo.rotateX(Math.PI / 2);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.userData.noOutline = true;
    meshes.push(pupil);
  }

  return { meshes, emissiveIrisBoost: pupilShape === 'glow' };
}

/**
 * Attaches procedural 3D cranial horns (sampled & embedded directly into `hm08` skull temples!),
 * aquatic/dorsal crests, post-sculpt gum-seated fangs/tusks, true concave sculpted beast ears,
 * and swept-back anisotropic beast mane/ruff cards onto `rig.head`.
 */
export function buildCreatureHeadAttachments({
  ctx,
  group,
  config,
  wireframe,
  landmarks: lm,
  headOrigin,
  cranium,
  skullPositions,
}: CreatureHeadAttachmentInput): void {
  const c = config.creature;
  const poly = config.materials.polyDensity;
  const segs = poly < 0.8 ? 16 : poly > 1.2 ? 28 : 24;
  const radSegs = poly < 0.8 ? 10 : poly > 1.2 ? 16 : 14;

  const cranCenter: [number, number, number] = cranium?.center ?? [0, 0.10, 0.01];
  const cranRadii: [number, number, number] = cranium?.radii ?? [0.08, 0.10, 0.09];
  const [headRx, headRy] = cranRadii;
  const [, cranCy, cranCz] = cranCenter;

  // Procedural keratin PBR texture set inspired by `boytchev/tsl-textures`
  const hornTex = getKeratinHornTextures(c.hornColor, 128);
  const hornMat = ctx.makeMat(
    {
      color: '#ffffff',
      vertexColors: true,
      map: hornTex.map,
      normalMap: hornTex.normalMap,
      roughnessMap: hornTex.roughnessMap,
      normalScale: 0.9,
      roughness: 0.65,
      metalness: 0.05,
    },
    config,
    wireframe
  );

  // --- 1. Cranial Horns & Sagittal Crests (NO floating sphere bosses!) ---
  if (c.hornStyle !== 'none' && c.hornSize > 0.05) {
    const hs = THREE.MathUtils.clamp(c.hornSize, 0.25, 2.0);
    const hornGroup = new THREE.Group();
    hornGroup.name = 'CreatureHorns';

    if (c.hornStyle === 'crest') {
      const count = 5;
      for (let k = 0; k < count; k++) {
        const u = k / (count - 1);
        const startPt = new THREE.Vector3(
          0,
          lm.foreheadCenter.position.y * (1 - u * 0.55) + lm.crownTop.position.y * (u * 0.95) - 0.018,
          lm.foreheadCenter.position.z * (1 - u * 1.28) + lm.napeCenter.position.z * (u * 0.72) - 0.01
        );
        const spineLen = (0.046 + Math.sin(u * Math.PI * 0.85) * 0.055) * hs;
        const pts = [
          startPt,
          startPt.clone().add(new THREE.Vector3(0, spineLen * 0.58, -spineLen * 0.34)),
          startPt.clone().add(new THREE.Vector3(0, spineLen * 0.88, -spineLen * 0.86)),
        ];
        const geo = buildSweptHornGeometry(
          pts,
          (t) => (0.012 - u * 0.002) * hs * Math.pow(1 - t * 0.88, 0.72),
          Math.max(10, Math.floor(segs * 0.65)),
          radSegs,
          0.03,
          0,
          0.22
        );
        const m = new THREE.Mesh(geo, hornMat);
        m.castShadow = true;
        hornGroup.add(m);
      }
    } else {
      for (const side of [-1, 1] as const) {
        // Choose anatomically accurate cranial origin direction per horn style
        const targetDir =
          c.hornStyle === 'bull'
            ? new THREE.Vector3(side * 0.78, 0.58, 0.22)
            : c.hornStyle === 'ram'
              ? new THREE.Vector3(side * 0.74, 0.62, 0.14)
              : c.hornStyle === 'stag'
                ? new THREE.Vector3(side * 0.52, 0.84, 0.12)
                : new THREE.Vector3(side * 0.58, 0.66, 0.42);

        const fallback = new THREE.Vector3(
          side * headRx * 0.66,
          cranCy + headRy * 0.56,
          cranCz + 0.015
        );
        const { point: skinPt, normal: surfN } = sampleSkullSurfaceAnchor(
          skullPositions,
          headOrigin,
          cranCenter,
          cranRadii,
          targetDir,
          fallback
        );

        // Seat root DEEP inside skull (2.2–2.8cm inward along skull normal) so horn literally grows out of bone!
        const embedDepth = c.hornStyle === 'bull' ? 0.028 : c.hornStyle === 'ram' ? 0.026 : 0.022;
        const root = skinPt.clone().addScaledVector(surfN, -embedDepth);
        let pts: THREE.Vector3[];
        let baseR = 0.022 * hs;
        let flutes = 0;

        if (c.hornStyle === 'bull') {
          baseR = 0.028 * hs;
          flutes = 6;
          pts = [
            root.clone(),
            skinPt.clone().add(new THREE.Vector3(side * 0.028 * hs, 0.012 * hs, -0.004 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.088 * hs, 0.022 * hs, 0.018 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.126 * hs, 0.082 * hs, 0.068 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.118 * hs, 0.165 * hs, 0.112 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.072 * hs, 0.215 * hs, 0.128 * hs)),
          ];
        } else if (c.hornStyle === 'ram') {
          baseR = 0.023 * hs;
          flutes = 8;
          pts = [
            root.clone(),
            skinPt.clone().add(new THREE.Vector3(side * 0.020 * hs, 0.028 * hs, -0.018 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.056 * hs, 0.042 * hs, -0.068 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.084 * hs, -0.018 * hs, -0.086 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.082 * hs, -0.066 * hs, -0.032 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.068 * hs, -0.052 * hs, 0.024 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.056 * hs, -0.016 * hs, 0.042 * hs)),
          ];
        } else if (c.hornStyle === 'stag') {
          baseR = 0.015 * hs;
          flutes = 5;
          pts = [
            root.clone(),
            skinPt.clone().add(new THREE.Vector3(side * 0.032 * hs, 0.058 * hs, -0.024 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.086 * hs, 0.135 * hs, -0.048 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.112 * hs, 0.225 * hs, -0.018 * hs)),
          ];
          const tine1Base = pts[1].clone();
          const tine1Geo = buildSweptHornGeometry(
            [
              tine1Base,
              tine1Base.clone().add(new THREE.Vector3(side * 0.022 * hs, 0.036 * hs, 0.052 * hs)),
              tine1Base.clone().add(new THREE.Vector3(side * 0.026 * hs, 0.076 * hs, 0.076 * hs)),
            ],
            (t) => baseR * 0.62 * Math.pow(1 - t * 0.9, 0.75),
            10,
            8,
            0.04,
            4,
            0.18
          );
          const tine2Base = pts[2].clone();
          const tine2Geo = buildSweptHornGeometry(
            [
              tine2Base,
              tine2Base.clone().add(new THREE.Vector3(side * 0.036 * hs, 0.045 * hs, 0.028 * hs)),
              tine2Base.clone().add(new THREE.Vector3(side * 0.042 * hs, 0.096 * hs, 0.042 * hs)),
            ],
            (t) => baseR * 0.52 * Math.pow(1 - t * 0.9, 0.75),
            10,
            8,
            0.04,
            4,
            0.18
          );
          const t1 = new THREE.Mesh(tine1Geo, hornMat);
          const t2 = new THREE.Mesh(tine2Geo, hornMat);
          t1.castShadow = true;
          t2.castShadow = true;
          hornGroup.add(t1, t2);
        } else {
          // Devil / draconic swept-back horns
          baseR = 0.019 * hs;
          flutes = 6;
          pts = [
            root.clone(),
            skinPt.clone().add(new THREE.Vector3(side * 0.022 * hs, 0.044 * hs, -0.018 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.048 * hs, 0.112 * hs, -0.068 * hs)),
            skinPt.clone().add(new THREE.Vector3(side * 0.046 * hs, 0.188 * hs, -0.096 * hs)),
          ];
        }

        const hornGeo = buildSweptHornGeometry(
          pts,
          (t) => baseR * Math.pow(Math.max(0.06, 1 - t * 0.92), 0.74),
          segs,
          radSegs,
          c.hornStyle === 'ram' ? 0.11 : c.hornStyle === 'bull' ? 0.055 : 0.04,
          flutes,
          0.34
        );
        const hornMesh = new THREE.Mesh(hornGeo, hornMat);
        hornMesh.castShadow = true;
        hornMesh.receiveShadow = true;
        hornGroup.add(hornMesh);
      }
    }

    group.add(hornGroup);
  }

  // --- 2. Real Sculpted Concave Beast Ears (`lupine`, `feline`, `bovine`, `fin`) ---
  if (
    c.beastEarStyle === 'lupine' ||
    c.beastEarStyle === 'feline' ||
    c.beastEarStyle === 'bovine' ||
    c.beastEarStyle === 'fin'
  ) {
    const earOuterHex =
      c.beastEarStyle === 'lupine' || c.beastEarStyle === 'bovine'
        ? c.skinPatternColor
        : config.body.skinColor;
    const earInnerHex =
      c.beastEarStyle === 'bovine'
        ? shiftHex(config.body.skinColor, 0.10)
        : shiftHex(config.body.skinColor, -0.14);

    const earMat = ctx.makeMat(
      {
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.02,
      },
      config,
      wireframe
    );
    const finMembraneMat = ctx.makeMat(
      { color: c.skinPatternColor, roughness: 0.28, metalness: 0.06 },
      config,
      wireframe
    );

    const earGroup = new THREE.Group();
    earGroup.name = 'CreatureEars';

    for (const side of [-1, 1] as const) {
      const earAnchor = side > 0 ? lm.leftEar.position : lm.rightEar.position;
      const earPivot = new THREE.Group();

      if (c.beastEarStyle === 'lupine' || c.beastEarStyle === 'feline') {
        const isCat = c.beastEarStyle === 'feline';
        const { point: skullEarPt } = sampleSkullSurfaceAnchor(
          skullPositions,
          headOrigin,
          cranCenter,
          cranRadii,
          new THREE.Vector3(side * 0.56, 0.80, 0.14),
          new THREE.Vector3(side * headRx * 0.54, cranCy + headRy * 0.70, cranCz + 0.005)
        );
        earPivot.position.copy(skullEarPt).add(new THREE.Vector3(-side * 0.006, -0.012, -0.004));
        earPivot.rotation.set(-0.14, side * 0.18, -side * (isCat ? 0.36 : 0.22));

        const geo = buildSculptedPinnaGeometry(
          c.beastEarStyle,
          earOuterHex,
          earInnerHex,
          side
        );
        const earMesh = new THREE.Mesh(geo, earMat);
        earMesh.castShadow = true;
        earMesh.receiveShadow = true;
        earPivot.add(earMesh);
      } else if (c.beastEarStyle === 'bovine') {
        // Real drooping concave bovine pinna seated deep into temporal skull below bull horns!
        earPivot.position.set(
          earAnchor.x * 0.88 - side * 0.006,
          earAnchor.y + 0.002,
          earAnchor.z - 0.008
        );
        earPivot.rotation.set(0.18, -side * 0.24, -side * 0.22);

        const geo = buildSculptedPinnaGeometry(
          'bovine',
          earOuterHex,
          earInnerHex,
          side
        );
        const earMesh = new THREE.Mesh(geo, earMat);
        earMesh.castShadow = true;
        earMesh.receiveShadow = true;
        earPivot.add(earMesh);
      } else {
        // Sculpted curved multi-ray scalloped webbed aquatic ear-fin (Naga / Mermaid)
        const finSkinMat = ctx.makeMat(
          { color: config.body.skinColor, roughness: config.materials.skinRoughness, metalness: 0.04, isSkin: true },
          config,
          wireframe
        );
        earPivot.position.set(earAnchor.x * 0.86, earAnchor.y + 0.006, earAnchor.z - 0.006);
        earPivot.rotation.set(0.04, -side * 0.34, -side * 0.14);

        const rayCount = 5;
        const rayCurves: THREE.Vector3[][] = [];
        for (let ray = 0; ray < rayCount; ray++) {
          const u = ray / (rayCount - 1);
          const len = 0.052 + Math.sin(u * Math.PI * 0.88 + 0.18) * 0.046;
          const pitch = (u - 0.42) * 1.12;
          const flareOut = 0.018 + (1 - Math.abs(u - 0.5) * 1.4) * 0.018;
          const p0 = new THREE.Vector3(-side * 0.006, (u - 0.5) * 0.018, 0.004);
          const p1 = new THREE.Vector3(side * flareOut * 0.65, Math.sin(pitch) * len * 0.48, -len * 0.46);
          const p2 = new THREE.Vector3(side * flareOut, Math.sin(pitch) * len * 0.96, -len);
          rayCurves.push([p0, p1, p2]);

          const rayGeo = buildSweptHornGeometry(
            [p0, p1, p2],
            (t) => 0.0042 * (1 - t * 0.78),
            7,
            6,
            0,
            0,
            0
          );
          const rayMesh = new THREE.Mesh(rayGeo, finSkinMat);
          rayMesh.castShadow = true;
          earPivot.add(rayMesh);
        }

        // Build scalloped translucent curved membrane spanning between adjacent fin rays
        const webPositions: number[] = [];
        const webColors: number[] = [];
        const webIndices: number[] = [];
        const [sr, sg, sb] = parseHexColorRgb(config.body.skinColor);
        const [pr, pg, pb] = parseHexColorRgb(c.skinPatternColor);
        const rootC = new THREE.Color(sr / 255, sg / 255, sb / 255);
        const tipC = new THREE.Color(pr / 255, pg / 255, pb / 255).lerp(new THREE.Color('#80F4FF'), c.morphology === 'mermaid' ? 0.35 : 0.12);
        const tmpC = new THREE.Color();

        const lenSegs = 6;
        const subSegs = 3;
        for (let r = 0; r < rayCount - 1; r++) {
          const cA = new THREE.CatmullRomCurve3(rayCurves[r]);
          const cB = new THREE.CatmullRomCurve3(rayCurves[r + 1]);
          const baseV = webPositions.length / 3;
          for (let iv = 0; iv <= lenSegs; iv++) {
            const v = iv / lenSegs;
            const ptA = cA.getPoint(v);
            const ptB = cB.getPoint(v);
            for (let iu = 0; iu <= subSegs; iu++) {
              const u = iu / subSegs;
              // Concave scalloped web edge between ray tips
              const scallop = Math.sin(u * Math.PI) * 0.16 * v * v;
              const vEff = clamp(v - scallop, 0, 1);
              const sA = cA.getPoint(vEff);
              const sB = cB.getPoint(vEff);
              const px = sA.x * (1 - u) + sB.x * u + side * Math.sin(u * Math.PI) * 0.003 * v;
              const py = sA.y * (1 - u) + sB.y * u;
              const pz = sA.z * (1 - u) + sB.z * u;
              webPositions.push(px, py, pz);
              tmpC.copy(rootC).lerp(tipC, Math.pow(v, 0.72));
              webColors.push(tmpC.r, tmpC.g, tmpC.b);
            }
          }
          const stride = subSegs + 1;
          for (let iv = 0; iv < lenSegs; iv++) {
            for (let iu = 0; iu < subSegs; iu++) {
              const a = baseV + iv * stride + iu;
              const b = a + 1;
              const cIdx = baseV + (iv + 1) * stride + iu;
              const d = cIdx + 1;
              webIndices.push(a, cIdx, b, b, cIdx, d);
            }
          }
        }

        const webGeo = new THREE.BufferGeometry();
        webGeo.setAttribute('position', new THREE.Float32BufferAttribute(webPositions, 3));
        webGeo.setAttribute('color', new THREE.Float32BufferAttribute(webColors, 3));
        webGeo.setIndex(webIndices);
        webGeo.computeVertexNormals();
        const webMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.24,
          metalness: c.morphology === 'mermaid' ? 0.14 : 0.06,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.84,
          wireframe,
        });
        const webMesh = new THREE.Mesh(webGeo, webMat);
        webMesh.userData.noOutline = true;
        earPivot.add(webMesh);
      }

      earGroup.add(earPivot);
    }

    group.add(earGroup);
  }

  // --- 2b. Sculpted 3D Anatomical Beast Muzzle / Snout (Minotaur & Full Werewolf) ---
  const sculptedSnout = buildSculptedBeastSnout(config, lm, headRx * 2);
  if (sculptedSnout) {
    group.add(sculptedSnout);
  }

  // --- 3. Fangs & Tusks Seated Directly Inside Post-Sculpt Gumline (for Naga / Orc / non-3D-muzzle beasts) ---
  if (c.fangSize > 0.05 && !hasSculptedBeastSnout(c)) {
    const fScale = THREE.MathUtils.clamp(c.fangSize, 0.1, 1.5);
    const tuskMat = ctx.makeMat(
      { color: '#F0E8D4', roughness: 0.24, metalness: 0.04 },
      config,
      wireframe
    );
    const fangGroup = new THREE.Group();
    fangGroup.name = 'CreatureFangs';
    const isUpwardTusk = c.morphology === 'minotaur' || c.morphology === 'werewolf';
    const mc = lm.mouthCenter.position;

    for (const side of [-1, 1] as const) {
      const corner = side > 0 ? lm.leftMouthCorner.position : lm.rightMouthCorner.position;
      const lipX = corner.x * 0.72 + mc.x * 0.28;
      const lipY = corner.y * 0.65 + mc.y * 0.35;
      const lipZ = corner.z * 0.68 + mc.z * 0.32;

      if (isUpwardTusk) {
        const isBull = c.morphology === 'minotaur';
        const tuskX = isBull ? corner.x * 0.78 + mc.x * 0.22 : lipX;
        const root = new THREE.Vector3(tuskX, lipY - 0.004, lipZ - (isBull ? 0.0018 : 0.0048));
        const len = (isBull ? 0.036 : 0.032) * fScale;
        const geo = buildSweptHornGeometry(
          [
            root,
            root.clone().add(new THREE.Vector3(side * len * 0.14, len * 0.18, len * 0.50)),
            root.clone().add(new THREE.Vector3(side * len * 0.20, len * 0.66, len * 0.62)),
            root.clone().add(new THREE.Vector3(side * len * 0.16, len * 1.12, len * 0.46)),
          ],
          (t) => (isBull ? 0.0072 : 0.0064) * fScale * Math.pow(1 - t * 0.88, 0.78),
          10,
          8,
          0.02,
          0,
          0.16
        );
        const tusk = new THREE.Mesh(geo, tuskMat);
        tusk.userData.noOutline = true;
        fangGroup.add(tusk);
      } else {
        const fangX = corner.x * 0.50 + mc.x * 0.50;
        const fangY = corner.y * 0.45 + mc.y * 0.55;
        const fangZ = corner.z * 0.48 + mc.z * 0.52;
        const root = new THREE.Vector3(fangX, fangY + 0.006, fangZ - 0.010);
        const len = 0.022 * fScale;
        const geo = buildSweptHornGeometry(
          [
            root,
            root.clone().add(new THREE.Vector3(0, -len * 0.18, len * 0.42)),
            root.clone().add(new THREE.Vector3(0, -len * 0.64, len * 0.48)),
            root.clone().add(new THREE.Vector3(-side * len * 0.05, -len * 1.05, len * 0.30)),
          ],
          (t) => 0.0038 * fScale * Math.pow(1 - t * 0.9, 0.78),
          9,
          7,
          0,
          0,
          0.14
        );
        const fang = new THREE.Mesh(geo, tuskMat);
        fang.userData.noOutline = true;
        fangGroup.add(fang);
      }
    }

    group.add(fangGroup);
  }

  // --- 4. Anisotropic Swept-Back Mane / Neck Ruff Cards (only when not wearing conflicting mhpacks hair!) ---
  const hasMhHair = Boolean(config.mhpacks.enabled && config.mhpacks.hairId && config.mhpacks.hairId !== 'none');
  if (!wireframe && !hasMhHair && (c.morphology === 'minotaur' || (c.morphology === 'werewolf' && c.snoutLength >= 0.55))) {
    const maneBase = shiftHex(c.skinPatternColor, c.morphology === 'werewolf' ? -0.02 : -0.01);
    const maneTip = shiftHex(config.body.skinColor, c.morphology === 'werewolf' ? -0.02 : 0.01);
    const maneGroup = buildBeastManeAndRuffGroup(c, lm, { center: cranCenter, radii: cranRadii }, maneBase, maneTip);
    if (maneGroup) {
      group.add(maneGroup);
    }
  }
}
