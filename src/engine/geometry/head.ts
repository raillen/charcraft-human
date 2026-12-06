import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId, GenderPresentation, HeadParams } from '../../types/character';
import { HeadSurfaceParams, deformHeadPoint } from '../anatomy/faceSurface';
import { LoftRing, createLoftGeometry, reconcileSeamNormals } from './loft';


/**
 * Builds an appealing stylized cartoon head with sculpted cranium, cheekbones,
 * orbital recesses, brow arch, integrated nasal bridge & lip cushion, refined chin/jawline,
 * and seam-safe front-centered UVs (seam cleanly hidden at -Z back of head).
 */
export function createSculptedHeadGeometry(params: {
  style: ArtStyleId;
  polyDensity: number;
  radius: number;
  head: HeadParams;
  gender: GenderPresentation;
  eyes?: HeadSurfaceParams['eyes'];
}): THREE.BufferGeometry {
  const { style, polyDensity, radius, head, gender, eyes } = params;

  if (getStyleRules(style).blocky) {
    const w = radius * 2.02 * head.faceWidth;
    const h = radius * 2.04 * head.chinLength;
    const d = radius * 1.98;
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(0, h * 0.48, 0);
    return geo;
  }

  const widthSegs = Math.max(44, Math.round(54 * polyDensity));
  const heightSegs = Math.max(32, Math.round(43 * polyDensity));

  // phiStart = -PI/2 puts u=0.5 squarely on +Z (front face) and the UV seam at -Z (back of head)
  // so ZERO triangles wrap across u=0 <-> u=1!
  const geo = new THREE.SphereGeometry(radius, widthSegs, heightSegs, -Math.PI / 2, Math.PI * 2);
  const pos = geo.attributes.position;
  const out = new THREE.Vector3();
  const surfaceParams: HeadSurfaceParams = { style, radius, head, gender, eyes };

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i) / radius;
    const ny = pos.getY(i) / radius;
    const nz = pos.getZ(i) / radius;
    deformHeadPoint(nx, ny, nz, surfaceParams, out);
    pos.setXYZ(i, out.x, out.y, out.z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  reconcileSeamNormals(geo, heightSegs + 1, widthSegs);
  return geo;
}


/**
 * Builds an integrated stylized cartoon nose loft with flared nasal root that embeds
 * cleanly into the sculpted nasal bridge & philtrum (zero floating ball or sharp seam).
 * Local space: centered at mid-nose, +Z outward normal, +Y toward bridge, -Y toward philtrum.
 */
export function createSculptedNoseGeometry(
  noseStyle: string,
  noseSize: number,
  headRadius: number,
  style: ArtStyleId
): THREE.BufferGeometry {
  const s = noseSize * headRadius;
  if (getStyleRules(style).blocky || noseStyle === 'flat') {
    return new THREE.BoxGeometry(s * 0.16, s * 0.21, s * 0.13);
  }

  const width =
    noseStyle === 'wide'
      ? s * 0.148
      : noseStyle === 'pointed'
      ? s * 0.088
      : noseStyle === 'straight'
      ? s * 0.098
      : s * 0.106;
  const proj =
    noseStyle === 'pointed'
      ? s * 0.22
      : noseStyle === 'straight'
      ? s * 0.185
      : noseStyle === 'wide'
      ? s * 0.155
      : s * 0.145;
  const h = noseStyle === 'button' ? s * 0.22 : s * 0.31;
  const tipLift = noseStyle === 'button' ? h * 0.04 : noseStyle === 'pointed' ? -h * 0.02 : 0;

  // Embedded flared root on -Z smoothly merges with face surface; sculpted ridge & soft alae on +Z
  const rings: LoftRing[] = [
    { y: -h * 0.54, rx: width * 0.62, rz: proj * 0.24, zOffset: -proj * 0.42, squareness: 0.1 },
    { y: -h * 0.24, rx: width * 1.06, rz: proj * 0.66, zOffset: proj * 0.08, squareness: 0.16 },
    { y: -h * 0.04 + tipLift, rx: width * 0.82, rz: proj * 0.78, zOffset: proj * 0.2, squareness: 0.1 },
    { y: h * 0.26, rx: width * 0.52, rz: proj * 0.52, zOffset: -proj * 0.08, squareness: 0.14 },
    { y: h * 0.58, rx: width * 0.38, rz: proj * 0.24, zOffset: -proj * 0.44, squareness: 0.08 },
  ];

  return createLoftGeometry(rings, 12, true, true, {
    axialSubdivisions: 1,
    smoothProfile: true,
    smoothUvSeam: true,
  });
}



/**
 * Builds a contoured curved outer-helix cartoon ear (extruded organic C-ear silhouette
 * with smooth bevels, not a flat rectangle!).
 */
export function createSculptedEarGeometry(
  earStyle: string,
  earSize: number,
  headRadius: number,
  side: -1 | 1,
  style: ArtStyleId
): THREE.BufferGeometry {
  const s = earSize * headRadius;
  if (getStyleRules(style).blocky) {
    return new THREE.BoxGeometry(s * 0.16, s * 0.32, s * 0.2);
  }

  const pointed = earStyle === 'pointed';
  const short = earStyle === 'minimal';
  const round = earStyle === 'round';
  const large = earStyle === 'large';
  const height = s * (large ? 0.46 : short ? 0.24 : round ? 0.30 : 0.36);
  const width = s * (pointed ? 0.31 : large ? 0.28 : round ? 0.24 : 0.21);
  const geo = new THREE.SphereGeometry(1, 22, 18);
  const positions = geo.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const nx = positions.getX(i);
    const ny = positions.getY(i);
    const nz = positions.getZ(i);
    const coordinate = nx * side;
    const lower = THREE.MathUtils.smoothstep(-ny, 0.3, 0.97);
    const top = pointed ? THREE.MathUtils.smoothstep(ny, 0.18, 0.97) : 0;
    const x = width * (nx * (0.53 - lower * 0.095) + side * (ny * 0.10 + top * 0.47));
    const y = height * (ny * 0.5 + top * 0.19);
    let z = s * nz * (0.067 + lower * 0.012);
    if (nz > 0) {
      const radial = Math.hypot(coordinate * 0.94, ny);
      const helix = Math.exp(-(((radial - 0.71) / 0.17) ** 2)) * (1 - lower * 0.65);
      const concha = Math.exp(-(((coordinate + 0.23) / 0.37) ** 2) - (((ny + 0.19) / 0.40) ** 2));
      const innerRidge = Math.exp(-(((coordinate - 0.19 + ny * 0.23) / 0.15) ** 2) - (((ny - 0.18) / 0.49) ** 2));
      z += s * THREE.MathUtils.smoothstep(nz, 0, 0.49) * (0.027 * helix - 0.047 * concha + 0.019 * innerRidge);
    }
    positions.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  reconcileSeamNormals(geo, 19, 22);
  return geo;
}
