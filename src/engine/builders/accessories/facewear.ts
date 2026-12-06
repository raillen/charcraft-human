import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { createFabricTexture } from '../../textureGenerator';
import { shiftHex } from '../../colorUtils';
import { resolveMaskTopY } from '../../accessories/placement';

/**
 * Landmark-fitted face mask.
 *
 * The mask is a front-facing cloth band, not a flat slab: it uses the same
 * procedural fabric pipeline as the garments and adds stitched top/bottom
 * edges so the silhouette reads as fabric instead of a dark rectangle.
 */
export function buildFacewear(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
  const acc = config.accessories;
  const r = ctx.radius;
  const lm = ctx.landmarks;

  if (acc.facewear === 'none') return;

  const fwGrp = new THREE.Group();
  fwGrp.userData.accessoryPart = 'facewear';
  const isCyber = acc.facewear === 'cyber_mask';
  const isSurgical = acc.facewear === 'mask_surgical';

  const maskPattern = isSurgical ? 'stripes_h' : 'dots';
  const maskTex = createFabricTexture({
    pattern: maskPattern,
    primaryColor: acc.facewearColor,
    secondaryColor: shiftHex(acc.facewearColor, 0.22),
    accentColor: config.top.accentColor,
    artStyle: config.artStyle,
    resolution: config.materials.textureResolution,
    filter: config.materials.textureFilter,
    seamDetail: config.materials.seamDetail,
    handPainted: Math.max(0.35, config.materials.handPaintedShading),
  });

  const maskMat = ctx.makeMat(
    {
      color: acc.facewearColor,
      map: maskTex,
      roughness: isCyber ? 0.28 : 0.78,
      metalness: isCyber ? 0.55 : 0.02,
      side: THREE.DoubleSide,
    },
    config,
    wireframe
  );

  const trimMat = ctx.makeMat(
    {
      color: shiftHex(acc.facewearColor, isCyber ? 0.28 : 0.16),
      roughness: isCyber ? 0.22 : 0.7,
      metalness: isCyber ? 0.7 : 0.03,
    },
    config,
    wireframe
  );

  const topY = resolveMaskTopY(
    acc.eyewear,
    lm.noseBridge.position.y,
    lm.noseTip.position.y,
    r
  );
  const botY = lm.chinTip.position.y - r * 0.035;
  // Anchor the mask at its top edge. If the gap to the chin is shorter than
  // the minimum readable height, extend downward instead of pushing the top
  // edge back over the nose.
  const maskH = Math.max(r * 0.34, topY - botY);
  const maskCenterY = topY - maskH * 0.5;
  const maskBotY = topY - maskH;
  const jawHalfX = Math.abs(lm.jawLeft.position.x);
  const coversNose = acc.eyewear === 'none';
  const arc = 1.96;

  // The face is deeper than it is wide at the nose/mouth, so the mask uses an
  // elliptical cross-section instead of a circular cylinder. A circular cone
  // tapers the front surface behind the lips and lets the sculpted nose poke
  // through; the ellipse keeps a constant cloth clearance in front of the face.
  const rxTop = Math.max(jawHalfX + r * 0.085, r * 0.9);
  const rxBot = Math.max(jawHalfX * 0.9 + r * 0.06, r * 0.72);
  const rzTop = coversNose
    ? Math.max(lm.noseTip.position.z + r * 0.14, lm.mouthCenter.position.z + r * 0.12)
    : Math.max(lm.mouthCenter.position.z + r * 0.12, lm.chinTip.position.z + r * 0.12);
  const rzBot = Math.max(lm.chinTip.position.z + r * 0.1, lm.mouthCenter.position.z * 0.9);

  const mask = new THREE.Mesh(
    createMaskBand(rxTop, rxBot, rzTop, rzBot, maskH, arc),
    maskMat
  );
  mask.position.set(0, maskCenterY, 0);
  mask.castShadow = true;
  mask.userData.accessoryPart = 'face-mask';
  fwGrp.add(mask);

  // Stitched top and bottom hems break the flat-slab read of the band.
  const hemHeight = r * 0.032;
  for (const [hemY, rx, rz] of [
    [topY - hemHeight * 0.5, rxTop * 1.004, rzTop * 1.004],
    [maskBotY + hemHeight * 0.5, rxBot * 1.004, rzBot * 1.004],
  ] as const) {
    const hem = new THREE.Mesh(
      createMaskBand(rx, rx, rz, rz, hemHeight, arc),
      trimMat
    );
    hem.position.set(0, hemY, 0);
    hem.userData.accessoryPart = 'face-mask';
    fwGrp.add(hem);
  }

  // A small side knot gives the bandana a tied, cloth-like silhouette.
  if (acc.facewear === 'bandana_mask') {
    const knot = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.05, 0), trimMat);
    knot.position.set(rxTop * 0.92, topY - r * 0.02, -rzTop * 0.62);
    knot.scale.set(1, 0.78, 0.72);
    fwGrp.add(knot);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(r * 0.032, r * 0.11, 4), trimMat);
    tail.position.set(rxTop * 0.98, topY - r * 0.075, -rzTop * 0.72);
    tail.rotation.z = 0.45;
    tail.rotation.x = -0.35;
    fwGrp.add(tail);
  }

  ctx.addOutline(fwGrp, config);
  ctx.register(ctx.rig.head, fwGrp);
}

/**
 * Open cloth band with independent width/depth per ring.
 *
 * `CylinderGeometry` can only taper both axes together, which on a long face
 * pulls the mask surface behind the mouth. Deforming a unit cylinder lets the
 * front stay clear of the nose and lips while the sides still hug the jaw.
 */
function createMaskBand(
  rxTop: number,
  rxBot: number,
  rzTop: number,
  rzBot: number,
  height: number,
  arc: number,
  radialSegments = 24
): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(
    1,
    1,
    height,
    radialSegments,
    1,
    true,
    -arc / 2,
    arc
  );
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const theta = Math.atan2(x, z);
    const t = height > 1e-6 ? (y + height * 0.5) / height : 1;
    const rx = THREE.MathUtils.lerp(rxBot, rxTop, t);
    const rz = THREE.MathUtils.lerp(rzBot, rzTop, t);
    position.setX(i, Math.sin(theta) * rx);
    position.setZ(i, Math.cos(theta) * rz);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}
