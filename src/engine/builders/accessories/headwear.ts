import { getStyleRules } from '../../../core/styleRules';
import * as THREE from 'three';
import { AccessoryBuildContext } from './context';
import { getRadialSegments, createBeveledBox, createLoftGeometry } from '../../geometryHelpers';
import type { LoftRing } from '../../geometryHelpers';
import { getHairCrownEnvelope } from '../../hair/scalp';
import { HeadSurfaceParams } from '../../anatomy/faceSurface';
import { shiftHex } from '../../colorUtils';
import { helmetHasBuiltInVisor } from '../../accessories/placement';
export function buildHeadwear(ctx: AccessoryBuildContext): void {
  const { config, wireframe } = ctx;
const style = ctx.style;
const poly = ctx.poly;
const acc = config.accessories;
const r = ctx.radius;
const fw = ctx.faceWidth;
const cy = ctx.crownY;
const goldMetalMat = ctx.goldMetalMat;
    const lm = ctx.landmarks;
    const headSurfaceParams: HeadSurfaceParams = {
      style,
      radius: r,
      head: config.head,
      gender: config.body.gender,
      eyes: config.eyes,
    };
    const hairEnv = getHairCrownEnvelope(config, headSurfaceParams, lm);

    if (acc.headwear !== 'none') {
      const hwGrp = new THREE.Group();
      hwGrp.name = 'Headwear';
      hwGrp.userData.accessoryPart = 'headwear';
      const segs = getRadialSegments(style, poly, 18);
      const hwMain = ctx.makeMat(
        {
          color: acc.headwearColor,
          roughness: acc.headwear === 'helmet' || acc.headwear === 'crown' ? 0.26 : 0.6,
          metalness: acc.headwear === 'helmet' || acc.headwear === 'crown' ? 0.78 : 0.06,
        },
        config,
        wireframe
      );
      const hwTrim = ctx.makeMat(
        { color: shiftHex(acc.headwearColor, -0.16), roughness: 0.56, metalness: 0.1 },
        config,
        wireframe
      );
      const hwAccent = ctx.makeMat(
        { color: config.top.accentColor || '#E9C46A', roughness: 0.35, metalness: 0.35 },
        config,
        wireframe
      );

      const envRx = Math.max(r * 1.03 * fw, hairEnv.rx * 1.02);
      const envRz = Math.max(r * 1.05, hairEnv.rz * 1.03);
      const browBandY = Math.max(cy + r * 0.32, hairEnv.browClearY + r * 0.07);
      const domeTopClearY = Math.max(cy + r * 1.2, hairEnv.topY + r * 0.1);

      if (acc.headwear === 'cap') {
        if (getStyleRules(style).blocky) {
          const capW = Math.max(r * 2.24 * fw, envRx * 2.08);
          const capD = Math.max(r * 2.22, envRz * 2.06);
          const dome = new THREE.Mesh(new THREE.BoxGeometry(capW, r * 0.76, capD), hwMain);
          dome.position.set(0, Math.max(cy + r * 0.88, hairEnv.topY - r * 0.16), -r * 0.02);
          dome.castShadow = true;
          hwGrp.add(dome);

          const brim = new THREE.Mesh(new THREE.BoxGeometry(capW * 0.94, r * 0.14, r * 1.08), hwTrim);
          brim.position.set(0, Math.max(cy + r * 0.54, hairEnv.browClearY + r * 0.12), capD * 0.5 + r * 0.38);
          brim.rotation.x = 0.06;
          brim.castShadow = true;
          hwGrp.add(brim);
        } else {
          const domeBaseY = browBandY - r * 0.22;
          const domeH = Math.max(r * 1.04, domeTopClearY - domeBaseY);
          const capRings: LoftRing[] = [
            { y: 0, rx: envRx * 1.12, rz: envRz * 1.12 },
            { y: domeH * 0.28, rx: envRx * 1.11, rz: envRz * 1.11 },
            { y: domeH * 0.62, rx: envRx * 0.93, rz: envRz * 0.95 },
            { y: domeH * 0.88, rx: envRx * 0.55, rz: envRz * 0.57 },
            { y: domeH, rx: envRx * 0.16, rz: envRz * 0.16 },
          ];
          const dome = new THREE.Mesh(
            createLoftGeometry(capRings, segs, true, true, { axialSubdivisions: 1, smoothProfile: true }),
            hwMain
          );
          dome.position.set(0, domeBaseY, -r * 0.03);
          dome.rotation.x = -0.07;
          dome.castShadow = true;
          hwGrp.add(dome);

          const topBtn = new THREE.Mesh(new THREE.SphereGeometry(r * 0.085, 8, 6), hwTrim);
          topBtn.scale.set(1, 0.52, 1);
          topBtn.position.set(0, domeBaseY + domeH * 0.99, -r * 0.03 - domeH * Math.sin(0.07));
          hwGrp.add(topBtn);

          const brimShape = new THREE.Shape();
          brimShape.absarc(0, 0, envRx * 0.99, 0, Math.PI, false);
          brimShape.lineTo(-envRx * 0.93, -r * 0.14);
          brimShape.lineTo(envRx * 0.93, -r * 0.14);
          brimShape.closePath();
          const brimGeo = new THREE.ExtrudeGeometry(brimShape, {
            depth: r * 0.052,
            bevelEnabled: true,
            bevelThickness: r * 0.016,
            bevelSize: r * 0.016,
            bevelSegments: 2,
            curveSegments: 14,
          });
          brimGeo.rotateX(Math.PI / 2);
          const bp = brimGeo.attributes.position;
          for (let i = 0; i < bp.count; i++) {
            const x = bp.getX(i);
            const y = bp.getY(i);
            bp.setY(i, y - (x * x) / (r * 3.8));
          }
          bp.needsUpdate = true;
          brimGeo.computeVertexNormals();
          const brim = new THREE.Mesh(brimGeo, hwTrim);
          brim.position.set(0, browBandY + r * 0.02, envRz * 0.62);
          brim.rotation.x = 0.08;
          brim.castShadow = true;
          hwGrp.add(brim);
        }
      } else if (acc.headwear === 'beanie') {
        if (getStyleRules(style).blocky) {
          const capW = Math.max(r * 2.26 * fw, envRx * 2.1);
          const capD = Math.max(r * 2.26, envRz * 2.08);
          const dome = new THREE.Mesh(new THREE.BoxGeometry(capW, r * 0.96, capD), hwMain);
          dome.position.set(0, Math.max(cy + r * 0.88, hairEnv.topY - r * 0.1), -r * 0.03);
          dome.castShadow = true;
          hwGrp.add(dome);
          const pom = new THREE.Mesh(new THREE.BoxGeometry(r * 0.42, r * 0.42, r * 0.42), hwTrim);
          pom.position.set(0, dome.position.y + r * 0.64, -r * 0.18);
          hwGrp.add(pom);
        } else {
          // Seamless ribbed lofted knit dome starting cleanly INSIDE the folded torus cuff (zero stray lower skirt!)
          const cuffY = Math.max(cy + r * 0.34, hairEnv.browClearY + r * 0.08);
          const domeH = Math.max(r * 0.98, domeTopClearY + r * 0.12 - cuffY);
          const beanieRings: LoftRing[] = [
            { y: 0, rx: envRx * 1.03, rz: envRz * 1.05, pleats: 10, pleatAmp: 0.015 },
            { y: domeH * 0.32, rx: envRx * 1.04, rz: envRz * 1.07, pleats: 10, pleatAmp: 0.018 },
            { y: domeH * 0.68, rx: envRx * 0.84, rz: envRz * 0.9, zOffset: -r * 0.06, pleats: 10, pleatAmp: 0.015 },
            { y: domeH * 0.92, rx: envRx * 0.46, rz: envRz * 0.5, zOffset: -r * 0.14 },
            { y: domeH, rx: envRx * 0.16, rz: envRz * 0.16, zOffset: -r * 0.18 },
          ];
          const dome = new THREE.Mesh(
            createLoftGeometry(beanieRings, segs, true, true, { axialSubdivisions: 1, smoothProfile: true }),
            hwMain
          );
          dome.position.set(0, cuffY, -r * 0.03);
          dome.rotation.x = -0.18;
          dome.castShadow = true;
          hwGrp.add(dome);

          const cuff = new THREE.Mesh(
            new THREE.TorusGeometry(envRx * 1.02, r * 0.155, 10, segs),
            hwTrim
          );
          cuff.rotation.x = Math.PI / 2 - 0.18;
          cuff.scale.set(1.0, (envRz * 1.04) / (envRx * 1.02), 1.0);
          cuff.position.set(0, cuffY, -r * 0.03);
          cuff.castShadow = true;
          hwGrp.add(cuff);

          const pom = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.24, 1), hwTrim);
          pom.position.set(
            0,
            cuffY + domeH * Math.cos(0.18) + r * 0.14,
            -r * 0.03 - domeH * Math.sin(0.18) - r * 0.16
          );
          pom.castShadow = true;
          hwGrp.add(pom);
        }
      } else if (acc.headwear === 'fedora') {
        const brimY = Math.max(cy + r * 0.44, hairEnv.browClearY + r * 0.12);
        const crownTopY = Math.max(brimY + r * 0.72, domeTopClearY + r * 0.2);
        const brim = new THREE.Mesh(
          new THREE.CylinderGeometry(envRx * 1.54, envRx * 1.6, r * 0.072, segs),
          hwMain
        );
        brim.scale.set(1.0, 1.0, (envRz / envRx) * 1.12);
        brim.position.set(0, brimY, -r * 0.02);
        brim.rotation.x = -0.08;
        brim.castShadow = true;
        hwGrp.add(brim);

        const crown = new THREE.Mesh(
          createLoftGeometry(
            [
              { y: brimY, rx: envRx * 1.04, rz: envRz * 1.08, squareness: 0.14 },
              { y: THREE.MathUtils.lerp(brimY, crownTopY, 0.62), rx: envRx * 0.9, rz: envRz * 0.98, squareness: 0.28 },
              { y: crownTopY, rx: envRx * 0.68, rz: envRz * 0.82, squareness: 0.36 },
            ],
            segs,
            true,
            true,
            { axialSubdivisions: 1, smoothProfile: true }
          ),
          hwMain
        );
        crown.rotation.x = -0.08;
        crown.castShadow = true;
        hwGrp.add(crown);

        const ribbon = new THREE.Mesh(
          new THREE.CylinderGeometry(envRx * 1.01, envRx * 1.05, r * 0.18, segs),
          hwTrim
        );
        ribbon.scale.set(1.0, 1, (envRz / envRx) * 1.04);
        ribbon.position.set(0, brimY + r * 0.14, 0.005);
        ribbon.rotation.x = -0.08;
        hwGrp.add(ribbon);
      } else if (acc.headwear === 'beret') {
        const beretGroup = new THREE.Group();
        const beretY = Math.max(cy + r * 0.78, hairEnv.topY - r * 0.2);
        beretGroup.position.set(r * 0.1, beretY, -r * 0.05);
        beretGroup.rotation.z = -0.22;
        beretGroup.rotation.x = -0.14;

        const bandR = envRx * 0.95;
        const band = new THREE.Mesh(new THREE.TorusGeometry(bandR, r * 0.075, 8, segs), hwTrim);
        band.rotation.x = Math.PI / 2;
        band.scale.set(1.0, envRz / envRx, 1.0);
        band.position.set(0, -r * 0.1, 0);
        beretGroup.add(band);

        const puff = new THREE.Mesh(
          createLoftGeometry(
            [
              { y: -r * 0.1, rx: envRx * 0.99, rz: envRz * 1.01 },
              { y: r * 0.16, rx: envRx * 1.32, rz: envRz * 1.3, xOffset: r * 0.11 },
              { y: r * 0.36, rx: envRx * 1.12, rz: envRz * 1.1, xOffset: r * 0.07 },
              { y: r * 0.45, rx: envRx * 0.38, rz: envRz * 0.38, xOffset: r * 0.03 },
            ],
            segs,
            true,
            true,
            { axialSubdivisions: 1, smoothProfile: true }
          ),
          hwMain
        );
        puff.castShadow = true;
        beretGroup.add(puff);

        const stem = new THREE.Mesh(new THREE.CapsuleGeometry(r * 0.038, r * 0.14, 4, 8), hwTrim);
        stem.position.set(r * 0.03, r * 0.5, 0);
        stem.rotation.z = -0.22;
        beretGroup.add(stem);

        hwGrp.add(beretGroup);
      } else if (acc.headwear === 'wizard_hat') {
        const brimY = Math.max(cy + r * 0.44, hairEnv.browClearY + r * 0.12);
        const brim = new THREE.Mesh(
          createLoftGeometry(
            [
              { y: brimY, rx: envRx * 1.88, rz: envRz * 1.9, pleats: 5, pleatAmp: 0.04 },
              { y: brimY + r * 0.1, rx: envRx * 1.08, rz: envRz * 1.1 },
            ],
            segs,
            true,
            true
          ),
          hwMain
        );
        brim.castShadow = true;
        hwGrp.add(brim);

        const cone = new THREE.Mesh(
          createLoftGeometry(
            [
              { y: brimY + r * 0.08, rx: envRx * 1.03, rz: envRz * 1.05, xOffset: 0, zOffset: 0 },
              { y: brimY + r * 0.68, rx: envRx * 0.7, rz: envRz * 0.72, xOffset: r * 0.08, zOffset: -r * 0.12 },
              { y: brimY + r * 1.32, rx: envRx * 0.35, rz: envRz * 0.37, xOffset: r * 0.24, zOffset: -r * 0.36 },
              { y: brimY + r * 1.8, rx: r * 0.07, rz: r * 0.07, xOffset: r * 0.48, zOffset: -r * 0.56 },
            ],
            segs,
            true,
            true,
            { axialSubdivisions: 1, smoothProfile: true }
          ),
          hwMain
        );
        cone.castShadow = true;
        hwGrp.add(cone);

        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(envRx * 0.95, envRx * 1.05, r * 0.22, segs),
          hwAccent
        );
        band.scale.set(1.0, 1, envRz / envRx);
        band.position.set(0, brimY + r * 0.22, 0);
        hwGrp.add(band);

        const buckle = new THREE.Mesh(createBeveledBox(r * 0.34, r * 0.28, r * 0.09, 0.01, style), goldMetalMat);
        buckle.position.set(0, brimY + r * 0.22, envRz * 1.04);
        hwGrp.add(buckle);
      } else if (acc.headwear === 'helmet') {
        const helmetRx = Math.max(r * 1.16 * fw, Math.abs(lm.leftTemple.position.x) + r * 0.16);
        const helmetRz = Math.max(r * 1.18, lm.foreheadCenter.position.z + r * 0.18);
        const shell = new THREE.Mesh(
          new THREE.SphereGeometry(1.0, segs, 12, 0, Math.PI * 2, 0, Math.PI * 0.66),
          hwMain
        );
        shell.scale.set(helmetRx, r * 1.2, helmetRz);
        shell.position.set(0, cy + r * 0.1, -r * 0.03);
        shell.castShadow = true;
        hwGrp.add(shell);

        const crest = new THREE.Mesh(createBeveledBox(r * 0.16, r * 0.42, helmetRz * 1.32, r * 0.04, style), hwAccent);
        crest.position.set(0, cy + r * 1.28, -r * 0.08);
        crest.castShadow = true;
        hwGrp.add(crest);

        if (helmetHasBuiltInVisor(acc.headwear)) {
          const visorMat = ctx.makeMat({ color: '#0F172A', isGlass: true, opacity: 0.78 }, config, wireframe);
          const visor = new THREE.Mesh(
            new THREE.CylinderGeometry(helmetRx * 0.99, helmetRx * 0.97, r * 0.42, segs, 1, true, -0.78, 1.56),
            visorMat
          );
          visor.scale.set(1.0, 1, helmetRz / helmetRx);
          visor.position.set(0, (lm.leftEye.position.y + lm.rightEye.position.y) * 0.5 + r * 0.02, 0.01);
          visor.userData.noOutline = true;
          hwGrp.add(visor);
        }
      } else if (acc.headwear === 'crown') {
        // Sits proudly atop the hair crown envelope (including curly_afro & pompadour!) without sinking inside!
        const crownRad = THREE.MathUtils.clamp(envRx * 0.72, r * 0.72, r * 0.9);
        const crownBaseY =
          config.hair.style === 'curly_afro'
            ? hairEnv.topY + r * 0.04
            : Math.max(lm.crownTop.position.y - r * 0.05, hairEnv.topY - r * 0.12);
        const crownGrp = new THREE.Group();
        crownGrp.position.set(0, crownBaseY, -r * 0.05);
        crownGrp.rotation.x = -0.09;

        const ring = new THREE.Mesh(
          new THREE.CylinderGeometry(crownRad * 1.06, crownRad * 0.98, r * 0.28, segs, 1, false),
          hwMain
        );
        ring.position.set(0, r * 0.14, 0);
        ring.castShadow = true;
        crownGrp.add(ring);

        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const pt = new THREE.Mesh(new THREE.ConeGeometry(r * 0.15, r * 0.34, 4), hwMain);
          pt.position.set(Math.sin(a) * crownRad * 0.95, r * 0.4, Math.cos(a) * crownRad * 0.95);
          pt.castShadow = true;
          crownGrp.add(pt);
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.082, 0), hwAccent);
          gem.position.set(Math.sin(a) * crownRad * 1.03, r * 0.16, Math.cos(a) * crownRad * 1.03);
          gem.userData.noOutline = true;
          crownGrp.add(gem);
        }
        hwGrp.add(crownGrp);
      } else if (acc.headwear === 'headband') {
        const isAfro = config.hair.style === 'curly_afro';
        if (isAfro) {
          // Wrap-around athletic/cloth headband hugging the forehead cleanly between brows and afro brim
          const bandRx = Math.max(
            r * 1.09 * fw,
            (Math.abs(lm.leftTemple.position.x) + Math.abs(lm.rightTemple.position.x)) * 0.56
          );
          const bandRz = Math.max(hairEnv.foreheadZ * 1.11, r * 1.06);
          const bandH = r * 0.145;
          const bandY = hairEnv.browClearY + r * 0.015;
          const wrapBand = new THREE.Mesh(
            createLoftGeometry(
              [
                { y: -bandH * 0.5, rx: bandRx * 0.99, rz: bandRz * 0.99 },
                { y: 0, rx: bandRx * 1.025, rz: bandRz * 1.035 },
                { y: bandH * 0.5, rx: bandRx * 1.01, rz: bandRz * 1.015 },
              ],
              segs,
              true,
              true,
              { axialSubdivisions: 1, smoothProfile: true }
            ),
            hwMain
          );
          wrapBand.position.set(0, bandY, 0);
          wrapBand.rotation.x = -0.05;
          wrapBand.castShadow = true;
          hwGrp.add(wrapBand);

          const knot = new THREE.Mesh(
            createBeveledBox(r * 0.24, r * 0.135, r * 0.075, r * 0.03, style),
            hwTrim
          );
          knot.position.set(0, bandY + r * 0.008, bandRz * 1.035);
          knot.rotation.x = -0.05;
          hwGrp.add(knot);
        } else {
          // Classic arched hairband tilted slightly forward so the crown and knot sit flush over the hair
          const bandR = Math.max(r * 0.9 * fw, envRx * 0.86);
          const band = new THREE.Mesh(
            new THREE.TorusGeometry(bandR, r * 0.09, 10, 22, Math.PI * 1.04),
            hwMain
          );
          const bandOriginY = cy + r * 0.14;
          const bandOriginZ = r * 0.04;
          const targetTopY = hairEnv.topY + r * 0.025;
          const bandHeightScale = Math.max(1.0, (targetTopY - bandOriginY) / bandR);
          const tiltX = 0.18;
          band.scale.set(1.0, bandHeightScale, 1.0);
          band.position.set(0, bandOriginY, bandOriginZ);
          band.rotation.z = -Math.PI * 0.02;
          band.rotation.x = tiltX;
          band.castShadow = true;
          hwGrp.add(band);

          const crownLocalY = bandR * bandHeightScale;
          const knot = new THREE.Mesh(createBeveledBox(r * 0.28, r * 0.13, r * 0.15, r * 0.038, style), hwTrim);
          knot.position.set(
            0,
            bandOriginY + crownLocalY * Math.cos(tiltX) + r * 0.02,
            bandOriginZ + crownLocalY * Math.sin(tiltX)
          );
          knot.rotation.x = tiltX;
          hwGrp.add(knot);
        }
      }

      ctx.addOutline(hwGrp, config);
      ctx.register(ctx.rig.head, hwGrp);
    }
}
