import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ModuleBuildContext } from './context';
import { getRadialSegments, createBeveledBox, createLoftGeometry, createLimbSegmentGeometry } from '../geometryHelpers';
import type { LoftRing } from '../geometryHelpers';
import { BONE_INDEX, createContinuousLegGeometry } from '../anatomy/skinWeights';
import { createFabricTexture } from '../textureGenerator';
import { applySkinWeights, createRigidSkinnedMesh } from '../riggedGeometry';
import { attachClothLegCollision, createClothCollisionState } from '../garments/clothCollision';
import { resolveSkirtLength } from '../garments/fitting';
import { applyBodyFit } from '../garments/bodyFit';
/** Pelvis cloth follows the thigh at its side walls, avoiding a floating hip shelf. */
function applyPelvisSkinning(geometry: THREE.BufferGeometry, hipY: number): void {
  applySkinWeights(geometry, (point) => {
    const side = point.x < 0 ? -1 : 1;
    const lower = 1 - THREE.MathUtils.smoothstep(point.y - hipY, -0.02, 0.13);
    const lateral = THREE.MathUtils.smoothstep(Math.abs(point.x), 0.02, 0.12);
    const leg = lower * lateral * 0.78;
    return {
      indices: [BONE_INDEX.hips, side > 0 ? BONE_INDEX.thighL : BONE_INDEX.thighR, 0, 0],
      weights: [1 - leg, leg, 0, 0],
    };
  });
}

export function buildBottom(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
    ctx.clear('bottom');
    const m = ctx.metrics;
    const style = config.artStyle;
    const poly = config.materials.polyDensity;
    const bot = config.bottom;

    const fabricTex = createFabricTexture({
      pattern: bot.pattern,
      primaryColor: bot.primaryColor,
      secondaryColor: bot.secondaryColor,
      accentColor: bot.primaryColor,
      artStyle: style,
      resolution: config.materials.textureResolution,
      filter: config.materials.textureFilter,
      seamDetail: config.materials.seamDetail,
      handPainted: config.materials.handPaintedShading,
    });

    const mainMat = ctx.makeMat(
      {
        color: bot.primaryColor,
        map: fabricTex,
        roughness: bot.materialRoughness,
        metalness: 0.03,
      },
      config,
      wireframe
    );

    const secMat = ctx.makeMat(
      {
        color: bot.secondaryColor,
        roughness: Math.min(1, bot.materialRoughness + 0.05),
        metalness: 0.04,
      },
      config,
      wireframe
    );

    const pad = 0.016 + bot.volume * 0.02;
    const topFitPad = 0.016 + config.top.fit * 0.02;
    const isSkirt =
      bot.style === 'skirt_short' || bot.style === 'skirt_long' || bot.style === 'dress_skirt';

    // Keep upper trouser waistband strictly inside untucked top lower wall (prevents pelvis poke-through on front belly!)
    const sharedPad = Math.min(pad, topFitPad);
    const pelvisGrp = new THREE.Group();
    const pelvisRings: LoftRing[] = isSkirt
      ? [
          { y: -0.092, rx: m.hipW * 0.84 + pad * 0.78, rz: m.torsoDepth * 0.84 + pad * 0.78, zOffset: -0.002, squareness: 0.14 },
          { y: -0.042, rx: m.hipW * 0.98 + pad * 0.92, rz: m.torsoDepth * 0.94 + pad * 0.9, zOffset: -0.002, squareness: 0.18 },
          { y: m.torsoHeight * 0.12, rx: m.hipW * 1.0 + pad * 0.92, rz: m.torsoDepth * 0.94 + pad * 0.9, zOffset: -0.002, squareness: 0.18 },
          { y: m.torsoHeight * 0.22, rx: THREE.MathUtils.lerp(m.hipW, m.waistW, 0.48) + pad * 0.86, rz: m.torsoDepth * 0.9 + pad * 0.82, zOffset: -0.002, squareness: 0.16 },
        ]
      : [
          { y: -0.095, rx: m.hipW * 0.78 + pad * 0.68, rz: m.torsoDepth * 0.82 + pad * 0.68, zOffset: -0.003, squareness: 0.14 },
          { y: -0.038, rx: m.hipW * 0.95 + pad * 0.78, rz: m.torsoDepth * 0.9 + pad * 0.74, zOffset: -0.004, squareness: 0.18 },
          { y: m.torsoHeight * 0.02, rx: m.hipW * 0.93 + sharedPad * 0.32, rz: m.torsoDepth * 0.84 + sharedPad * 0.28, zOffset: -0.004, squareness: 0.16 },
          { y: m.torsoHeight * 0.14, rx: Math.min(m.hipW, m.waistW) * 0.92, rz: m.torsoDepth * 0.78, zOffset: -0.004, squareness: 0.14 },
        ];
    const pelvisGeo =
      getStyleRules(style).blocky
        ? new THREE.BoxGeometry((m.hipW + pad) * 2.04, m.torsoHeight * 0.28, (m.torsoDepth + pad) * 2.02)
        : createLoftGeometry(pelvisRings, getRadialSegments(style, poly, 16), true, true, {
            axialSubdivisions: 1,
            smoothProfile: true,
            smoothUvSeam: true,
          });
    if (getStyleRules(style).blocky) pelvisGeo.translate(0, m.torsoHeight * 0.08, 0);
    const pelvisMesh = new THREE.Mesh(pelvisGeo, mainMat);
    pelvisMesh.name = 'Bottom_Pelvis';
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    pelvisGrp.add(pelvisMesh);

    // Waistband: gives trousers and skirts a garment-specific waistline instead
    // of a generic loft cylinder ending at the hips.
    const waistSegs = getRadialSegments(style, poly, 16);
    const waistY = m.torsoHeight * 0.06;
    const waistR = (m.hipW + pad * 0.55) * 1.005;
    const waistD = (m.torsoDepth + pad * 0.5) * 1.005;
    const waistband = new THREE.Mesh(
      createLoftGeometry(
        [
          { y: waistY - 0.034, rx: waistR, rz: waistD, squareness: 0.16 },
          { y: waistY + 0.034, rx: waistR * 0.995, rz: waistD * 0.995, squareness: 0.16 },
        ],
        waistSegs,
        true,
        true
      ),
      secMat
    );
    waistband.name = 'Bottom_Waistband';
    waistband.castShadow = true;
    pelvisGrp.add(waistband);

    if (isSkirt) {
      const skirtLen = resolveSkirtLength(config, m);

      const flare = bot.style === 'skirt_long' ? 1.8 : bot.style === 'dress_skirt' ? 1.88 : 1.5;
      const segs = getStyleRules(style).blocky ? 4 : Math.max(24, getRadialSegments(style, poly, 24));
      const pleatCount = getStyleRules(style).blocky ? 0 : bot.style === 'skirt_short' ? 12 : 14;

      const skirtRings: LoftRing[] = [
        {
          y: -skirtLen,
          rx: (m.hipW + pad) * flare,
          rz: (m.torsoDepth + pad) * flare * 1.04,
          pleats: pleatCount,
          pleatAmp: 0.072,
          squareness: 0.06,
        },
        {
          y: -skirtLen * 0.56,
          rx: (m.hipW + pad) * THREE.MathUtils.lerp(1.06, flare, 0.6),
          rz: (m.torsoDepth + pad) * THREE.MathUtils.lerp(1.06, flare, 0.62),
          pleats: pleatCount,
          pleatAmp: 0.048,
          squareness: 0.08,
        },
        {
          y: -skirtLen * 0.16,
          rx: (m.hipW + pad) * 1.07,
          rz: (m.torsoDepth + pad) * 1.05,
          pleats: pleatCount,
          pleatAmp: 0.022,
          squareness: 0.12,
        },
        {
          y: m.torsoHeight * 0.24,
          rx: THREE.MathUtils.lerp(m.hipW, m.waistW, 0.48) + pad,
          rz: m.torsoDepth * 0.94 + pad,
          squareness: 0.14,
        },
      ];
      const skirtGeo = createLoftGeometry(skirtRings, segs, false, true, {
        axialSubdivisions: getStyleRules(style).blocky ? 0 : 2,
        smoothProfile: true,
      });
      const skirtMat = ctx.makeMat(
        {
          color: bot.primaryColor,
          map: fabricTex,
          roughness: bot.materialRoughness,
          side: THREE.DoubleSide,
        },
        config,
        wireframe
      );
      skirtGeo.translate(0, m.hipY, 0);
      applySkinWeights(skirtGeo, (point) => {
        const y = point.y - m.hipY;
        const waistY = m.torsoHeight * 0.24;
        const t = THREE.MathUtils.clamp((waistY - y) / Math.max(0.01, waistY + skirtLen), 0, 1);
        const side = point.x < 0 ? -1 : 1;
        const angle = Math.atan2(point.x, point.z);
        const sideWeight = Math.pow(Math.abs(Math.sin(angle)), 2);
        // The whole hem opens with the advancing leg, including front/back
        // panels. Pure side weights leave the front cloth hanging through the shin.
        const thigh = THREE.MathUtils.smoothstep(t, 0.12, 0.86) * (0.12 + sideWeight * 0.38);
        const shin = THREE.MathUtils.smoothstep(t, 0.55, 1) * 0.04;
        return {
          indices: [BONE_INDEX.hips, side > 0 ? BONE_INDEX.thighL : BONE_INDEX.thighR, side > 0 ? BONE_INDEX.shinL : BONE_INDEX.shinR, 0],
          weights: [1 - thigh - shin, thigh, shin, 0],
        };
      });
      const skirtCollision = createClothCollisionState();
      attachClothLegCollision(skirtMat, skirtCollision, m.hipY);
      const skirt = new THREE.SkinnedMesh(skirtGeo, skirtMat);
      skirt.name = 'Skirt_Skinned';
      skirt.frustumCulled = false;
      skirt.bind(ctx.rig.skeleton, new THREE.Matrix4());
      skirt.castShadow = true;
      skirt.receiveShadow = true;
      pelvisGrp.add(skirt);

      if (!getStyleRules(style).blocky) {
        const trimGeo = createLoftGeometry(
          [
            {
              y: -skirtLen + 0.01,
              rx: (m.hipW + pad) * flare * 1.008,
              rz: (m.torsoDepth + pad) * flare * 1.048,
              pleats: pleatCount,
              pleatAmp: 0.072,
            },
            {
              y: -skirtLen + 0.038,
              rx: (m.hipW + pad) * flare * 0.992,
              rz: (m.torsoDepth + pad) * flare * 1.032,
              pleats: pleatCount,
              pleatAmp: 0.048,
            },
          ],
          segs,
          false,
          false
        );
        trimGeo.translate(0, m.hipY, 0);
        const trimMat = secMat.clone();
        attachClothLegCollision(trimMat, skirtCollision, m.hipY);
        const trim = new THREE.SkinnedMesh(trimGeo, trimMat);
        // The trim has its own two rings; interpolate hem weights by its local height.
        applySkinWeights(trimGeo, (point) => {
          const y = point.y - m.hipY;
          const waistY = m.torsoHeight * 0.24;
          const t = THREE.MathUtils.clamp((waistY - y) / Math.max(0.01, waistY + skirtLen), 0, 1);
          const side = point.x < 0 ? -1 : 1;
          const angle = Math.atan2(point.x, point.z);
          const sideWeight = Math.pow(Math.abs(Math.sin(angle)), 2);
          const thigh = THREE.MathUtils.smoothstep(t, 0.12, 0.86) * (0.12 + sideWeight * 0.38);
          const shin = THREE.MathUtils.smoothstep(t, 0.55, 1) * 0.04;
          return { indices: [BONE_INDEX.hips, side > 0 ? BONE_INDEX.thighL : BONE_INDEX.thighR, side > 0 ? BONE_INDEX.shinL : BONE_INDEX.shinR, 0], weights: [1 - thigh - shin, thigh, shin, 0] };
        });
        trim.frustumCulled = false;
        trim.bind(ctx.rig.skeleton, new THREE.Matrix4());
        pelvisGrp.add(trim);
      }

      const pelvisSkin = new THREE.Group();
      pelvisSkin.name = 'Bottom_Skinned';
      for (const child of [...pelvisGrp.children]) {
        if (child instanceof THREE.SkinnedMesh) {
          pelvisSkin.add(child);
        } else if (child instanceof THREE.Mesh) {
          child.updateMatrix();
          const geometry = child.geometry.clone();
          geometry.applyMatrix4(child.matrix);
          geometry.translate(0, m.hipY, 0);
          applyPelvisSkinning(geometry, m.hipY);
          const skinned = createRigidSkinnedMesh(geometry, child.material, ctx.rig, ctx.rig.root, BONE_INDEX.hips);
          child.geometry.dispose();
          skinned.name = child.name;
          skinned.name = child.name;
        skinned.castShadow = child.castShadow;
          pelvisSkin.add(skinned);
        }
      }
      ctx.addOutline(pelvisSkin, config);
      ctx.register('bottom', getStyleRules(style).blocky ? ctx.rig.hips : ctx.rig.root, getStyleRules(style).blocky ? pelvisGrp : pelvisSkin);
      return;
    }

    if (getStyleRules(style).blocky) {
      ctx.addOutline(pelvisGrp, config);
      ctx.register('bottom', ctx.rig.hips, pelvisGrp);
    } else {
      const pelvisSkin = new THREE.Group();
      pelvisSkin.name = 'Bottom_Skinned';
      for (const child of [...pelvisGrp.children]) {
        if (!(child instanceof THREE.Mesh)) continue;
        child.updateMatrix();
        const geometry = child.geometry.clone();
        geometry.applyMatrix4(child.matrix);
        geometry.translate(0, m.hipY, 0);
        applyPelvisSkinning(geometry, m.hipY);
        const skinned = createRigidSkinnedMesh(geometry, child.material, ctx.rig, ctx.rig.root, BONE_INDEX.hips);
        child.geometry.dispose();
        skinned.name = child.name;
        skinned.castShadow = child.castShadow;
        pelvisSkin.add(skinned);
      }
      applyBodyFit(pelvisSkin, m, { torso: true, legs: true });
      ctx.addOutline(pelvisSkin, config);
      ctx.register('bottom', ctx.rig.root, pelvisSkin);
    }

    // Fly placket and belt loops only make sense on trousers/overalls, not skirts.
    if (!isSkirt) {
      const flyHeight = m.torsoHeight * 0.15;
      const fly = new THREE.Mesh(
        createBeveledBox(0.014, flyHeight, 0.01, 0.002, style),
        secMat
      );
      fly.position.set(0, waistY - flyHeight * 0.5, m.torsoDepth + pad + 0.006);
      fly.userData.noOutline = true;
      pelvisGrp.add(fly);

      for (const angle of [-0.55, 0.55, -2.15, 2.15] as const) {
        const loop = new THREE.Mesh(
          createBeveledBox(0.02, 0.068, 0.014, 0.002, style),
          secMat
        );
        loop.position.set(
          Math.sin(angle) * waistR * 1.006,
          waistY,
          Math.cos(angle) * waistD * 1.006
        );
        loop.rotation.y = angle;
        loop.userData.noOutline = true;
        pelvisGrp.add(loop);
      }
    }

    const isShorts = bot.style === 'shorts';
    const isBaggy = bot.style === 'joggers' || bot.style === 'cargo_pants';
    const legPad = pad * (isBaggy ? 1.18 : 0.9);
    const kneeR = m.legRadius * (isShorts ? 1.0 : 0.92) + legPad * 0.95;

    for (const side of [-1, 1] as const) {
      const thighBone = side > 0 ? ctx.rig.thighL : ctx.rig.thighR;
      const shinBone = side > 0 ? ctx.rig.shinL : ctx.rig.shinR;

      if (!getStyleRules(style).blocky && !isShorts) {
        const shinFrac = Math.min(0.97, 0.92 * bot.length);
        const sLen = m.shinLen * shinFrac;
        const trouserGrp = new THREE.Group();
        const trouserGeo = createContinuousLegGeometry({
          style,
          polyDensity: poly,
          side,
          hipOffsetX: m.hipOffsetX,
          hipY: m.hipY,
          thighLen: m.thighLen,
          shinLen: m.shinLen,
          legRadius: m.legRadius,
          musculature: config.body.musculature,
          bodyFat: config.body.bodyFat,
          isTrouser: true,
          trouserPad: legPad,
          isBaggy,
          isJoggers: bot.style === 'joggers',
          shinFraction: shinFrac,
        });
        const trouserMesh = new THREE.SkinnedMesh(trouserGeo, mainMat);
        trouserMesh.name = side > 0 ? 'Trouser_L_Skinned' : 'Trouser_R_Skinned';
        trouserMesh.castShadow = true;
        trouserMesh.receiveShadow = true;
        trouserMesh.frustumCulled = false;
        trouserMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
        trouserGrp.add(trouserMesh);
        applyBodyFit(trouserGrp, m, { legs: true });
        ctx.addOutline(trouserGrp, config);
        ctx.register('bottom', ctx.rig.root, trouserGrp);

        if (bot.style === 'cargo_pants') {
          const cGrp = new THREE.Group();
          const cargo = new THREE.Mesh(
            createBeveledBox(0.03, 0.11, 0.088, 0.008, style),
            secMat
          );
          cargo.position.set(side * (m.legRadius + legPad + 0.01), -m.thighLen * 0.5, 0.008);
          cargo.castShadow = true;
          cGrp.add(cargo);
          ctx.addOutline(cGrp, config);
          ctx.register('bottom', thighBone, cGrp);
        }

        if (bot.cuffDetail) {
          const cuffGrp = new THREE.Group();
          const cuffR = m.legRadius * (bot.style === 'joggers' ? 0.7 : 0.78) + legPad * (bot.style === 'joggers' ? 0.6 : 0.68);
          const cuff = new THREE.Mesh(new THREE.TorusGeometry(cuffR, 0.013, 8, 16), secMat);
          cuff.rotation.x = Math.PI / 2;
          cuff.position.set(0, -sLen + 0.008, 0);
          cuffGrp.add(cuff);
          ctx.addOutline(cuffGrp, config);
          ctx.register('bottom', shinBone, cuffGrp);
        }
      } else {
        const tGrp = new THREE.Group();
        const tLen = isShorts ? m.thighLen * (0.64 * bot.length) : m.thighLen * 1.01;
        const tGeo = createLimbSegmentGeometry({
          style,
          polyDensity: poly,
          length: tLen,
          topRadius: m.legRadius * 1.12 + legPad,
          midRadius: m.legRadius * (isBaggy ? 1.08 : 1.02) + legPad,
          bottomRadius: kneeR,
          muscleProfile: 'thigh',
          capTopHemisphere: true,
          capBottomHemisphere: !isShorts,
        });
        const tMesh = new THREE.Mesh(tGeo, mainMat);
        tMesh.castShadow = true;
        tMesh.receiveShadow = true;
        tGrp.add(tMesh);

        if (bot.style === 'cargo_pants') {
          const cargo = new THREE.Mesh(
            createBeveledBox(0.03, 0.11, 0.088, getStyleRules(style).blocky ? 0 : 0.008, style),
            secMat
          );
          cargo.position.set(side * (m.legRadius + legPad + 0.01), -m.thighLen * 0.5, 0.008);
          cargo.castShadow = true;
          tGrp.add(cargo);
        }

        ctx.addOutline(tGrp, config);
        ctx.register('bottom', thighBone, tGrp);

        if (!isShorts) {
          const sGrp = new THREE.Group();
          const sLen = m.shinLen * Math.min(0.97, 0.92 * bot.length);
          const sGeo = createLimbSegmentGeometry({
            style,
            polyDensity: poly,
            length: sLen,
            topRadius: kneeR * 0.992,
            midRadius: m.legRadius * (isBaggy ? 0.95 : 0.87) + legPad * 0.85,
            bottomRadius: m.legRadius * (bot.style === 'joggers' ? 0.72 : 0.8) + legPad * 0.68,
            muscleProfile: 'shin',
            capTopHemisphere: true,
            capBottomHemisphere: false,
          });
          const sMesh = new THREE.Mesh(sGeo, mainMat);
          sMesh.castShadow = true;
          sMesh.receiveShadow = true;
          sGrp.add(sMesh);

          if (bot.cuffDetail && !getStyleRules(style).blocky) {
            const cuffR = m.legRadius * (bot.style === 'joggers' ? 0.72 : 0.82) + legPad * 0.68;
            const cuff = new THREE.Mesh(new THREE.TorusGeometry(cuffR, 0.013, 8, 16), secMat);
            cuff.rotation.x = Math.PI / 2;
            cuff.position.set(0, -sLen + 0.008, 0);
            sGrp.add(cuff);
          }

          ctx.addOutline(sGrp, config);
          ctx.register('bottom', shinBone, sGrp);
        }
      }
    }
}
