import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { getRadialSegments, createBeveledBox, createLoftGeometry, createHairLockGeometry } from '../../geometryHelpers';
import { BONE_INDEX } from '../../anatomy/skinWeights';
import { applyTorsoSkinning, skinRigidGroup } from '../../riggedGeometry';
export function buildBelt(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const m = ctx.metrics;
const style = ctx.style;
const poly = ctx.poly;
const acc = config.accessories;
const goldMetalMat = ctx.goldMetalMat;
    // 7. BELT (Properly checks acc.belt !== 'none' + uses acc.beltColor & belt style!)
    if (acc.belt !== 'none') {
      const beltGrp = new THREE.Group();
      beltGrp.name = 'Belt';
      const beltMat = ctx.makeMat({ color: acc.beltColor, roughness: 0.58, metalness: 0.08 }, config, wireframe);
      const garmentPad = Math.max(
        0.016 + config.bottom.volume * 0.02,
        0.016 + config.top.fit * 0.02
      );
      const bPad = garmentPad * 0.82 + 0.006;
      const beltH = acc.belt === 'sash' ? 0.105 : 0.085;
      const beltY = m.torsoHeight * 0.14;
      const waistBlend = THREE.MathUtils.smoothstep(beltY / m.torsoHeight, 0.02, 0.42);
      const baseRx = THREE.MathUtils.lerp(m.hipW * 0.98, m.waistW, waistBlend * 0.42);
      const baseRz = THREE.MathUtils.lerp(m.torsoDepth * 0.96, m.torsoDepth * 0.84, waistBlend * 0.42);
      const beltGeo = createLoftGeometry(
        [
          { y: beltY, rx: baseRx + bPad, rz: baseRz + bPad, squareness: 0.2 },
          {
            y: beltY + beltH,
            rx: THREE.MathUtils.lerp(baseRx, m.waistW, 0.18) + bPad,
            rz: THREE.MathUtils.lerp(baseRz, m.torsoDepth * 0.82, 0.18) + bPad,
            squareness: 0.2,
          },
        ],
        getRadialSegments(style, poly, 16),
        true,
        true
      );
      const belt = new THREE.Mesh(beltGeo, beltMat);
      belt.castShadow = true;
      beltGrp.add(belt);

      if (acc.belt === 'sash') {
        // Stylized draped sash side ribbon tail for tunics/dresses
        const sashTail = new THREE.Mesh(
          createHairLockGeometry(
            [
              new THREE.Vector3(m.hipW * 0.68, beltY + 0.02, baseRz + bPad),
              new THREE.Vector3(m.hipW * 0.88, -0.02, baseRz + bPad + 0.026),
              new THREE.Vector3(m.hipW * 0.96, -0.18, baseRz + bPad + 0.034),
            ],
            0.042,
            0.036,
            style,
            poly,
            0.28
          ),
          beltMat
        );
        sashTail.castShadow = true;
        beltGrp.add(sashTail);
      } else {
        const buckleFrame = new THREE.Mesh(createBeveledBox(0.068, 0.054, 0.02, 0.006, style), goldMetalMat);
        buckleFrame.position.set(0, beltY + beltH * 0.5, baseRz + bPad + 0.008);
        beltGrp.add(buckleFrame);

        const buckleCenter = new THREE.Mesh(createBeveledBox(0.034, 0.028, 0.024, 0.003, style), beltMat);
        buckleCenter.position.set(0, beltY + beltH * 0.5, baseRz + bPad + 0.009);
        buckleCenter.userData.noOutline = true;
        beltGrp.add(buckleCenter);
      }

      if (acc.belt === 'utility') {
        for (const side of [-1, 1] as const) {
          const pouch = new THREE.Mesh(createBeveledBox(0.064, 0.072, 0.042, 0.008, style), beltMat);
          pouch.position.set(side * (m.hipW * 0.72), beltY + 0.02, baseRz * 0.9 + bPad);
          pouch.rotation.y = side * 0.55;
          beltGrp.add(pouch);
        }
      }

      if (getStyleRules(style).blocky) {
        ctx.addOutline(beltGrp, config);
        ctx.register(ctx.rig.hips, beltGrp);
      } else {
        const skinned = skinRigidGroup(beltGrp, ctx.rig, BONE_INDEX.chest, ctx.rig.hips);
        for (const child of skinned.children) {
          if (child instanceof THREE.SkinnedMesh) {
            applyTorsoSkinning(child.geometry, m.hipY, m.torsoHeight);
          }
        }
        ctx.addOutline(skinned, config);
        ctx.register(ctx.rig.root, skinned);
      }
    }
}
