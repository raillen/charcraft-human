import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { getHeadProfile, resolveHeadHeightScale } from '../../core/headProfiles';
import {
  ArtStyleId,
  EyesAndExpressionParams,
  GenderPresentation,
  HeadParams,
} from '../../types/character';

export interface HeadSurfaceParams {
  style: ArtStyleId;
  radius: number;
  head: HeadParams;
  gender: GenderPresentation;
  eyes?: Pick<
    EyesAndExpressionParams,
    'eyeSpacing' | 'eyeHeight' | 'eyeScale' | 'mouthHeight' | 'mouthScale' | 'mouthWidth' | 'lipFullness'
  >;
  /** Exact skull cranium fit (center & half-extents in rig.head local space) for MakeHuman hair. */
  craniumFit?: {
    center: [number, number, number];
    radii: [number, number, number];
  };
}

export interface SurfaceAnchor {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  uv: THREE.Vector2;
}

/**
 * Returns the spherical (yaw, pitch) angles in radians on the unit head sphere for eye centers
 * and mouth center, so orbital recesses, landmarks, and UV atlas positions share one exact contract.
 */
export function getHeadFeatureAngles(
  head: HeadParams,
  eyes?: HeadSurfaceParams['eyes']
): {
  eyeYaw: number;
  eyePitch: number;
  eyeScale: number;
  mouthPitch: number;
  mouthHalfYaw: number;
  noseBridgePitch: number;
  noseTipPitch: number;
} {
  const eyeSpacing = eyes?.eyeSpacing ?? 1.0;
  const eyeHeight = eyes?.eyeHeight ?? 0.0;
  const eyeScale = eyes?.eyeScale ?? 1.0;
  const mouthHeight = eyes?.mouthHeight ?? 0.0;
  const mouthScale = eyes?.mouthScale ?? 1.0;
  const mouthWidth = eyes?.mouthWidth ?? 1.0;

  // Keep eye & mouth angles inside anatomically appealing facial bounds across all sliders
  const eyeYaw = THREE.MathUtils.clamp(0.355 * eyeSpacing, 0.24, 0.48);
  const eyePitch = THREE.MathUtils.clamp(0.08 + eyeHeight * 0.72, -0.06, 0.24);
  const mouthPitch = THREE.MathUtils.clamp(-0.345 + mouthHeight * 0.75, -0.47, -0.2);
  const mouthHalfYaw = THREE.MathUtils.clamp(0.21 * mouthScale * mouthWidth, 0.13, 0.34);
  const noseBridgePitch = THREE.MathUtils.clamp(eyePitch + 0.04, 0.04, 0.28);
  const noseTipPitch = THREE.MathUtils.clamp(
    THREE.MathUtils.lerp(eyePitch, mouthPitch, 0.56) - (head.noseStyle === 'button' ? 0.01 : 0.02),
    -0.24,
    0.02
  );

  return {
    eyeYaw,
    eyePitch,
    eyeScale,
    mouthPitch,
    mouthHalfYaw,
    noseBridgePitch,
    noseTipPitch,
  };
}

/**
 * Converts spherical angles (yaw from +Z toward +X, pitch from equator toward +Y) to a unit vector.
 */
export function sphericalAnglesToUnitDir(
  yaw: number,
  pitch: number,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const cp = Math.cos(pitch);
  target.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
  return target.normalize();
}

/**
 * Exact UV coordinate matching Three.js SphereGeometry(..., phiStart = -Math.PI / 2, phiLength = 2*PI).
 * +Z maps to u = 0.5, -X to u = 0.25, +X to u = 0.75, seam cleanly hidden at -Z (u = 0 / 1).
 */
export function unitDirToHeadUv(
  nx: number,
  ny: number,
  nz: number,
  target = new THREE.Vector2()
): THREE.Vector2 {
  const angle = Math.atan2(nx, nz);
  const u = THREE.MathUtils.clamp(0.5 + angle / (Math.PI * 2), 0, 1);
  const v = THREE.MathUtils.clamp(0.5 + Math.asin(THREE.MathUtils.clamp(ny, -1, 1)) / Math.PI, 0, 1);
  return target.set(u, v);
}

/**
 * Evaluates the sculpted HQ head surface position in head-local space (neck base at y = 0,
 * head center around y = radius * 0.96) from a unit sphere direction (nx, ny, nz).
 * Shared by createSculptedHeadGeometry and all landmark/hair/accessory surface samplers!
 */
export function deformHeadPoint(
  nx: number,
  ny: number,
  nz: number,
  params: HeadSurfaceParams,
  target = new THREE.Vector3()
): THREE.Vector3 {
  const { radius, head, gender, eyes, craniumFit } = params;
  if (craniumFit) {
    const [cx, cy, cz] = craniumFit.center;
    const [rx, ry, rz] = craniumFit.radii;
    // Smooth nape taper at back lower occiput + gentle brow prominence in front
    const backTaper = ny < 0 && nz < 0 ? 1 - Math.abs(ny) * Math.abs(nz) * 0.06 : 1;
    const browPad = nz > 0.4 && ny > -0.15 && ny < 0.35 ? 1.015 : 1;
    target.set(
      cx + nx * rx,
      cy + ny * ry,
      cz + nz * rz * backTaper * browPad
    );
    return target;
  }
  const isFem = gender === 'feminine';
  const isMasc = gender === 'masculine';
  const profile = getHeadProfile(head.headShape);
  const smooth = THREE.MathUtils.smoothstep;
  const lerp = THREE.MathUtils.lerp;
  const cheekbone = head.cheekbone;
  const lower = -ny;
  const across = Math.abs(nx);
  const jawTransition = smooth(lower, -0.02, 0.55);
  const chinTransition = smooth(lower, 0.54, 0.91);
  const foreheadTransition = smooth(ny, 0.05, 0.61);
  const jawWidth = profile.jaw * head.jawWidth * (isFem ? 0.96 : isMasc ? 1.018 : 0.99);
  const cheekWidth = profile.cheek + (cheekbone - 0.45) * 0.105;
  const foreheadWidth = profile.forehead * head.foreheadWidth;
  const chinWidth = profile.chin * head.chinWidth;
  const width = lerp(lerp(cheekWidth, foreheadWidth, foreheadTransition), jawWidth, jawTransition);
  const jawAngle = THREE.MathUtils.clamp(profile.angularity + (head.jawAngle - 0.5) * 0.8, 0.04, 1.15);

  let x = nx * radius * head.faceWidth * (isFem ? 0.97 : 1) * lerp(width, chinWidth, chinTransition);
  const y = radius * ((ny + 1) * resolveHeadHeightScale(head) - 0.04
    - (head.chinLength - 1) * 0.65 * smooth(lower, 0.38, 0.96));
  let z = nz * radius * (nz >= 0 ? profile.front * head.faceDepth : profile.cranium);

  // The jaw turns into the chin where the lower front and side planes meet.
  const jawBand = smooth(lower, 0.18, 0.50) * (1 - smooth(lower, 0.73, 0.97));
  const faceCorner = smooth(nz, -0.52, -0.10);
  x *= 1 + (jawAngle * jawBand * faceCorner + (head.headShape === 'blocky' ? 0.23 : 0)) * nz * nz * 0.48;
  z *= 1 + jawAngle * jawBand * faceCorner * nx * nx * 0.49;
  const chinPad = Math.exp(-(((ny + 0.84) / 0.213) ** 2));
  const chinLead = profile.chinLead + (head.chinProjection - 0.5) * 0.27;
  z += radius * chinLead * chinPad * smooth(nz, 0.02, 0.49) * (1 - smooth(across, 0.29, 0.74));

  if (nz < 0) {
    const dome = 1 - Math.abs(ny - 0.16) / 1.16;
    z += radius * nz * (dome * 0.057 - smooth(lower, 0.32, 0.92) * 0.18);
  }

  // The malar ridge sits above the softer cheek and hollows toward the jaw.
  const front = smooth(nz, 0.15, 0.64);
  const malar = Math.exp(-(((ny + 0.075) / 0.21) ** 2) - (((across - 0.53) / 0.25) ** 2));
  const cheek = Math.exp(-(((ny + 0.29) / 0.26) ** 2) - (((across - 0.40) / 0.31) ** 2));
  z += radius * front * (malar * (0.021 + cheekbone * 0.068) + cheek * ((head.cheekFullness - 0.36) * 0.087));
  x *= 1 + malar * front * (0.027 + cheekbone * 0.038);

  // Front facial sculpting (orbital depressions, brow arch, integrated nose bridge, lip cushion)
  if (nz > 0.22) {
    const faceEdge = smooth(nz, 0.22, 0.64);
    const angles = getHeadFeatureAngles(head, eyes);
    const yaw = Math.atan2(nx, nz);
    const pitch = Math.asin(THREE.MathUtils.clamp(ny, -1, 1));

    // 1. Soft bilateral orbital depression so stylized 3D eyes nest cleanly into sockets
    const orbSigmaX = 0.215 * Math.pow(angles.eyeScale, 0.35);
    const orbSigmaY = 0.175 * Math.pow(angles.eyeScale, 0.35);
    const dYawL = (yaw - angles.eyeYaw) / orbSigmaX;
    const dYawR = (yaw + angles.eyeYaw) / orbSigmaX;
    const dPitchE = (pitch - angles.eyePitch) / orbSigmaY;
    const orbitL = Math.exp(-0.5 * (dYawL * dYawL + dPitchE * dPitchE));
    const orbitR = Math.exp(-0.5 * (dYawR * dYawR + dPitchE * dPitchE));
    const orbitMask = Math.min(1, orbitL + orbitR);
    z -= radius * (0.02 + head.eyeSocketDepth * 0.052) * orbitMask * faceEdge;

    // 2. Sculpted supraorbital brow arch cleanly above both eye sockets
    const browPitch = angles.eyePitch + 0.21;
    const dPitchB = (pitch - browPitch) / 0.11;
    const browSpan = Math.exp(-0.5 * Math.pow(yaw / (angles.eyeYaw + 0.24), 4));
    const browMask = Math.exp(-0.5 * dPitchB * dPitchB) * browSpan;
    z += radius * ((isMasc ? 0.018 : 0.012) + head.browProminence * 0.038) * browMask * faceEdge;

    // The bridge, tip and alae deform the same surface sampled by facial features.
    if (head.noseStyle !== 'none') {
      const size = THREE.MathUtils.clamp(head.noseSize, 0.6, 1.4);
      const flat = head.noseStyle === 'flat';
      const wide = head.noseStyle === 'wide';
      const pointed = head.noseStyle === 'pointed';
      const button = head.noseStyle === 'button';
      const gaussian = (x: number, y: number) => Math.exp(-0.5 * (x * x + y * y));
      const bridgeCenter = THREE.MathUtils.lerp(angles.noseBridgePitch, angles.noseTipPitch, 0.39);
      const tipCenter = angles.noseTipPitch + (button ? 0.033 : 0.009);
      const baseWidth = (wide ? 0.15 : pointed ? 0.097 : 0.115) * size * head.noseWidth;
      const bridge = gaussian(yaw / (baseWidth * 0.69), (pitch - bridgeCenter) / (button ? 0.105 : 0.147));
      const tip = gaussian(yaw / baseWidth, (pitch - tipCenter) / (flat ? 0.091 : 0.072));
      const wing = gaussian((Math.abs(yaw) - baseWidth * 0.86) / (baseWidth * 0.54), (pitch - tipCenter + 0.043) / 0.046);
      const nostril = gaussian((Math.abs(yaw) - baseWidth * 0.67) / (baseWidth * 0.28), (pitch - tipCenter + 0.058) / 0.028);
      const relief = head.noseBridge ?? 0.5;
      z += radius * size * faceEdge * (
        bridge * (flat ? 0.012 + relief * 0.024 : 0.035 + relief * 0.095)
        + tip * head.noseProjection * (flat ? 0.056 : pointed ? 0.192 : button ? 0.134 : 0.155)
        + wing * lerp(1, head.noseProjection, 0.6) * (flat ? 0.012 : wide ? 0.062 : 0.039)
        - nostril * (flat ? 0 : 0.026)
      );
    }

    // 4. Philtrum ridges give the upper lip a seated, sculpted transition.
    const philtrumPitch = THREE.MathUtils.lerp(angles.noseTipPitch, angles.mouthPitch, 0.48);
    const dPitchP = (pitch - philtrumPitch) / 0.052;
    const philtrumMask = Math.exp(-0.5 * (Math.pow(yaw / 0.085, 2) + dPitchP * dPitchP));
    z += radius * (0.006 + head.philtrum * 0.02) * philtrumMask * faceEdge;

    // Subtle sculpted upper-lip/mouth muzzle mound + gentle labiomental crease below mouth
    const dYawM = yaw / (angles.mouthHalfYaw * 1.18);
    const dPitchM = (pitch - angles.mouthPitch) / 0.11;
    const muzzleMask = Math.exp(-0.5 * (dYawM * dYawM + dPitchM * dPitchM));
    const lipFullness = eyes?.lipFullness ?? 0.45;
    z += radius * ((isFem ? 0.018 : 0.014) + lipFullness * 0.022) * muzzleMask * faceEdge;

    const creasePitch = angles.mouthPitch - 0.145;
    const dPitchC = (pitch - creasePitch) / 0.065;
    const creaseMask = Math.exp(-0.5 * (dYawM * dYawM * 1.1 + dPitchC * dPitchC));
    z -= radius * 0.018 * creaseMask * faceEdge;
  }

  target.set(x, y, z);
  return target;
}

/**
 * Computes an exact voxel box surface anchor (with box dimensions matching createSculptedHeadGeometry).
 */
export function sampleVoxelHeadSurface(
  unitDir: THREE.Vector3,
  params: HeadSurfaceParams
): SurfaceAnchor {
  const { radius, head } = params;
  const hw = radius * 1.01 * head.faceWidth;
  const hh = radius * 1.02 * head.chinLength;
  const hd = radius * 0.99;
  const cy = hh * 2 * 0.48; // BoxGeometry translated by h * 0.48

  const dx = unitDir.x;
  const dy = unitDir.y;
  const dz = unitDir.z;

  const tx = Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity;
  const tz = Math.abs(dz) > 1e-6 ? hd / Math.abs(dz) : Infinity;
  const t = Math.min(tx, ty, tz);

  const px = THREE.MathUtils.clamp(dx * t, -hw, hw);
  const py = THREE.MathUtils.clamp(dy * t, -hh, hh);
  const pz = THREE.MathUtils.clamp(dz * t, -hd, hd);

  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  if (tz <= tx && tz <= ty) {
    normal.set(0, 0, dz >= 0 ? 1 : -1);
    tangent.set(dz >= 0 ? 1 : -1, 0, 0);
  } else if (tx <= ty) {
    normal.set(dx >= 0 ? 1 : -1, 0, 0);
    tangent.set(0, 0, dx >= 0 ? -1 : 1);
  } else {
    normal.set(0, dy >= 0 ? 1 : -1, 0);
    tangent.set(1, 0, 0);
  }

  // Front face (+Z) UV matches BoxGeometry face 4: u in [0,1] from -hw..+hw, v in [0,1] from -hh..+hh
  const uv = new THREE.Vector2(
    THREE.MathUtils.clamp(0.5 + px / (hw * 2), 0, 1),
    THREE.MathUtils.clamp(0.5 + py / (hh * 2), 0, 1)
  );

  return {
    position: new THREE.Vector3(px, py + cy, pz),
    normal,
    tangent,
    uv,
  };
}

/**
 * Samples the exact head surface position, outward normal, horizontal tangent, and UV
 * for a given unit direction on the head sphere. Uses finite-difference tangent basis
 * with deterministic pole fallback so normals are always finite unit vectors.
 */
export function sampleHeadSurface(
  unitDir: THREE.Vector3,
  params: HeadSurfaceParams
): SurfaceAnchor {
  const dir = unitDir.clone();
  if (dir.lengthSq() < 1e-8) {
    dir.set(0, 0, 1);
  } else {
    dir.normalize();
  }

  if (getStyleRules(params.style).blocky) {
    return sampleVoxelHeadSurface(dir, params);
  }

  const pos = deformHeadPoint(dir.x, dir.y, dir.z, params);
  const uv = unitDirToHeadUv(dir.x, dir.y, dir.z);

  // Build deterministic tangent basis on the unit sphere around `dir`
  const refUp = Math.abs(dir.y) > 0.96 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const uAxis = new THREE.Vector3().crossVectors(refUp, dir).normalize();
  const vAxis = new THREE.Vector3().crossVectors(dir, uAxis).normalize();

  const eps = 0.012;
  const dirUPlus = dir.clone().addScaledVector(uAxis, eps).normalize();
  const dirUMinus = dir.clone().addScaledVector(uAxis, -eps).normalize();
  const dirVPlus = dir.clone().addScaledVector(vAxis, eps).normalize();
  const dirVMinus = dir.clone().addScaledVector(vAxis, -eps).normalize();

  const pUPlus = deformHeadPoint(dirUPlus.x, dirUPlus.y, dirUPlus.z, params);
  const pUMinus = deformHeadPoint(dirUMinus.x, dirUMinus.y, dirUMinus.z, params);
  const pVPlus = deformHeadPoint(dirVPlus.x, dirVPlus.y, dirVPlus.z, params);
  const pVMinus = deformHeadPoint(dirVMinus.x, dirVMinus.y, dirVMinus.z, params);

  const dU = pUPlus.sub(pUMinus);
  const dV = pVPlus.sub(pVMinus);

  const normal = new THREE.Vector3().crossVectors(dU, dV);
  if (normal.lengthSq() < 1e-10 || !Number.isFinite(normal.x)) {
    normal.copy(dir);
  } else {
    normal.normalize();
    // Ensure outward orientation matching radial direction
    if (normal.dot(dir) < 0) {
      normal.negate();
    }
  }

  const tangent = dU.clone();
  // Project tangent orthogonal to normal for a clean orthonormal local frame
  tangent.addScaledVector(normal, -tangent.dot(normal));
  if (tangent.lengthSq() < 1e-10 || !Number.isFinite(tangent.x)) {
    tangent.copy(uAxis);
  } else {
    tangent.normalize();
  }

  return { position: pos, normal, tangent, uv };
}

/**
 * Builds a right-handed quaternion orienting a local component (+Z = outward normal,
 * +X = horizontal surface tangent, +Y = surface bitangent/up) to match a SurfaceAnchor.
 */
export function createSurfaceFrameQuaternion(
  anchor: SurfaceAnchor,
  flipX = false
): THREE.Quaternion {
  const zAxis = anchor.normal.clone().normalize();
  const xAxis = anchor.tangent.clone();
  if (flipX) xAxis.negate();
  // Ensure +Y points generally upward in head space
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis);
  if (yAxis.y < 0) {
    xAxis.negate();
    yAxis.negate();
  }
  if (yAxis.lengthSq() < 1e-8) {
    yAxis.set(0, 1, 0);
  } else {
    yAxis.normalize();
  }
  const orthoX = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  const m = new THREE.Matrix4().makeBasis(orthoX, yAxis, zAxis);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}
