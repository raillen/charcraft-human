import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { createBeveledBox, createLoftGeometry, createHairLockGeometry } from '../../geometryHelpers';
import { shiftHex } from '../../colorUtils';
import { resolveSatchelPlacement } from '../../accessories/placement';
import { applyTorsoSkinning } from '../../riggedGeometry';
import { attachClothLegCollision, createClothCollisionState } from '../../garments/clothCollision';
import { captureSecondaryMotion } from '../../secondaryMotion';
export function buildBack(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const m = ctx.metrics;
const style = ctx.style;
const poly = ctx.poly;
const acc = config.accessories;
const goldMetalMat = ctx.goldMetalMat;
    // 6. BACK ACCESSORIES (Properly colored with acc.backColor + exact BackAccessoryId!)
    if (acc.back !== 'none') {
      const bkGrp = new THREE.Group();
      const zBack = -(m.torsoDepth + 0.044);
      const bkMain = ctx.makeMat(
        {
          color: acc.backColor,
          roughness: acc.back === 'jetpack' ? 0.3 : 0.66,
          metalness: acc.back === 'jetpack' ? 0.72 : 0.08,
        },
        config,
        wireframe
      );
      const bkTrim = ctx.makeMat(
        { color: shiftHex(acc.backColor, -0.18), roughness: 0.62, metalness: 0.1 },
        config,
        wireframe
      );

      if (acc.back === 'backpack') {
        const packBody = new THREE.Mesh(
          createLoftGeometry(
            [
              { y: m.torsoHeight * 0.2, rx: m.chestW * 0.72, rz: 0.08, zOffset: zBack - 0.082, squareness: 0.55 },
              { y: m.torsoHeight * 0.52, rx: m.chestW * 0.78, rz: 0.095, zOffset: zBack - 0.09, squareness: 0.55 },
              { y: m.torsoHeight * 0.84, rx: m.chestW * 0.64, rz: 0.075, zOffset: zBack - 0.076, squareness: 0.45 },
            ],
            14,
            true,
            true
          ),
          bkMain
        );
        packBody.castShadow = true;
        bkGrp.add(packBody);

        const flap = new THREE.Mesh(
          createBeveledBox(m.chestW * 1.34, m.torsoHeight * 0.24, 0.16, 0.032, style),
          bkTrim
        );
        flap.position.set(0, m.torsoHeight * 0.76, zBack - 0.098);
        flap.rotation.x = 0.14;
        bkGrp.add(flap);

        const pouch = new THREE.Mesh(
          createBeveledBox(m.chestW * 1.08, m.torsoHeight * 0.24, 0.065, 0.018, style),
          bkTrim
        );
        pouch.position.set(0, m.torsoHeight * 0.34, zBack - 0.185);
        bkGrp.add(pouch);

        const chestFrontZ =
          m.torsoDepth +
          0.02 +
          config.top.fit * 0.022 +
          (config.body.gender === 'feminine' ? m.torsoDepth * 0.2 : config.body.musculature * 0.028);

        for (const side of [-1, 1] as const) {
          const buckle = new THREE.Mesh(createBeveledBox(0.032, 0.036, 0.016, 0.004, style), goldMetalMat);
          buckle.position.set(side * m.chestW * 0.34, m.torsoHeight * 0.62, zBack - 0.185);
          buckle.userData.noOutline = true;
          bkGrp.add(buckle);

          if (getStyleRules(style).blocky) {
            // Crisp orthogonal voxel backpack straps flush on the shoulders (zero angled tube pokes!)
            const vx = side * m.chestW * 0.76;
            const vzFront = (m.torsoDepth + 0.016 + config.top.fit * 0.02) * 0.96 + 0.012;
            const sFront = new THREE.Mesh(new THREE.BoxGeometry(0.036, m.torsoHeight * 0.56, 0.018), bkTrim);
            sFront.position.set(vx, m.torsoHeight * 0.72, vzFront);
            bkGrp.add(sFront);
            const sTop = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.018, vzFront * 2 + 0.03), bkTrim);
            sTop.position.set(vx, m.torsoHeight + 0.012, 0);
            bkGrp.add(sTop);
          } else {
            // Wide shoulder-hugging harness straps cleanly OUTSIDE jacket front (ZERO chest poke-through!)
            const strap = new THREE.Mesh(
              createHairLockGeometry(
                [
                  new THREE.Vector3(side * m.chestW * 0.6, m.torsoHeight * 0.78, zBack - 0.01),
                  new THREE.Vector3(side * m.chestW * 0.66, m.torsoHeight * 0.96, 0.01),
                  new THREE.Vector3(side * m.chestW * 0.72, m.torsoHeight * 0.72, chestFrontZ + 0.016),
                  new THREE.Vector3(side * m.chestW * 0.76, m.torsoHeight * 0.44, 0.02),
                  new THREE.Vector3(side * m.chestW * 0.72, m.torsoHeight * 0.36, zBack),
                ],
                0.019,
                0.017,
                style,
                poly,
                0.3
              ),
              bkTrim
            );
            strap.userData.noOutline = true;
            bkGrp.add(strap);
          }
        }
      } else if (acc.back === 'cape') {
        const capeW = m.chestW * 1.48;
        const capeH = m.torsoHeight + m.thighLen * 0.85;
        const capeCols = 18;
        const capeRows = 12;
        const capePositions: number[] = [];
        const capeUvs: number[] = [];
        const capeIndices: number[] = [];
        const capeTopY = m.torsoHeight * 0.94;
        for (let row = 0; row <= capeRows; row++) {
          const t = row / capeRows;
          const rx = THREE.MathUtils.lerp(m.chestW * 1.04, capeW * 0.78, t);
          const rz = THREE.MathUtils.lerp(m.torsoDepth + 0.035, m.torsoDepth + 0.42, t);
          for (let col = 0; col <= capeCols; col++) {
            const u = col / capeCols;
            const theta = THREE.MathUtils.lerp(-1.46, 1.46, u);
            const fold = Math.cos(u * Math.PI * 6) * 0.04 * t;
            const x = Math.sin(theta) * (rx + fold);
            const y = capeTopY - capeH * t + Math.sin(u * Math.PI * 3) * 0.012 * t;
            const z = -Math.cos(theta) * (rz + fold) - 0.018;
            capePositions.push(x, y, z);
            capeUvs.push(u, 1 - t);
          }
        }
        const capeStride = capeCols + 1;
        for (let row = 0; row < capeRows; row++) {
          for (let col = 0; col < capeCols; col++) {
            const a = row * capeStride + col;
            const b = a + 1;
            const c = (row + 1) * capeStride + col;
            const d = c + 1;
            capeIndices.push(a, c, b, b, c, d);
          }
        }
        const capeGeo = new THREE.BufferGeometry();
        capeGeo.setAttribute('position', new THREE.Float32BufferAttribute(capePositions, 3));
        capeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(capeUvs, 2));
        capeGeo.setIndex(capeIndices);
        capeGeo.computeVertexNormals();
        const capeMat = ctx.makeMat(
          { color: acc.backColor, roughness: 0.72, side: THREE.DoubleSide },
          config,
          wireframe
        );
        capeGeo.translate(0, m.hipY, 0);
        applyTorsoSkinning(capeGeo, m.hipY, m.torsoHeight);
        const collision = createClothCollisionState();
        attachClothLegCollision(capeMat, collision, m.hipY);
        const cape = new THREE.SkinnedMesh(capeGeo, capeMat);
        cape.name = 'Cape_Skinned';
        cape.frustumCulled = false;
        cape.bind(ctx.rig.skeleton, new THREE.Matrix4());
        cape.castShadow = true;
        cape.userData.secondaryFlex = 0.9;
        cape.userData.secondaryPivotY = m.hipY + capeTopY;
        cape.userData.secondaryLength = capeH;
        cape.userData.secondaryMinY = m.hipY + capeTopY - capeH;
        const capeGrp = new THREE.Group();
        capeGrp.name = 'Cape';
        capeGrp.add(cape);
        ctx.addOutline(capeGrp, config, 0.82);
        captureSecondaryMotion(capeGrp);
        ctx.register(ctx.rig.root, capeGrp);

        for (const side of [-1, 1] as const) {
          const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 12), goldMetalMat);
          clasp.rotation.x = Math.PI / 2;
          clasp.position.set(side * m.chestW * 0.54, m.torsoHeight * 0.92, m.torsoDepth + 0.032);
          clasp.userData.noOutline = true;
          bkGrp.add(clasp);
        }
      } else if (acc.back === 'satchel') {
        const chestFrontZ =
          m.torsoDepth +
          0.02 +
          config.top.fit * 0.022 +
          (config.body.gender === 'feminine' ? m.torsoDepth * 0.2 : config.body.musculature * 0.028);

        const bagPlacement = resolveSatchelPlacement(m, ctx.rig);
        const bagPos = bagPlacement.position;
        // A scarf tail hangs on the same chest plane; lift the strap over it so
        // the two fabric surfaces never z-fight.
        const strapLift = acc.neckwear === 'scarf' ? 0.018 : 0;

        // Full shoulder-to-hip crossbody satchel strap: over the left shoulder,
        // across the chest, around the right hip and back up to the bag.
        const strap = new THREE.Mesh(
          createHairLockGeometry(
            [
              new THREE.Vector3(m.chestW * 0.54, m.torsoHeight * 0.97, 0.0),
              new THREE.Vector3(m.chestW * 0.36, m.torsoHeight * 0.82, chestFrontZ + 0.022 + strapLift),
              new THREE.Vector3(-0.06, m.torsoHeight * 0.5, chestFrontZ + 0.028 + strapLift),
              new THREE.Vector3(-(m.hipW + 0.05), m.torsoHeight * 0.14, 0.03),
              new THREE.Vector3(-(m.hipW + 0.03), m.torsoHeight * 0.05, -0.06),
              new THREE.Vector3(bagPos.x - 0.02, bagPos.y + 0.1, bagPos.z + 0.02),
              new THREE.Vector3(-0.04, m.torsoHeight * 0.48, -(m.torsoDepth + 0.056)),
              new THREE.Vector3(m.chestW * 0.48, m.torsoHeight * 0.84, -(m.torsoDepth + 0.048)),
              new THREE.Vector3(m.chestW * 0.54, m.torsoHeight * 0.97, 0.0),
            ],
            0.02,
            0.02,
            style,
            poly,
            0.34
          ),
          bkTrim
        );
        strap.userData.noOutline = true;
        bkGrp.add(strap);

        // The bag lies flat against the lower back: 21 cm wide across X and
        // 11 cm thick along Z, so it never reaches the resting hand line.
        const bag = new THREE.Mesh(createBeveledBox(0.19, 0.19, 0.11, 0.026, style), bkMain);
        bag.position.copy(bagPos);
        bag.rotation.y = -0.06;
        bag.castShadow = true;
        bag.userData.accessoryPart = 'satchel-bag';
        bag.name = 'satchel-bag';
        bag.userData.clearance = bagPlacement.clear;
        bkGrp.add(bag);

        const flap = new THREE.Mesh(createBeveledBox(0.194, 0.085, 0.018, 0.008, style), bkTrim);
        flap.position.set(bagPos.x, bagPos.y + 0.05, bagPos.z - 0.055);
        flap.rotation.y = -0.06;
        bkGrp.add(flap);

        const clasp = new THREE.Mesh(createBeveledBox(0.038, 0.034, 0.02, 0.004, style), goldMetalMat);
        clasp.position.set(bagPos.x, bagPos.y, bagPos.z - 0.068);
        clasp.userData.noOutline = true;
        bkGrp.add(clasp);
      } else if (acc.back === 'quiver') {
        const quiv = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.046, 0.44, 12), bkMain);
        quiv.position.set(-0.04, m.torsoHeight * 0.6, zBack - 0.055);
        quiv.rotation.z = -0.36;
        quiv.castShadow = true;
        bkGrp.add(quiv);
        for (let a = -1; a <= 1; a++) {
          const arrow = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6), bkTrim);
          arrow.position.set(0.04 + a * 0.026, m.torsoHeight * 0.94, zBack - 0.06 + a * 0.015);
          arrow.rotation.z = -0.36;
          bkGrp.add(arrow);
        }
      } else if (acc.back === 'jetpack') {
        for (const side of [-1, 1] as const) {
          const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.26, 8, 14), bkMain);
          tank.position.set(side * 0.086, m.torsoHeight * 0.62, zBack - 0.075);
          tank.castShadow = true;
          bkGrp.add(tank);
          const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.056, 0.072, 12), bkTrim);
          nozzle.position.set(side * 0.086, m.torsoHeight * 0.38, zBack - 0.075);
          bkGrp.add(nozzle);
        }
        const bridge = new THREE.Mesh(createBeveledBox(0.22, 0.16, 0.07, 0.014, style), bkTrim);
        bridge.position.set(0, m.torsoHeight * 0.64, zBack - 0.055);
        bkGrp.add(bridge);
      } else if (acc.back === 'wings_mini') {
        for (const side of [-1, 1] as const) {
          const wingGroup = new THREE.Group();
          wingGroup.position.set(side * 0.07, m.torsoHeight * 0.74, zBack - 0.02);
          wingGroup.rotation.y = -side * 0.34;
          const feathers = 5;
          for (let f = 0; f < feathers; f++) {
            const t = f / (feathers - 1);
            const fLen = 0.44 - t * 0.18;
            const feather = new THREE.Mesh(
              createHairLockGeometry(
                [
                  new THREE.Vector3(0, 0.06 - t * 0.12, 0),
                  new THREE.Vector3(side * fLen * 0.58, 0.14 - t * 0.2, -0.04),
                  new THREE.Vector3(side * fLen, 0.06 - t * 0.34, -0.1),
                ],
                0.052,
                0.015,
                style,
                poly,
                0.28
              ),
              f % 2 === 0 ? bkMain : bkTrim
            );
            feather.castShadow = true;
            wingGroup.add(feather);
          }
          bkGrp.add(wingGroup);
        }
      }

      ctx.addOutline(bkGrp, config);
      ctx.register(ctx.rig.hips, bkGrp);
    }
}
