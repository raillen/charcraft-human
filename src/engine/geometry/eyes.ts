import * as THREE from 'three';
import { ArtStyleId, EyeStyle, EyebrowStyle } from '../../types/character';
import { createHairLockGeometry } from '../hair/hairLocks';


/**
 * Builds a fitted stylized 3D eye + contoured iris/pupil/catchlight + curved upper & lower eyelids
 * in local space around (0, 0, 0) with +Z outward along the orbital surface normal.
 */
export function createStylizedEyeGroup(params: {
  eyeStyle: EyeStyle;
  eyeRadius: number;
  side: -1 | 1;
  feminineLashes: boolean;
  upperLidDrop: number;
  upperLidTilt: number;
  lowerLidLift: number;
  irisSize?: number;
  pupilSize?: number;
  eyeRoundness?: number;
  lashLength?: number;
  scleraMat: THREE.Material;
  irisMat: THREE.Material;
  limbalMat: THREE.Material;
  pupilMat: THREE.Material;
  highlightMat: THREE.Material;
  lashMat: THREE.Material;
  lidSkinMat: THREE.Material;
}): THREE.Group {
  const {
    eyeStyle,
    eyeRadius: er,
    side,
    feminineLashes,
    upperLidDrop,
    upperLidTilt,
    lowerLidLift,
    irisSize = 1,
    pupilSize = 1,
    eyeRoundness = 1,
    lashLength = 0.45,
    scleraMat,
    irisMat,
    limbalMat,
    pupilMat,
    highlightMat,
    lashMat,
    lidSkinMat,
  } = params;

  const group = new THREE.Group();

  // Minimal / Button stylized bead eyes (Animal Crossing / cozy stylized look)
  if (eyeStyle === 'minimal' || eyeStyle === 'button') {
    const isButton = eyeStyle === 'button';
    const rx = er * (isButton ? 0.62 : 0.46);
    const ry = er * (isButton ? 0.62 : 0.74);
    const rz = er * 0.36;

    const beadGeo = new THREE.SphereGeometry(1, 12, 10);
    beadGeo.scale(rx, ry, rz);
    const bead = new THREE.Mesh(beadGeo, pupilMat);
    bead.userData.noOutline = true;
    group.add(bead);

    const specGeo = new THREE.SphereGeometry(er * (isButton ? 0.15 : 0.13), 8, 6);
    specGeo.scale(1, 1, 0.45);
    const spec = new THREE.Mesh(specGeo, highlightMat);
    spec.position.set(-rx * 0.28, ry * 0.32, rz * 0.92);
    spec.userData.noOutline = true;
    group.add(spec);

    if (feminineLashes) {
      const lashPts = [
        new THREE.Vector3(side * rx * 0.55, ry * 0.5, rz * 0.55),
        new THREE.Vector3(side * rx * 1.15, ry * 0.72, rz * 0.45),
        new THREE.Vector3(side * rx * 1.55, ry * 1.05, rz * 0.2),
      ];
      const lash = new THREE.Mesh(
        createHairLockGeometry(lashPts, er * 0.13, er * 0.03, 'makehuman', 0.85, 0.55),
        lashMat
      );
      lash.userData.noOutline = true;
      group.add(lash);
    }

    return group;
  }

  // Expressive / Anime / Large Cartoon / Half Closed / Determined almond eye
  const rx = er * (eyeStyle === 'large_cartoon' ? 1.06 : eyeStyle === 'anime' ? 1.02 : 0.96);
  const ry =
    er *
    (eyeStyle === 'large_cartoon'
      ? 1.12
      : eyeStyle === 'anime'
      ? 1.1
      : eyeStyle === 'half_closed'
      ? 0.84
      : eyeStyle === 'determined'
      ? 0.88
      : 0.94) * eyeRoundness;
  const rz = er * 0.38;

  // 1. Curved almond sclera dome nestled cleanly inside the orbital socket
  const scleraGeo = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
  scleraGeo.rotateX(Math.PI / 2);
  scleraGeo.scale(rx, ry, rz);
  const sclera = new THREE.Mesh(scleraGeo, scleraMat);
  sclera.userData.noOutline = true;
  group.add(sclera);

  // 2. Appealing stylized iris & limbal ring (upper lid kisses top of iris — never startled bug-eyes!)
  const irisFrac =
    (eyeStyle === 'anime'
      ? 0.8
      : eyeStyle === 'large_cartoon'
      ? 0.78
      : eyeStyle === 'determined'
      ? 0.72
      : 0.74) * irisSize;
  const limbalGeo = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.38);
  limbalGeo.rotateX(Math.PI / 2);
  limbalGeo.scale(rx * irisFrac * 1.04, ry * irisFrac * 1.08, rz * 1.03);
  const limbal = new THREE.Mesh(limbalGeo, limbalMat);
  limbal.position.set(0, ry * 0.01, rz * 0.018);
  limbal.userData.noOutline = true;
  group.add(limbal);

  const irisGeo = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.35);
  irisGeo.rotateX(Math.PI / 2);
  irisGeo.scale(rx * irisFrac * 0.92, ry * irisFrac * 0.96, rz * 1.055);
  const iris = new THREE.Mesh(irisGeo, irisMat);
  iris.position.set(0, ry * 0.01, rz * 0.028);
  iris.userData.noOutline = true;
  group.add(iris);

  // 3. Deep pupil cap
  const pupilGeo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.21);
  pupilGeo.rotateX(Math.PI / 2);
  pupilGeo.scale(rx * irisFrac * 0.56 * pupilSize, ry * irisFrac * 0.6 * pupilSize, rz * 1.085);
  const pupil = new THREE.Mesh(pupilGeo, pupilMat);
  pupil.position.set(0, ry * 0.01, rz * 0.036);
  pupil.userData.noOutline = true;
  group.add(pupil);

  // 4. Crisp dual catchlights sitting subtly proud of the cornea
  const spec1 = new THREE.Mesh(new THREE.SphereGeometry(er * 0.145, 7, 5), highlightMat);
  spec1.scale.set(1.08, 0.92, 0.28);
  spec1.position.set(-rx * 0.22, ry * 0.22, rz * 1.05);
  spec1.userData.noOutline = true;
  group.add(spec1);

  if (eyeStyle === 'anime' || eyeStyle === 'large_cartoon' || eyeStyle === 'expressive') {
    const spec2 = new THREE.Mesh(new THREE.SphereGeometry(er * 0.072, 6, 5), highlightMat);
    spec2.scale.set(1, 1, 0.28);
    spec2.position.set(rx * 0.19, -ry * 0.16, rz * 1.03);
    spec2.userData.noOutline = true;
    group.add(spec2);
  }

  // 5. Curved UPPER eyelid hood + tapered lash arch (rotates around local eye pivot!)
  // NOTE: After rotateX(+PI/2), y_new = -sin(phi)*sin(theta), so phi in [PI, 2*PI] maps cleanly to +Y (TOP)!
  const upperPivot = new THREE.Group();
  upperPivot.rotation.z = upperLidTilt;
  const clampedDrop = THREE.MathUtils.clamp(upperLidDrop, -0.22, 0.5);

  const lidStartAngle = THREE.MathUtils.clamp(0.46 - clampedDrop * 0.34, 0.18, 0.54);
  const lidSpanAngle = Math.max(0.12, 0.56 - lidStartAngle);
  const lidGeo = new THREE.SphereGeometry(
    1,
    12,
    6,
    Math.PI,
    Math.PI,
    Math.PI * lidStartAngle,
    Math.PI * lidSpanAngle
  );
  lidGeo.rotateX(Math.PI / 2);
  lidGeo.scale(rx * 1.07, ry * 1.08, rz * 1.16);
  const upperLid = new THREE.Mesh(lidGeo, lidSkinMat);
  upperLid.position.set(0, ry * (0.06 - clampedDrop * 0.28), rz * 0.02);
  upperLid.userData.noOutline = true;
  upperPivot.add(upperLid);

  // Sculpted upper lash rim hugging the upper eyelid margin
  const lashArchY = ry * (0.84 - clampedDrop * 0.68);
  const lashArchPts = [
    new THREE.Vector3(-side * rx * 0.94, ry * (0.14 - clampedDrop * 0.2), rz * 0.36),
    new THREE.Vector3(-side * rx * 0.42, lashArchY * 0.92, rz * 0.96),
    new THREE.Vector3(0, lashArchY * 1.04, rz * 1.12),
    new THREE.Vector3(side * rx * 0.54, lashArchY * 0.88, rz * 0.92),
    new THREE.Vector3(
      side * rx * (feminineLashes ? 1.18 : 1.0),
      ry * (feminineLashes ? 0.34 - clampedDrop * 0.18 : 0.1 - clampedDrop * 0.2),
      rz * (feminineLashes ? 0.48 : 0.38)
    ),
  ];
  const lashThick = er * (feminineLashes || eyeStyle === 'anime' ? 0.165 : 0.13) *
    (0.45 + lashLength * 0.9);
  const upperLash = new THREE.Mesh(
    createHairLockGeometry(lashArchPts, lashThick, lashThick * 0.35, 'makehuman', 0.72, 0.5),
    lashMat
  );
  upperLash.userData.noOutline = true;
  upperPivot.add(upperLash);

  // Optional delicate outer lash flick for feminine/eyeliner presentation
  if (feminineLashes) {
    const wingPts = [
      new THREE.Vector3(side * rx * 0.84, ry * (0.18 - clampedDrop * 0.15), rz * 0.54),
      new THREE.Vector3(side * rx * 1.14, ry * (0.36 - clampedDrop * 0.12), rz * 0.42),
      new THREE.Vector3(side * rx * 1.32, ry * (0.56 - clampedDrop * 0.1), rz * 0.24),
    ];
    const wing = new THREE.Mesh(
      createHairLockGeometry(wingPts, er * 0.115, er * 0.025, 'makehuman', 0.65, 0.45),
      lashMat
    );
    wing.userData.noOutline = true;
    upperPivot.add(wing);
  }
  group.add(upperPivot);

  // 6. Subtle happy/playful cheek-squint lower-lid veil ONLY when smiling/playful (zero default eyebags!)
  if (lowerLidLift > 0.15) {
    const lowerSquintGeo = new THREE.SphereGeometry(
      1,
      10,
      5,
      0,
      Math.PI,
      Math.PI * (0.44 - lowerLidLift * 0.14),
      Math.PI * (0.14 + lowerLidLift * 0.14)
    );
    lowerSquintGeo.rotateX(Math.PI / 2);
    lowerSquintGeo.scale(rx * 1.04, ry * 1.04, rz * 1.1);
    const lowerSquint = new THREE.Mesh(lowerSquintGeo, lidSkinMat);
    lowerSquint.position.set(0, -ry * (0.1 - lowerLidLift * 0.12), rz * 0.01);
    lowerSquint.userData.noOutline = true;
    group.add(lowerSquint);
  }

  return group;
}


/**
 * Builds a sculpted stylized eyebrow in LOCAL space centered at (0, 0, 0), facing +Z,
 * curving cleanly backward along -Z at its tips to hug the brow arch.
 * Rotating the parent mesh/group around Z pivots around the eyebrow's own center!
 */
export function createLocalEyebrowGeometry(params: {
  eyebrowStyle: EyebrowStyle;
  width: number;
  thickness: number;
  archAmount?: number;
  lengthScale?: number;
  side: -1 | 1;
  style: ArtStyleId;
  polyDensity: number;
}): THREE.BufferGeometry {
  const { eyebrowStyle, width, thickness, archAmount = 0.45, lengthScale = 1, side, style, polyDensity } = params;
  const hw = width * 0.52 * lengthScale;
  const styleArch =
    eyebrowStyle === 'arched'
      ? 1.0
      : eyebrowStyle === 'angry'
      ? 0.25
      : eyebrowStyle === 'worried'
      ? 0.35
      : 0.55;
  const arch = width * (0.04 + archAmount * 0.2) * styleArch;
  const thickMul =
    eyebrowStyle === 'thick' ? 1.38 : eyebrowStyle === 'thin' ? 0.62 : 1.0;

  // Inner point is toward -side, outer tail tapers gently toward +side
  const pts = [
    new THREE.Vector3(-side * hw * 0.92, -arch * 0.18, -width * 0.08),
    new THREE.Vector3(-side * hw * 0.28, arch * 0.68, width * 0.06),
    new THREE.Vector3(side * hw * 0.36, arch * 0.52, width * 0.04),
    new THREE.Vector3(side * hw * 1.02, -arch * 0.22, -width * 0.14),
  ];

  const baseW = width * 0.135 * thickness * thickMul;
  const tipW = baseW * 0.34;
  return createHairLockGeometry(pts, baseW, tipW, style, polyDensity, 0.52);
}
