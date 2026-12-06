import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId } from '../../types/character';


/**
 * Returns radial segment count adapted to art style and polyDensity slider.
 */
export function getRadialSegments(style: ArtStyleId, polyDensity: number, base = 14): number {
  if (getStyleRules(style).blocky) return 4;
  return Math.max(12, Math.round(base * 1.45 * polyDensity));
}


/**
 * Creates a crisp beveled / chamfered box for stylized hard-surface & craft accessories.
 * In Voxel mode, produces a sharp cubic block.
 */
export function createBeveledBox(
  w: number,
  h: number,
  d: number,
  bevel: number,
  style: ArtStyleId
): THREE.BufferGeometry {
  if (getStyleRules(style).blocky || bevel <= 0.001) {
    return new THREE.BoxGeometry(w, h, d);
  }
  const b = Math.min(bevel, w * 0.28, h * 0.28, d * 0.28);
  const bw = Math.max(0.006, w - b * 2);
  const bh = Math.max(0.006, h - b * 2);
  const bd = Math.max(0.006, d - b * 2);

  const shape = new THREE.Shape();
  const hw = bw / 2;
  const hh = bh / 2;
  const r = Math.min(b * 0.85, hw * 0.45, hh * 0.45);
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: bd,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}
