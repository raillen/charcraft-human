import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ModuleBuildContext } from './context';
import { getRadialSegments, createBeveledBox, createLoftGeometry, createLimbSegmentGeometry, createTorsoGeometry, createHairLockGeometry } from '../geometryHelpers';
import { createContinuousArmGeometry, applyLimbSkinWeights, BONE_INDEX } from '../anatomy/skinWeights';
import { applyTorsoSkinning, skinRigidGroup } from '../riggedGeometry';
import { attachClothLegCollision, createClothCollisionState } from '../garments/clothCollision';
import { captureSecondaryMotion } from '../secondaryMotion';
import { resolveTopSilhouette, openFrontTorso } from '../garments/fitting';
import { applyBodyFit } from '../garments/bodyFit';
import { createFabricTexture, createClothBumpTexture } from '../textureGenerator';
/** Shoulder yoke follows chest at its root and arm below the deltoid. */
function applySleeveShoulderBlend(
  geometry: THREE.BufferGeometry,
  metrics: ModuleBuildContext['metrics'],
  side: -1 | 1
): void {
  const upper = side > 0 ? BONE_INDEX.upperArmL : BONE_INDEX.upperArmR;
  const lower = side > 0 ? BONE_INDEX.forearmL : BONE_INDEX.forearmR;
  applyLimbSkinWeights(geometry, {
    jointY: metrics.shoulderY - metrics.upperArmLen,
    jointBlendHalf: 0.055,
    upperBoneIdx: upper,
    lowerBoneIdx: lower,
    socketBoneIdx: BONE_INDEX.chest,
    socketY: metrics.shoulderY + metrics.armRadius * 0.7,
    socketBlendSpan: metrics.armRadius * 1.25,
    socketMaxWeight: 0.7,
  });
}

export function buildTop(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
    ctx.clear('top');
    const m = ctx.metrics;
    const style = config.artStyle;
    const poly = config.materials.polyDensity;
    const top = config.top;
    const neckR = m.neckRadius;

    const clothTex = createFabricTexture({
      pattern: top.pattern,
      primaryColor: top.primaryColor,
      secondaryColor: top.secondaryColor,
      accentColor: top.accentColor,
      artStyle: style,
      resolution: config.materials.textureResolution,
      filter: config.materials.textureFilter,
      seamDetail: config.materials.seamDetail,
      handPainted: config.materials.handPaintedShading,
    });
    const bumpTex =
      config.materials.clothDetailStrength > 0.1 && !getStyleRules(style).blocky
        ? createClothBumpTexture(top.pattern)
        : null;

    const mainMat = ctx.makeMat(
      {
        color: top.primaryColor,
        map: clothTex,
        bumpMap: bumpTex,
        bumpScale: 0.012 * config.materials.clothDetailStrength,
        roughness: top.materialRoughness,
        metalness: top.style === 'armor_chest' ? Math.max(0.55, top.materialMetalness) : top.materialMetalness,
      },
      config,
      wireframe
    );

    const secMat = ctx.makeMat(
      {
        color: top.secondaryColor,
        roughness: Math.min(1, top.materialRoughness + 0.06),
        metalness: 0.04,
      },
      config,
      wireframe
    );

    const accentMat = ctx.makeMat(
      {
        color: top.accentColor,
        roughness: top.style === 'armor_chest' ? 0.26 : 0.56,
        metalness: top.style === 'armor_chest' ? 0.78 : 0.22,
      },
      config,
      wireframe
    );

    const fitPad = 0.016 + top.fit * 0.02;
    const silhouette = resolveTopSilhouette(config, m);
    const isOpenFront = top.style === 'jacket' || top.style === 'coat' || top.style === 'vest';
    const isLong = top.style === 'coat' || top.style === 'tunic';
    const isSkirtBottom =
      config.bottom.style === 'skirt_short' ||
      config.bottom.style === 'skirt_long' ||
      config.bottom.style === 'dress_skirt';

    const torsoClothGrp = new THREE.Group();
    torsoClothGrp.name = 'Top_Torso';

    const outerGeo = createTorsoGeometry({
      style,
      polyDensity: poly,
      height: m.torsoHeight,
      chestW: m.chestW + silhouette.chest,
      waistW: m.waistW + silhouette.waist,
      hipW: m.hipW + silhouette.hip,
      depth: m.torsoDepth + silhouette.depth,
      neckRadius: neckR,
      musculature: config.body.musculature * (1 - top.fit * 0.5),
      bodyFat: config.body.bodyFat,
      torsoShape: config.body.torsoShape,
      gender: config.body.gender,
      isClothing: true,
      sleeveless: top.style === 'tank' || top.style === 'vest',
      // When paired with a skirt, keep tunic neatly tucked at waist so it flows smoothly into sash & skirt!
      hemFlare: isLong ? (isSkirtBottom ? 0.01 : silhouette.hemFlare) : silhouette.hemFlare,
      bottomExtend: isLong
        ? isSkirtBottom
          ? 0.01
          : silhouette.bottomExtend
        : isSkirtBottom
          ? 0
          : silhouette.bottomExtend,
    });

    // Open-front garments get a real cut through the shell instead of a closed
    // loft with a lapel overlay.
    let outerMeshGeo = outerGeo;
    if (isOpenFront && !getStyleRules(style).blocky) {
      const openingScale =
        top.style === 'coat' ? 0.16 : top.style === 'vest' ? 0.11 : 0.14;
      const opened = openFrontTorso(outerGeo, {
        height: m.torsoHeight,
        chestW: m.chestW,
        openingScale,
        neckY: m.torsoHeight * 1.012,
      });
      if (opened !== outerGeo) {
        outerGeo.dispose();
        outerMeshGeo = opened;
      }
      // The inside of the open shell must read as fabric, not a disappearing backface.
      mainMat.side = THREE.DoubleSide;
    }

    const outerMat = isLong && !getStyleRules(style).blocky ? mainMat.clone() : mainMat;
    if (isLong && !getStyleRules(style).blocky) {
      attachClothLegCollision(outerMat, createClothCollisionState(), m.hipY);
    }
    const outerMesh = new THREE.Mesh(outerMeshGeo, outerMat);
    outerMesh.name = 'Top_OuterTorso';
    if (isLong && !getStyleRules(style).blocky) {
      outerMesh.userData.secondaryFlex = 0.55;
      outerMesh.userData.secondaryPivotY = m.hipY + m.torsoHeight * 0.45;
      outerMesh.userData.secondaryLength = m.torsoHeight * 0.55 + silhouette.bottomExtend;
      outerMesh.userData.secondaryMinY = m.hipY - silhouette.bottomExtend;
    }
    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;
    torsoClothGrp.add(outerMesh);

    // Subtle ribbed hem welt on casual tops (hoodies, sweaters, jackets, jerseys)
    if (!isLong && !isSkirtBottom && !isOpenFront && !getStyleRules(style).blocky) {
      const hemR = createLoftGeometry(
        [
          { y: -0.022, rx: m.hipW + fitPad + 0.011, rz: m.torsoDepth + fitPad + 0.006, squareness: 0.18 },
          { y: 0.032, rx: m.hipW + fitPad + 0.012, rz: m.torsoDepth + fitPad + 0.008, squareness: 0.18 },
        ],
        getRadialSegments(style, poly, 16),
        true,
        true
      );
      const hemMat = top.style === 'hoodie' || top.style === 'sweater' || top.style === 'sport_jersey' ? secMat : mainMat;
      const hem = new THREE.Mesh(hemR, hemMat);
      hem.castShadow = true;
      torsoClothGrp.add(hem);
    }

    // Tailored open-front jacket / coat / vest: clean waist-tucked shirt placket + crisp lapels!
    if (isOpenFront) {
      const bustClear = config.body.gender === 'feminine' ? m.torsoDepth * 0.15 : config.body.musculature * 0.02;
      const zChest = m.torsoDepth + fitPad + 0.008;
      const shirtBottomY = isSkirtBottom ? m.torsoHeight * 0.18 : m.torsoHeight * 0.04;
      const innerShirt = new THREE.Mesh(
        createLoftGeometry(
          [
            { y: shirtBottomY, rx: m.chestW * 0.22, rz: 0.016, zOffset: zChest - 0.006, squareness: 0.35 },
            { y: m.torsoHeight * 0.44, rx: m.chestW * 0.19, rz: 0.018, zOffset: zChest - 0.004, squareness: 0.35 },
            { y: m.torsoHeight * 0.72, rx: m.chestW * 0.22, rz: 0.02, zOffset: zChest + 0.006 + bustClear * 0.65, squareness: 0.35 },
            { y: m.torsoHeight * 0.92, rx: m.chestW * 0.22, rz: 0.016, zOffset: zChest - 0.014, squareness: 0.3 },
          ],
          10,
          true,
          true
        ),
        secMat
      );
      innerShirt.userData.noOutline = true;
      torsoClothGrp.add(innerShirt);

      for (const side of [-1, 1] as const) {
        const trim = new THREE.Mesh(
          createHairLockGeometry(
            [
              new THREE.Vector3(side * m.chestW * 0.22, m.torsoHeight * 0.92, zChest - 0.004),
              new THREE.Vector3(side * m.chestW * 0.23, m.torsoHeight * 0.72, zChest + 0.018 + bustClear * 0.75),
              new THREE.Vector3(side * m.chestW * 0.2, m.torsoHeight * 0.42, zChest + 0.008),
              new THREE.Vector3(side * m.chestW * 0.22, isLong && !isSkirtBottom ? -0.04 : shirtBottomY, zChest + 0.004),
            ],
            0.015,
            0.013,
            style,
            poly,
            0.55
          ),
          top.style === 'jacket' ? mainMat : accentMat
        );
        trim.userData.noOutline = true;
        torsoClothGrp.add(trim);
      }

      const btnCount = isLong ? 3 : 2;
      for (let b = 0; b < btnCount; b++) {
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 10), accentMat);
        btn.rotation.x = Math.PI / 2;
        btn.position.set(m.chestW * 0.24, m.torsoHeight * (0.3 + b * 0.18), zChest + 0.018 + bustClear * 0.35);
        btn.userData.noOutline = true;
        torsoClothGrp.add(btn);
      }
    }

    // Overall bib & shoulder straps (crisp orthogonal bars in Voxel mode, contoured straps in HQ!)
    if (top.style === 'overall_top') {
      const zFront = (getStyleRules(style).blocky ? (m.torsoDepth + fitPad) * 0.96 : m.torsoDepth + fitPad) + 0.014;
      for (const side of [-1, 1] as const) {
        if (getStyleRules(style).blocky) {
          const strapW = 0.046;
          const strapT = 0.022;
          const sx = side * m.chestW * 0.48;
          const frontBar = new THREE.Mesh(new THREE.BoxGeometry(strapW, m.torsoHeight * 0.42, strapT), secMat);
          frontBar.position.set(sx, m.torsoHeight * 0.79, zFront);
          torsoClothGrp.add(frontBar);

          const topBar = new THREE.Mesh(new THREE.BoxGeometry(strapW, strapT, zFront * 2 + strapT), secMat);
          topBar.position.set(sx, m.torsoHeight + 0.008, 0);
          torsoClothGrp.add(topBar);

          const backBar = new THREE.Mesh(new THREE.BoxGeometry(strapW, m.torsoHeight * 0.56, strapT), secMat);
          backBar.position.set(sx, m.torsoHeight * 0.72, -zFront);
          torsoClothGrp.add(backBar);
        } else {
          const strap = new THREE.Mesh(
            createHairLockGeometry(
              [
                new THREE.Vector3(side * m.chestW * 0.42, m.torsoHeight * 0.62, zFront + 0.006),
                new THREE.Vector3(side * m.chestW * 0.44, m.torsoHeight * 0.99, 0.01),
                new THREE.Vector3(side * m.chestW * 0.4, m.torsoHeight * 0.54, -zFront - 0.002),
              ],
              0.025,
              0.023,
              style,
              poly,
              0.32
            ),
            secMat
          );
          torsoClothGrp.add(strap);
        }

        const clasp = new THREE.Mesh(createBeveledBox(0.032, 0.026, 0.016, 0.004, style), accentMat);
        clasp.position.set(side * m.chestW * (getStyleRules(style).blocky ? 0.48 : 0.42), m.torsoHeight * 0.62, zFront + 0.014);
        clasp.userData.noOutline = true;
        torsoClothGrp.add(clasp);
      }
      const bib = new THREE.Mesh(
        createBeveledBox(m.chestW * 1.02, m.torsoHeight * 0.36, 0.024, 0.007, style),
        secMat
      );
      bib.position.set(0, m.torsoHeight * 0.46, zFront + 0.004);
      torsoClothGrp.add(bib);
    }

    // Sculpted Fantasy Cuirass Breastplate
    if (top.style === 'armor_chest') {
      const zFront = m.torsoDepth + fitPad + 0.014;
      const plateGeo = createLoftGeometry(
        [
          { y: m.torsoHeight * 0.34, rx: m.waistW * 0.85, rz: 0.045, zOffset: zFront - 0.01, squareness: 0.42 },
          { y: m.torsoHeight * 0.68, rx: m.chestW * 0.95, rz: 0.065, zOffset: zFront + 0.004, squareness: 0.48 },
          { y: m.torsoHeight * 0.9, rx: m.chestW * 0.72, rz: 0.04, zOffset: zFront - 0.02, squareness: 0.35 },
        ],
        12,
        true,
        true
      );
      const plate = new THREE.Mesh(plateGeo, accentMat);
      plate.castShadow = true;
      torsoClothGrp.add(plate);

      const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), secMat);
      emblem.scale.set(1, 1.35, 0.45);
      emblem.position.set(0, m.torsoHeight * 0.68, zFront + 0.052);
      emblem.userData.noOutline = true;
      torsoClothGrp.add(emblem);
    }

    // Hoodie draped hood, drawstrings & kangaroo pouch
    if (top.style === 'hoodie') {
      const hoodRing = new THREE.Mesh(new THREE.TorusGeometry(neckR * 1.48, 0.044, 10, 18), mainMat);
      hoodRing.rotation.x = Math.PI / 2 + 0.34;
      hoodRing.scale.set(1.14, 1.24, 0.95);
      hoodRing.position.set(0, m.torsoHeight * 0.97, -0.026);
      hoodRing.castShadow = true;
      torsoClothGrp.add(hoodRing);

      const hoodDrape = new THREE.Mesh(
        createLoftGeometry(
          [
            { y: m.torsoHeight * 0.78, rx: m.chestW * 0.56, rz: 0.072, zOffset: -m.torsoDepth - fitPad - 0.032, squareness: 0.24 },
            { y: m.torsoHeight * 0.96, rx: m.chestW * 0.62, rz: 0.088, zOffset: -m.torsoDepth - fitPad - 0.026, squareness: 0.2 },
          ],
          12,
          true,
          true
        ),
        mainMat
      );
      hoodDrape.castShadow = true;
      torsoClothGrp.add(hoodDrape);

      for (const side of [-1, 1] as const) {
        const cord = new THREE.Mesh(
          createHairLockGeometry(
            [
              new THREE.Vector3(side * 0.035, m.torsoHeight * 0.94, m.torsoDepth + fitPad - 0.008),
              new THREE.Vector3(side * 0.042, m.torsoHeight * 0.76, m.torsoDepth + fitPad + 0.022),
              new THREE.Vector3(side * 0.038, m.torsoHeight * 0.58, m.torsoDepth + fitPad + 0.018),
            ],
            0.008,
            0.0065,
            style,
            poly,
            0.9
          ),
          accentMat
        );
        cord.userData.noOutline = true;
        torsoClothGrp.add(cord);
      }

      const pocket = new THREE.Mesh(
        createBeveledBox(m.waistW * 1.3, m.torsoHeight * 0.23, 0.032, getStyleRules(style).blocky ? 0 : 0.014, style),
        secMat
      );
      pocket.position.set(0, m.torsoHeight * 0.21, m.torsoDepth + fitPad + 0.006);
      torsoClothGrp.add(pocket);
    }

    if (top.style === 'sport_jersey') {
      const band = new THREE.Mesh(
        createLoftGeometry(
          [
            { y: m.torsoHeight * 0.56, rx: m.chestW + fitPad + 0.006, rz: m.torsoDepth + fitPad + 0.016, squareness: 0.22 },
            { y: m.torsoHeight * 0.7, rx: m.chestW + fitPad + 0.008, rz: m.torsoDepth + fitPad + 0.018, squareness: 0.22 },
          ],
          getRadialSegments(style, poly, 16),
          false,
          false
        ),
        accentMat
      );
      torsoClothGrp.add(band);
    }

    if (top.collarDetail && top.style !== 'tank') {
      const collarR = neckR * 1.36;
      const collarMat = top.style === 'shirt' || top.style === 'sweater' ? secMat : accentMat;
      const tube = getStyleRules(style).blocky
        ? (top.style === 'sweater' ? 0.028 : 0.019)
        : (top.style === 'sweater' ? 0.014 : 0.008);
      const opening = !getStyleRules(style).blocky && isOpenFront ? Math.PI * 0.38 : 0;
      const collarGeometry = new THREE.TorusGeometry(
        collarR, tube, 8, getRadialSegments(style, poly, 16), Math.PI * 2 - opening
      );
      if (opening > 0) collarGeometry.rotateZ(Math.PI / 2 + opening / 2);
      const collar = new THREE.Mesh(collarGeometry, collarMat);
      collar.name = 'Top_Collar';
      collar.rotation.x = Math.PI / 2 + 0.14;
      collar.position.set(0, m.torsoHeight * 0.99, 0.004);
      torsoClothGrp.add(collar);

      if (top.style === 'shirt') {
        for (const side of [-1, 1] as const) {
          const wing = new THREE.Mesh(createBeveledBox(0.066, 0.04, 0.015, 0.004, style), secMat);
          wing.position.set(side * collarR * 0.6, m.torsoHeight * 0.96, collarR * 0.85);
          wing.rotation.z = side * 0.34;
          wing.rotation.y = side * 0.42;
          torsoClothGrp.add(wing);
        }
      }
    }

    if (top.pocketDetail && top.style !== 'hoodie' && top.style !== 'armor_chest') {
      const pkt = new THREE.Mesh(
        createBeveledBox(0.056, 0.06, 0.014, 0.004, style),
        accentMat
      );
      pkt.position.set(m.chestW * 0.44, m.torsoHeight * 0.68, m.torsoDepth + fitPad + 0.014);
      pkt.rotation.y = 0.24;
      pkt.userData.noOutline = true;
      torsoClothGrp.add(pkt);
    }

    if (getStyleRules(style).blocky) {
      ctx.addOutline(torsoClothGrp, config);
      ctx.register('top', ctx.rig.hips, torsoClothGrp);
    } else {
      // Every garment detail shares the torso's rest-space skinning. This keeps
      // collars, pockets, lapels and hems attached through spine/chest motion.
      const skinnedTorso = skinRigidGroup(torsoClothGrp, ctx.rig, BONE_INDEX.chest, ctx.rig.hips);
      for (const mesh of [...skinnedTorso.children]) {
        if (!(mesh instanceof THREE.SkinnedMesh)) continue;
        applyTorsoSkinning(mesh.geometry, m.hipY, m.torsoHeight);
      }
      // Adapt the garment to the actual body (any shape): project cloth outside the
      // torso + deltoids so skin never bleeds through, independent of body type.
      applyBodyFit(skinnedTorso, m, { torso: true, shoulders: true });
      ctx.addOutline(skinnedTorso, config);
      captureSecondaryMotion(skinnedTorso);
      ctx.register('top', ctx.rig.root, skinnedTorso);
    }

    // Sleek shoulder-blended sleeves (continuous SkinnedMesh for HQ long sleeves)
    const sleeveFactor = top.style === 'tank' || top.style === 'vest' ? 0 : top.sleeveLength;
    if (sleeveFactor > 0.05) {
      const sPad = 0.015 + top.fit * 0.014;
      for (const side of [-1, 1] as const) {
        const upperBone = side > 0 ? ctx.rig.upperArmL : ctx.rig.upperArmR;
        const foreBone = side > 0 ? ctx.rig.forearmL : ctx.rig.forearmR;

        if (!getStyleRules(style).blocky && sleeveFactor > 0.52) {
          const forearmFrac = Math.min(0.95, (sleeveFactor - 0.5) * 1.98);
          const fLen = m.forearmLen * forearmFrac;
          const sleeveGrp = new THREE.Group();
          const sleeveGeo = createContinuousArmGeometry({
            style,
            polyDensity: poly,
            side,
            shoulderX: m.shoulderX,
            shoulderY: m.shoulderY,
            upperArmLen: m.upperArmLen,
            forearmLen: m.forearmLen,
            armRadius: m.armRadius,
            musculature: config.body.musculature * (1 - top.fit * 0.35),
            bodyFat: config.body.bodyFat,
            isSleeve: true,
            sleevePad: sPad,
            forearmFraction: forearmFrac,
          });
          applySleeveShoulderBlend(sleeveGeo, m, side);
          const sleeveMesh = new THREE.SkinnedMesh(sleeveGeo, mainMat);
          sleeveMesh.name = side > 0 ? 'Sleeve_L_Skinned' : 'Sleeve_R_Skinned';
          sleeveMesh.castShadow = true;
          sleeveMesh.receiveShadow = true;
          sleeveMesh.frustumCulled = false;
          sleeveMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
          sleeveGrp.add(sleeveMesh);
          ctx.addOutline(sleeveGrp, config);
          ctx.register('top', ctx.rig.root, sleeveGrp);

          if (top.style === 'armor_chest') {
            const pGrp = new THREE.Group();
            const pGeo = new THREE.SphereGeometry(
              m.armRadius * 1.44 + sPad,
              12,
              8,
              0,
              Math.PI * 2,
              0,
              Math.PI * 0.56
            );
            pGeo.scale(1.1, 0.88, 1.04);
            const pauldron = new THREE.Mesh(pGeo, accentMat);
            pauldron.position.set(side * 0.012, 0.012, 0);
            pauldron.rotation.z = -side * 0.34;
            pauldron.castShadow = true;
            pGrp.add(pauldron);
            ctx.addOutline(pGrp, config);
            ctx.register('top', upperBone, pGrp);
          }

          const cuffGrp = new THREE.Group();
          const cuffBotR = m.armRadius * 0.76 + sPad * 0.68 + 0.005;
          const cuffTopR = m.armRadius * 0.8 + sPad * 0.72 + 0.006;
          const cuff = new THREE.Mesh(
            createLoftGeometry(
              [
                { y: -fLen - 0.005, rx: cuffBotR, rz: cuffBotR * 0.98 },
                { y: -fLen + 0.036, rx: cuffTopR, rz: cuffTopR * 0.98 },
              ],
              getRadialSegments(style, poly, 12),
              true,
              true
            ),
            secMat
          );
          cuff.castShadow = true;
          cuffGrp.add(cuff);
          ctx.addOutline(cuffGrp, config);
          ctx.register('top', foreBone, cuffGrp);
        } else {
          const uGrp = new THREE.Group();
          const uLen = m.upperArmLen * Math.min(1.01, sleeveFactor * 1.9);
          const elbowR = m.armRadius * 0.92 + sPad * 0.92;
          const uGeo = createContinuousArmGeometry({
            style,
            polyDensity: poly,
            side,
            shoulderX: m.shoulderX,
            shoulderY: m.shoulderY,
            upperArmLen: m.upperArmLen,
            forearmLen: m.forearmLen,
            armRadius: m.armRadius,
            musculature: config.body.musculature * (1 - top.fit * 0.35),
            bodyFat: config.body.bodyFat,
            isSleeve: true,
            sleevePad: sPad,
            forearmFraction: 0.001,
          });
          applySleeveShoulderBlend(uGeo, m, side);
          const uMesh = new THREE.SkinnedMesh(uGeo, mainMat);
          uMesh.frustumCulled = false;
          uMesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
          uMesh.castShadow = true;
          uMesh.receiveShadow = true;
          uGrp.add(uMesh);

          if (sleeveFactor <= 0.52 && !getStyleRules(style).blocky) {
            const sHemGeo = new THREE.TorusGeometry(elbowR, 0.01, 6, 14);
            sHemGeo.rotateX(Math.PI / 2);
            sHemGeo.translate(side * m.shoulderX, m.shoulderY - uLen + 0.004, 0);
            const sHem = new THREE.SkinnedMesh(
              sHemGeo,
              top.style === 'sport_jersey' ? accentMat : mainMat
            );
            applySleeveShoulderBlend(sHemGeo, m, side);
            sHem.frustumCulled = false;
            sHem.bind(ctx.rig.skeleton, new THREE.Matrix4());
            uGrp.add(sHem);
          }

          if (top.style === 'armor_chest') {
            const pGrp = new THREE.Group();
            const pGeo = new THREE.SphereGeometry(
              m.armRadius * 1.44 + sPad,
              12,
              8,
              0,
              Math.PI * 2,
              0,
              Math.PI * 0.56
            );
            pGeo.scale(1.1, 0.88, 1.04);
            const pauldron = new THREE.Mesh(pGeo, accentMat);
            pauldron.position.set(side * 0.012, 0.012, 0);
            pauldron.rotation.z = -side * 0.34;
            pauldron.castShadow = true;
            pGrp.add(pauldron);
            ctx.addOutline(pGrp, config);
            ctx.register('top', upperBone, pGrp);
          }

          ctx.addOutline(uGrp, config);
          ctx.register('top', getStyleRules(style).blocky ? upperBone : ctx.rig.root, uGrp);

          if (sleeveFactor > 0.52) {
            const fGrp = new THREE.Group();
            const fLen = m.forearmLen * Math.min(0.95, (sleeveFactor - 0.5) * 1.98);
            const fGeo = createLimbSegmentGeometry({
              style,
              polyDensity: poly,
              length: fLen,
              topRadius: elbowR * 0.992,
              midRadius: m.armRadius * 0.85 + sPad * 0.82,
              bottomRadius: m.armRadius * 0.74 + sPad * 0.66,
              muscleProfile: 'forearm',
              capTopHemisphere: true,
              capBottomHemisphere: false,
            });
            const fMesh = new THREE.Mesh(fGeo, mainMat);
            fMesh.castShadow = true;
            fMesh.receiveShadow = true;
            fGrp.add(fMesh);

            const cuff = new THREE.Mesh(
              createLoftGeometry(
                [
                  { y: -fLen - 0.004, rx: m.armRadius * 0.72 + sPad * 0.56, rz: m.armRadius * 0.72 + sPad * 0.56 },
                  { y: -fLen + 0.036, rx: m.armRadius * 0.77 + sPad * 0.66, rz: m.armRadius * 0.77 + sPad * 0.66 },
                ],
                getRadialSegments(style, poly, 12),
                true,
                true
              ),
              secMat
            );
            fGrp.add(cuff);

            ctx.addOutline(fGrp, config);
            ctx.register('top', foreBone, fGrp);
          }
        }
      }
    }
}
