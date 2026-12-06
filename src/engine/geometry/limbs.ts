import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId } from '../../types/character';
import { LoftRing, createLoftGeometry } from './loft';
import { getRadialSegments } from './primitives';


/**
 * Builds a single continuous anatomical limb segment with integrated hemispherical
 * joint caps at both ends and sculpted muscle tapering along the shaft — zero detached
 * glued spheres or sharp flat cuts at shoulders, elbows, hips, or knees!
 */
export function createLimbSegmentGeometry(params: {
  style: ArtStyleId;
  polyDensity: number;
  length: number;
  topRadius: number;
  midRadius: number;
  bottomRadius: number;
  squareness?: number;
  capTopHemisphere?: boolean;
  capBottomHemisphere?: boolean;
  muscleProfile?: 'upperArm' | 'forearm' | 'thigh' | 'shin' | 'sleeve';
}): THREE.BufferGeometry {
  const {
    style,
    polyDensity,
    length,
    topRadius,
    midRadius,
    bottomRadius,
    squareness = 0.1,
    capTopHemisphere = true,
    capBottomHemisphere = true,
    muscleProfile = 'upperArm',
  } = params;

  if (getStyleRules(style).blocky) {
    const w = (topRadius + bottomRadius) * 0.98;
    const geo = new THREE.BoxGeometry(w, length, w);
    geo.translate(0, -length * 0.5, 0);
    return geo;
  }

  const rings: LoftRing[] = [];
  const botCapR = bottomRadius * 0.86;

  // Tucked inner joint dome at bottom: stays flush with shaft wall at y=-length
  // and curves smoothly inside the mating shin/forearm so ZERO black horizontal seam band appears!
  if (capBottomHemisphere) {
    rings.push(
      { y: -length - botCapR * 0.52, rx: botCapR * 0.36, rz: botCapR * 0.36, squareness: 0 },
      { y: -length - botCapR * 0.26, rx: bottomRadius * 0.82, rz: bottomRadius * 0.82, squareness: squareness * 0.35 },
      { y: -length - 0.004, rx: bottomRadius * 0.985, rz: bottomRadius * 0.985, squareness: squareness * 0.8 },
      { y: -length + 0.012, rx: bottomRadius, rz: bottomRadius, squareness }
    );
  } else {
    rings.push({ y: -length, rx: bottomRadius, rz: bottomRadius, squareness });
  }

  // Sculpted anatomical muscle profile along shaft
  if (muscleProfile === 'shin') {
    rings.push(
      { y: -length * 0.78, rx: bottomRadius * 1.05, rz: bottomRadius * 1.08, zOffset: -bottomRadius * 0.04, squareness },
      { y: -length * 0.46, rx: midRadius * 1.02, rz: midRadius * 1.1, zOffset: -midRadius * 0.1, squareness },
      { y: -length * 0.16, rx: topRadius * 0.99, rz: topRadius * 1.02, zOffset: 0.003, squareness }
    );
  } else if (muscleProfile === 'thigh') {
    rings.push(
      { y: -length * 0.76, rx: THREE.MathUtils.lerp(bottomRadius, midRadius, 0.35), rz: THREE.MathUtils.lerp(bottomRadius, midRadius, 0.38), zOffset: 0.003, squareness },
      { y: -length * 0.42, rx: midRadius * 1.03, rz: midRadius * 1.06, zOffset: midRadius * 0.045, squareness },
      { y: -length * 0.12, rx: topRadius * 1.01, rz: topRadius * 1.04, zOffset: 0.002, squareness }
    );
  } else if (muscleProfile === 'forearm') {
    rings.push(
      { y: -length * 0.76, rx: bottomRadius * 1.08, rz: bottomRadius * 0.95, squareness },
      { y: -length * 0.38, rx: midRadius * 1.03, rz: midRadius * 1.0, zOffset: midRadius * 0.03, squareness },
      { y: -length * 0.12, rx: topRadius * 0.99, rz: topRadius * 0.99, squareness }
    );
  } else {
    // Upper arm / sleeve with organic deltoid fullness
    rings.push(
      { y: -length * 0.74, rx: THREE.MathUtils.lerp(bottomRadius, midRadius, 0.38), rz: THREE.MathUtils.lerp(bottomRadius, midRadius, 0.42), squareness },
      { y: -length * 0.38, rx: midRadius * 1.02, rz: midRadius * 1.04, zOffset: midRadius * 0.03, squareness },
      { y: -length * 0.1, rx: topRadius * 1.01, rz: topRadius * 1.03, squareness }
    );
  }

  // Smooth flush top joint cap: matches mating joint wall cleanly at y=0 and tucks inside parent bone!
  if (capTopHemisphere) {
    const isKneeOrElbowChild = muscleProfile === 'shin' || muscleProfile === 'forearm';
    const topCapR = topRadius * (isKneeOrElbowChild ? 0.84 : 0.82);
    rings.push(
      { y: -0.008, rx: topRadius, rz: topRadius, squareness: squareness * 0.7 },
      { y: 0.006, rx: topRadius * 0.98, rz: topRadius * 0.98, squareness: squareness * 0.5 },
      { y: topCapR * 0.28, rx: topCapR * 0.84, rz: topCapR * 0.84, squareness: squareness * 0.25 },
      { y: topCapR * 0.5, rx: topCapR * 0.42, rz: topCapR * 0.42, squareness: 0 }
    );
  } else {
    rings.push({ y: 0, rx: topRadius, rz: topRadius, squareness });
  }

  const segs = getRadialSegments(style, polyDensity, 12);
  return createLoftGeometry(rings, segs, true, true);
}
