import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId } from '../../types/character';
import { createLimbSegmentGeometry } from './limbs';
import { LoftRing, createLoftGeometry } from './loft';


/**
 * Builds a genuinely sculpted stylized cartoon hand that transitions cleanly from the wrist
 * into a contoured palm, 2-segment opposable thumb, and 4 softly curled tapered fingers!
 */
export function createHandGroup(
  size: number,
  wristRadius: number,
  side: -1 | 1,
  style: ArtStyleId,
  material: THREE.Material
): THREE.Group {
  const group = new THREE.Group();

  if (getStyleRules(style).blocky) {
    const palm = new THREE.Mesh(
      new THREE.BoxGeometry(size * 0.78, size * 0.92, size * 0.56),
      material
    );
    palm.position.set(0, -size * 0.44, 0.005);
    palm.castShadow = true;
    palm.receiveShadow = true;
    group.add(palm);

    const thumb = new THREE.Mesh(
      new THREE.BoxGeometry(size * 0.28, size * 0.42, size * 0.28),
      material
    );
    thumb.position.set(-side * size * 0.44, -size * 0.42, size * 0.14);
    thumb.castShadow = true;
    group.add(thumb);
    return group;
  }

  // Sculpted wrist-to-knuckles palm loft (seamlessly matches forearm wristRadius!)
  const palmLen = size * 0.88;
  const palmRings: LoftRing[] = [
    { y: -palmLen, rx: size * 0.42, rz: size * 0.17, zOffset: size * 0.02, squareness: 0.35 },
    { y: -palmLen * 0.55, rx: size * 0.44, rz: size * 0.21, zOffset: size * 0.015, squareness: 0.28 },
    { y: -palmLen * 0.14, rx: Math.max(wristRadius * 0.96, size * 0.31), rz: Math.max(wristRadius * 0.84, size * 0.21), squareness: 0.14 },
    { y: wristRadius * 0.42, rx: wristRadius * 0.88, rz: wristRadius * 0.84, squareness: 0.05 },
  ];
  const palm = new THREE.Mesh(createLoftGeometry(palmRings, 12, true, true), material);
  palm.castShadow = true;
  palm.receiveShadow = true;
  group.add(palm);

  // 4 individually sculpted tapered fingers (index, middle, ring, pinky) in a graceful relaxed curl
  const fingerSpecs = [
    { xFrac: -0.66, len: size * 0.56, rad: size * 0.102, curl: 0.24, splay: -0.05 },
    { xFrac: -0.22, len: size * 0.62, rad: size * 0.105, curl: 0.3, splay: -0.01 },
    { xFrac: 0.22, len: size * 0.57, rad: size * 0.1, curl: 0.36, splay: 0.03 },
    { xFrac: 0.64, len: size * 0.45, rad: size * 0.088, curl: 0.42, splay: 0.07 },
  ];

  for (const f of fingerSpecs) {
    const fx = side * f.xFrac * size * 0.48;
    const fBase = new THREE.Group();
    fBase.position.set(fx, -palmLen * 0.92, size * 0.02);
    fBase.rotation.x = f.curl;
    fBase.rotation.z = side * f.splay;

    const fGeo = createLimbSegmentGeometry({
      style,
      polyDensity: 0.75,
      length: f.len,
      topRadius: f.rad,
      midRadius: f.rad * 0.92,
      bottomRadius: f.rad * 0.72,
      squareness: 0.08,
      capTopHemisphere: true,
      capBottomHemisphere: true,
    });
    const fMesh = new THREE.Mesh(fGeo, material);
    fMesh.castShadow = true;
    // No per-segment outline: the black bands made fingers read as robotic boxes.
    fMesh.userData.noOutline = true;
    fBase.add(fMesh);
    group.add(fBase);
  }

  // Opposable sculpted thumb emerging smoothly from the thumb pad (thenar eminence)
  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-side * size * 0.34, -palmLen * 0.42, size * 0.1);
  thumbGroup.rotation.z = -side * 0.62;
  thumbGroup.rotation.x = 0.42;
  thumbGroup.rotation.y = side * 0.35;

  const thumbGeo = createLimbSegmentGeometry({
    style,
    polyDensity: 0.75,
    length: size * 0.52,
    topRadius: size * 0.125,
    midRadius: size * 0.112,
    bottomRadius: size * 0.088,
    squareness: 0.08,
    capTopHemisphere: true,
    capBottomHemisphere: true,
  });
  const thumbMesh = new THREE.Mesh(thumbGeo, material);
  thumbMesh.castShadow = true;
  thumbMesh.userData.noOutline = true;
  thumbGroup.add(thumbMesh);
  group.add(thumbGroup);

  // Rotate hand into natural anatomical rest orientation (palms facing medially toward thighs, thumbs forward!)
  group.rotation.y = side * Math.PI * 0.42;

  return group;
}
