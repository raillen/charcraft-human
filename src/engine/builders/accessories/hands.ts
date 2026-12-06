import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { createLoftGeometry, createHandGroup } from '../../geometryHelpers';
import { createArticulatedGlove } from '../../geometry/articulatedHand';
import { shiftHex } from '../../colorUtils';
export function buildHands(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const m = ctx.metrics;
const style = ctx.style;
const acc = config.accessories;
const goldMetalMat = ctx.goldMetalMat;
    // 8. HANDS / WRISTWEAR (Exact HandAccessoryId: gloves, fingerless, watch, bracelets + acc.handsColor!)
    if (acc.hands !== 'none') {
      const wristR = m.armRadius * 0.65;
      const handMat = ctx.makeMat(
        {
          color: acc.handsColor,
          roughness: acc.hands === 'bracelets' ? 0.26 : 0.62,
          metalness: acc.hands === 'bracelets' ? 0.78 : 0.1,
        },
        config,
        wireframe
      );
      const handTrim = ctx.makeMat(
        { color: shiftHex(acc.handsColor, -0.16), roughness: 0.58, metalness: 0.12 },
        config,
        wireframe
      );

      if (acc.hands === 'gloves') {
        for (const side of [-1, 1] as const) {
          const handBone = side > 0 ? ctx.rig.handL : ctx.rig.handR;
          const glove = getStyleRules(style).blocky
            ? createHandGroup(m.handSize * 1.07, wristR * 1.08, side, style, handMat)
            : new THREE.Group();
          if (!getStyleRules(style).blocky) {
            const mesh = new THREE.SkinnedMesh(createArticulatedGlove(m, side), handMat);
            mesh.name = side > 0 ? 'Glove_L_Skinned' : 'Glove_R_Skinned';
            mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
            mesh.castShadow = mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            glove.add(mesh);
            ctx.addOutline(glove, config, 0.65);
            ctx.register(ctx.rig.root, glove);
          }
          const gCuff = new THREE.Mesh(new THREE.TorusGeometry(wristR * 1.1, 0.012, 8, 14), handTrim);
          gCuff.rotation.x = Math.PI / 2;
          gCuff.position.set(0, 0.024, 0);
          const cuff = getStyleRules(style).blocky ? glove : new THREE.Group();
          cuff.add(gCuff);
          ctx.addOutline(cuff, config, 0.75);
          ctx.register(handBone, cuff);
        }
      } else if (acc.hands === 'fingerless' && !getStyleRules(style).blocky) {
        for (const side of [-1, 1] as const) {
          const glove = new THREE.Group();
          const mesh = new THREE.SkinnedMesh(createArticulatedGlove(m, side, true), handMat);
          mesh.name = side > 0 ? 'FingerlessGlove_L_Skinned' : 'FingerlessGlove_R_Skinned';
          mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          glove.add(mesh);
          ctx.addOutline(glove, config, 0.65);
          ctx.register(ctx.rig.root, glove);
        }
      } else if (acc.hands === 'fingerless') {
        for (const side of [-1, 1] as const) {
          const handBone = side > 0 ? ctx.rig.handL : ctx.rig.handR;
          const fGrp = new THREE.Group();
          const wrap = new THREE.Mesh(
            createLoftGeometry(
              [
                { y: -m.handSize * 0.78, rx: m.handSize * 0.45, rz: m.handSize * 0.22, squareness: 0.34 },
                { y: -m.handSize * 0.12, rx: wristR * 1.08, rz: wristR * 0.96, squareness: 0.15 },
                { y: 0.02, rx: wristR * 1.06, rz: wristR * 1.02, squareness: 0.1 },
              ],
              12,
              true,
              true
            ),
            handMat
          );
          fGrp.add(wrap);
          ctx.addOutline(fGrp, config, 0.75);
          ctx.register(handBone, fGrp);
        }
      } else if (acc.hands === 'watch') {
        const wGrp = new THREE.Group();
        const strap = new THREE.Mesh(new THREE.TorusGeometry(wristR * 1.08, 0.011, 8, 16), handMat);
        strap.rotation.x = Math.PI / 2;
        strap.position.set(0, -m.forearmLen + 0.044, 0);
        wGrp.add(strap);
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.014, 14), goldMetalMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(0, -m.forearmLen + 0.044, wristR * 1.12);
        wGrp.add(bezel);
        const dial = new THREE.Mesh(
          new THREE.CircleGeometry(0.017, 14),
          ctx.makeMat({ color: '#F8FAFC', roughness: 0.2 }, config, wireframe)
        );
        dial.position.set(0, -m.forearmLen + 0.044, wristR * 1.12 + 0.008);
        dial.userData.noOutline = true;
        wGrp.add(dial);
        ctx.addOutline(wGrp, config, 0.7);
        ctx.register(ctx.rig.forearmL, wGrp);
      } else if (acc.hands === 'bracelets') {
        for (const side of [-1, 1] as const) {
          const foreBone = side > 0 ? ctx.rig.forearmL : ctx.rig.forearmR;
          const bGrp = new THREE.Group();
          for (let i = 0; i < 2; i++) {
            const bangle = new THREE.Mesh(
              new THREE.TorusGeometry(wristR * 1.14, 0.009, 8, 16),
              i === 0 ? handMat : goldMetalMat
            );
            bangle.rotation.x = Math.PI / 2 + (i === 0 ? 0.1 : -0.08);
            bangle.position.set(0, -m.forearmLen + 0.036 + i * 0.022, 0);
            bGrp.add(bangle);
          }
          ctx.addOutline(bGrp, config, 0.7);
          ctx.register(foreBone, bGrp);
        }
      }
    }
}
