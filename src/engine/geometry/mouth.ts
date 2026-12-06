import * as THREE from 'three';
import { createHairLockGeometry } from '../hair/hairLocks';


/**
 * Builds a low-relief sculpted 3D mouth in LOCAL space around (0, 0, 0) facing +Z
 * for `face.technique === 'geometry'`, conforming smoothly to the lip mound curvature.
 */
export function createLocalMouthGeometry(params: {
  width: number;
  smileCurve: number;
  openness: number;
  fullLips: boolean;
  lipFullness?: number;
  lipMat: THREE.Material;
  cavityMat: THREE.Material;
  teethMat: THREE.Material;
}): THREE.Group {
  const { width, smileCurve, openness, fullLips, lipFullness = 0.45, lipMat, cavityMat, teethMat } = params;
  const group = new THREE.Group();
  const hw = width * 0.5;
  const cornerY = smileCurve * width * 0.14;
  const zCurve = -width * 0.14;

  // Upper lip curve
  const upperPts = [
    new THREE.Vector3(-hw, cornerY, zCurve),
    new THREE.Vector3(-hw * 0.35, width * (openness > 0.15 ? 0.09 : 0.045), width * 0.03),
    new THREE.Vector3(0, width * (openness > 0.15 ? 0.07 : 0.025), width * 0.045),
    new THREE.Vector3(hw * 0.35, width * (openness > 0.15 ? 0.09 : 0.045), width * 0.03),
    new THREE.Vector3(hw, cornerY, zCurve),
  ];
  const lipThickness = width * (0.05 + lipFullness * 0.085 + (fullLips ? 0.015 : 0));
  const upperLip = new THREE.Mesh(
    createHairLockGeometry(upperPts, lipThickness, lipThickness * 0.45, 'makehuman', 0.9, 0.55),
    lipMat
  );
  upperLip.userData.noOutline = true;
  group.add(upperLip);

  // Lower lip curve
  const lowerDrop = -width * (0.045 + openness * 0.24);
  const lowerPts = [
    new THREE.Vector3(-hw * 0.92, cornerY - width * 0.015, zCurve),
    new THREE.Vector3(-hw * 0.32, lowerDrop, width * 0.03),
    new THREE.Vector3(0, lowerDrop * 1.12, width * 0.045),
    new THREE.Vector3(hw * 0.32, lowerDrop, width * 0.03),
    new THREE.Vector3(hw * 0.92, cornerY - width * 0.015, zCurve),
  ];
  const lowerLip = new THREE.Mesh(
    createHairLockGeometry(lowerPts, lipThickness * 1.05, lipThickness * 0.45, 'makehuman', 0.9, 0.55),
    lipMat
  );
  lowerLip.userData.noOutline = true;
  group.add(lowerLip);

  if (openness > 0.22) {
    const cavityGeo = new THREE.SphereGeometry(1, 12, 8);
    cavityGeo.scale(hw * 0.72, width * (0.06 + openness * 0.14), width * 0.05);
    const cavity = new THREE.Mesh(cavityGeo, cavityMat);
    cavity.position.set(0, (cornerY + lowerDrop) * 0.42, width * 0.01);
    cavity.userData.noOutline = true;
    group.add(cavity);

    if (smileCurve >= -0.7 && openness < 0.85) {
      const teethGeo = new THREE.BoxGeometry(hw * 1.1, width * 0.075, width * 0.04);
      const teeth = new THREE.Mesh(teethGeo, teethMat);
      teeth.position.set(0, width * 0.01, width * 0.025);
      teeth.userData.noOutline = true;
      group.add(teeth);
    }
  }

  return group;
}
