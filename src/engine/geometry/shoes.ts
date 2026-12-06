import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ArtStyleId } from '../../types/character';
import { LoftRing, createLoftGeometry } from './loft';
import { createBeveledBox } from './primitives';


/**
 * Helper to create an anatomical contoured shoe footprint shape (narrower heel, curved midfoot, rounded toe).
 */
function createFootprintShape(width: number, length: number): THREE.Shape {
  const hw = width * 0.5;
  const heelW = hw * 0.78;
  const toeW = hw * 1.04;
  const zBack = -length * 0.3;
  const zMid = length * 0.14;
  const zFront = length * 0.7;

  const s = new THREE.Shape();
  s.moveTo(0, zBack);
  s.bezierCurveTo(heelW, zBack, heelW * 1.06, zBack + length * 0.2, hw * 0.92, zMid);
  s.bezierCurveTo(toeW * 1.05, zMid + length * 0.25, toeW * 0.98, zFront - length * 0.04, 0, zFront);
  s.bezierCurveTo(-toeW * 0.98, zFront - length * 0.04, -toeW * 1.05, zMid + length * 0.25, -hw * 0.92, zMid);
  s.bezierCurveTo(-heelW * 1.06, zBack + length * 0.2, -heelW, zBack, 0, zBack);
  return s;
}


/**
 * Builds a high-craft sculpted shoe, boot, sandal, or anatomical barefoot mesh whose
 * bottom rests cleanly at `y = -totalHeight` relative to the ankle bone pivot.
 */
export function createShoeSilhouette(params: {
  style: ArtStyleId;
  shoeType: string;
  footSize: number;
  soleHeight: number;
  ankleRadius: number;
  laces: boolean;
  primaryMat: THREE.Material;
  secondaryMat: THREE.Material;
  soleMat: THREE.Material;
  skinMat?: THREE.Material;
}): { group: THREE.Group; totalHeight: number } {
  const {
    style,
    shoeType,
    footSize,
    soleHeight,
    ankleRadius,
    laces,
    primaryMat,
    secondaryMat,
    soleMat,
    skinMat,
  } = params;
  const group = new THREE.Group();
  const s = footSize;

  // Barefoot sculpted anatomical foot
  if (shoeType === 'barefoot') {
    const footH = 0.056 * s;
    const mat = skinMat ?? primaryMat;
    if (getStyleRules(style).blocky) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.1 * s, footH, 0.21 * s), mat);
      f.position.set(0, -footH * 0.5, 0.045 * s);
      f.castShadow = true;
      group.add(f);
      return { group, totalHeight: footH };
    }
    const shape = createFootprintShape(0.1 * s, 0.22 * s);
    const footGeo = new THREE.ExtrudeGeometry(shape, {
      depth: footH * 0.52,
      bevelEnabled: true,
      bevelThickness: footH * 0.24,
      bevelSize: 0.012 * s,
      bevelSegments: 3,
      curveSegments: 10,
    });
    footGeo.rotateX(Math.PI / 2);
    footGeo.translate(0, -footH * 0.24, 0);
    footGeo.computeVertexNormals();
    const footMesh = new THREE.Mesh(footGeo, mat);
    footMesh.castShadow = true;
    footMesh.receiveShadow = true;
    group.add(footMesh);

    const ankleCap = new THREE.Mesh(
      createLoftGeometry(
        [
          { y: -footH * 0.55, rx: ankleRadius * 1.15, rz: ankleRadius * 1.25 },
          { y: 0.015, rx: ankleRadius * 0.98, rz: ankleRadius * 0.98 },
        ],
        10,
        true,
        true
      ),
      mat
    );
    group.add(ankleCap);
    return { group, totalHeight: footH };
  }

  const soleH = 0.036 * soleHeight;
  const collarTopY =
    shoeType === 'boots' || shoeType === 'combat_boots'
      ? 0.145
      : shoeType === 'high_tops'
      ? 0.085
      : shoeType === 'sandals'
      ? -0.008
      : 0.025;
  const upperDrop = 0.068 * s;
  const totalHeight = upperDrop + soleH;

  if (getStyleRules(style).blocky) {
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.122 * s, soleH, 0.25 * s), soleMat);
    sole.position.set(0, -upperDrop - soleH * 0.5, 0.05 * s);
    sole.castShadow = true;
    group.add(sole);

    if (shoeType === 'sandals') {
      const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.12 * s, 0.022, 0.055 * s), primaryMat);
      s1.position.set(0, -upperDrop + 0.018, 0.095 * s);
      group.add(s1);
      const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.12 * s, 0.024, 0.045 * s), secondaryMat);
      s2.position.set(0, -upperDrop + 0.032, 0.01 * s);
      group.add(s2);
      return { group, totalHeight };
    }

    const shaftH = Math.max(upperDrop, upperDrop + collarTopY);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.114 * s, shaftH, 0.135 * s), primaryMat);
    shaft.position.set(0, -upperDrop + shaftH * 0.5, -0.005 * s);
    shaft.castShadow = true;
    group.add(shaft);

    const toe = new THREE.Mesh(new THREE.BoxGeometry(0.112 * s, upperDrop * 0.82, 0.13 * s), primaryMat);
    toe.position.set(0, -upperDrop + upperDrop * 0.41, 0.105 * s);
    toe.castShadow = true;
    group.add(toe);
    return { group, totalHeight };
  }

  // Contoured anatomical outsole (extruded curved shoe footprint!)
  const soleShape = createFootprintShape(0.116 * s, 0.252 * s);
  const soleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: Math.max(0.01, soleH * 0.64),
    bevelEnabled: true,
    bevelThickness: soleH * 0.18,
    bevelSize: 0.006 * s,
    bevelSegments: 2,
    curveSegments: 12,
  });
  soleGeo.rotateX(Math.PI / 2);
  soleGeo.translate(0, -upperDrop - soleH * 0.18, 0);
  soleGeo.computeVertexNormals();
  const soleMesh = new THREE.Mesh(soleGeo, soleMat);
  soleMesh.castShadow = true;
  soleMesh.receiveShadow = true;
  group.add(soleMesh);

  // Subtle midsole contrast welt / foxing band for sneakers & combat boots
  if (shoeType === 'sneakers' || shoeType === 'high_tops' || shoeType === 'combat_boots') {
    const weltGeo = new THREE.ExtrudeGeometry(createFootprintShape(0.118 * s, 0.254 * s), {
      depth: 0.01,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.002,
      bevelSegments: 1,
      curveSegments: 10,
    });
    weltGeo.rotateX(Math.PI / 2);
    weltGeo.translate(0, -upperDrop + 0.004, 0);
    const welt = new THREE.Mesh(weltGeo, shoeType === 'combat_boots' ? secondaryMat : soleMat);
    group.add(welt);
  }

  if (shoeType === 'sandals') {
    // Sculpted bare foot resting on sandal footbed + curved front & ankle straps!
    const mat = skinMat ?? primaryMat;
    const footShape = createFootprintShape(0.098 * s, 0.22 * s);
    const footGeo = new THREE.ExtrudeGeometry(footShape, {
      depth: upperDrop * 0.45,
      bevelEnabled: true,
      bevelThickness: upperDrop * 0.2,
      bevelSize: 0.01 * s,
      bevelSegments: 2,
      curveSegments: 10,
    });
    footGeo.rotateX(Math.PI / 2);
    footGeo.translate(0, -upperDrop * 0.34, 0);
    const footMesh = new THREE.Mesh(footGeo, mat);
    footMesh.castShadow = true;
    group.add(footMesh);

    const strapFront = new THREE.Mesh(
      new THREE.TorusGeometry(0.056 * s, 0.012 * s, 8, 16, Math.PI),
      primaryMat
    );
    strapFront.position.set(0, -upperDrop + 0.02, 0.095 * s);
    strapFront.scale.set(1.02, 0.72, 1.35);
    group.add(strapFront);

    const strapAnkle = new THREE.Mesh(
      new THREE.TorusGeometry(ankleRadius * 1.18, 0.011 * s, 8, 16),
      secondaryMat
    );
    strapAnkle.rotation.x = Math.PI / 2;
    strapAnkle.position.set(0, 0.006, 0);
    group.add(strapAnkle);
    return { group, totalHeight };
  }

  // Sculpted Upper / Vamp loft from footbed up to ankle collar (follows foot contour!)
  const vampShape = createFootprintShape(0.106 * s, 0.236 * s);
  const vampGeo = new THREE.ExtrudeGeometry(vampShape, {
    depth: upperDrop * 0.56,
    bevelEnabled: true,
    bevelThickness: upperDrop * 0.26,
    bevelSize: 0.014 * s,
    bevelSegments: 3,
    curveSegments: 12,
  });
  vampGeo.rotateX(Math.PI / 2);
  vampGeo.translate(0, -upperDrop * 0.22, 0);
  // Gently slope the toe vamp downward toward the front (+Z) for realistic shoe profile!
  const vPos = vampGeo.attributes.position;
  for (let i = 0; i < vPos.count; i++) {
    const vy = vPos.getY(i);
    const vz = vPos.getZ(i);
    if (vz > 0.04 * s && vy > -upperDrop * 0.72) {
      const slopeT = THREE.MathUtils.clamp((vz - 0.04 * s) / (0.14 * s), 0, 1);
      vPos.setY(i, vy - slopeT * upperDrop * 0.36);
    }
  }
  vPos.needsUpdate = true;
  vampGeo.computeVertexNormals();
  const vampMesh = new THREE.Mesh(vampGeo, primaryMat);
  vampMesh.castShadow = true;
  vampMesh.receiveShadow = true;
  group.add(vampMesh);

  // Sculpted ankle shaft / quarter cleanly hugging the lower shin (zero gap around ankle!)
  const shaftTopR = Math.max(ankleRadius * 1.18, 0.048 * s);
  const shaftBotR = Math.max(ankleRadius * 1.28, 0.056 * s);
  const shaftRings: LoftRing[] = [
    { y: -upperDrop * 0.65, rx: shaftBotR, rz: shaftBotR * 1.18, zOffset: 0.012 * s, squareness: 0.12 },
    { y: 0.0, rx: shaftTopR * 1.04, rz: shaftTopR * 1.1, zOffset: 0.004 * s, squareness: 0.08 },
    { y: collarTopY, rx: shaftTopR * (shoeType === 'boots' ? 1.1 : 1.02), rz: shaftTopR * (shoeType === 'boots' ? 1.12 : 1.04), squareness: 0.06 },
  ];
  const shaftMesh = new THREE.Mesh(createLoftGeometry(shaftRings, 14, true, true), primaryMat);
  shaftMesh.castShadow = true;
  shaftMesh.receiveShadow = true;
  group.add(shaftMesh);

  // Padded rolled ankle collar ring
  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(shaftTopR * (shoeType === 'boots' ? 1.08 : 1.02), 0.013 * s, 8, 16),
    shoeType === 'loafers' ? primaryMat : secondaryMat
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.set(0, collarTopY - 0.004, 0.002 * s);
  group.add(collarRing);

  // Sculpted toe cap reinforcement (sneakers & high-tops)
  if (shoeType === 'sneakers' || shoeType === 'high_tops') {
    const capGeo = new THREE.SphereGeometry(0.054 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    capGeo.scale(0.96, 0.66, 1.05);
    const cap = new THREE.Mesh(capGeo, secondaryMat);
    cap.position.set(0, -upperDrop + 0.005, 0.118 * s);
    group.add(cap);
  }

  // Loafer penny strap detail
  if (shoeType === 'loafers') {
    const strap = new THREE.Mesh(
      createBeveledBox(0.092 * s, 0.014 * s, 0.032 * s, 0.004 * s, style),
      secondaryMat
    );
    strap.position.set(0, -upperDrop * 0.14, 0.068 * s);
    strap.rotation.x = 0.28;
    group.add(strap);
  }

  // Sculpted tongue + curved lace bars (hugging the instep slope!)
  if (laces && shoeType !== 'loafers') {
    const tongue = new THREE.Mesh(
      createBeveledBox(0.048 * s, 0.055 * s, 0.016 * s, 0.006 * s, style),
      secondaryMat
    );
    tongue.position.set(0, Math.max(-0.005, collarTopY * 0.55), 0.056 * s);
    tongue.rotation.x = -0.35;
    group.add(tongue);

    const count = shoeType === 'combat_boots' || shoeType === 'high_tops' ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const lace = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0055 * s, 0.042 * s, 4, 8),
        secondaryMat
      );
      lace.rotation.z = Math.PI / 2;
      lace.position.set(
        0,
        THREE.MathUtils.lerp(-upperDrop * 0.16, collarTopY * 0.68, t),
        THREE.MathUtils.lerp(0.095 * s, 0.054 * s, t)
      );
      group.add(lace);
    }
  }

  return { group, totalHeight };
}
