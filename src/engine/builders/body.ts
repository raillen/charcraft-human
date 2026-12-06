import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ModuleBuildContext } from './context';
import { createLimbSegmentGeometry, createSculptedNeckGeometry, createTorsoGeometry, createHandGroup } from '../geometryHelpers';
import { createFingernails } from '../geometry/articulatedHand';
import { createBodySurface } from '../geometry/bodySurface';
import { isLegsCoveredByBottom, areHandsCoveredByGloves } from '../garments/coverage';

export function buildBody(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('body');
  const m = ctx.metrics;
  const style = config.artStyle;
  const poly = config.materials.polyDensity;
  const neckR = m.neckRadius;
  const hideLegs = isLegsCoveredByBottom(config);
  const hideHands = areHandsCoveredByGloves(config);

  const skinMat = ctx.makeMat(
    {
      color: config.body.skinColor,
      roughness: config.materials.skinRoughness,
      metalness: 0.02,
      isSkin: true,
    },
    config,
    wireframe
  );

  if (!getStyleRules(style).blocky) {
    const group = new THREE.Group();
    const mesh = new THREE.SkinnedMesh(createBodySurface(config, m, config.rig.showBaseMesh), skinMat);
    mesh.name = 'Body_Skinned';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
    group.add(mesh);
    if (!hideHands || config.rig.showBaseMesh) {
      const skin = new THREE.Color(config.body.skinColor).lerp(new THREE.Color('#f8d0c2'), 0.42);
      const nailMat = ctx.makeMat({ color: `#${skin.getHexString()}`, roughness: 0.41 }, config, wireframe);
      const nails = new THREE.SkinnedMesh(createFingernails(m), nailMat);
      nails.name = 'Fingernails_Skinned';
      nails.frustumCulled = false;
      nails.userData.noOutline = true;
      nails.bind(ctx.rig.skeleton, new THREE.Matrix4());
      group.add(nails);
    }
    ctx.addOutline(group, config);
    ctx.register('body', ctx.rig.root, group);
    return;
  }

  const torsoGroup = new THREE.Group();
  const torsoGeo = createTorsoGeometry({
    style,
    polyDensity: poly,
    height: m.torsoHeight,
    chestW: m.chestW,
    waistW: m.waistW,
    hipW: m.hipW,
    depth: m.torsoDepth,
    neckRadius: neckR,
    musculature: config.body.musculature,
    bodyFat: config.body.bodyFat,
    torsoShape: config.body.torsoShape,
    gender: config.body.gender,
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, skinMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoGroup.add(torsoMesh);
  ctx.addOutline(torsoGroup, config);
  ctx.register('body', ctx.rig.hips, torsoGroup);

  const neckGroup = new THREE.Group();
  const neckGeo = createSculptedNeckGeometry({
    style,
    polyDensity: poly,
    neckRadius: neckR,
    neckHeight: m.neckHeight,
  });
  const neckMesh = new THREE.Mesh(neckGeo, skinMat);
  neckMesh.castShadow = true;
  neckMesh.receiveShadow = true;
  neckGroup.add(neckMesh);
  ctx.addOutline(neckGroup, config);
  ctx.register('body', ctx.rig.neck, neckGroup);

  for (const side of [-1, 1] as const) {
    const upperBone = side > 0 ? ctx.rig.upperArmL : ctx.rig.upperArmR;
    const foreBone = side > 0 ? ctx.rig.forearmL : ctx.rig.forearmR;
    const handBone = side > 0 ? ctx.rig.handL : ctx.rig.handR;
    const wristR = m.armRadius * 0.62;

    const uGrp = new THREE.Group();
    const upperGeo = createLimbSegmentGeometry({
      style,
      polyDensity: poly,
      length: m.upperArmLen,
      topRadius: m.armRadius * (1.06 + config.body.musculature * 0.14),
      midRadius: m.armRadius * (0.98 + config.body.musculature * 0.12),
      bottomRadius: m.armRadius * 0.84,
      muscleProfile: 'upperArm',
      capTopHemisphere: true,
      capBottomHemisphere: true,
    });
    const uMesh = new THREE.Mesh(upperGeo, skinMat);
    uMesh.castShadow = true;
    uMesh.receiveShadow = true;
    uGrp.add(uMesh);
    ctx.addOutline(uGrp, config);
    ctx.register('body', upperBone, uGrp);

    const fGrp = new THREE.Group();
    const foreGeo = createLimbSegmentGeometry({
      style,
      polyDensity: poly,
      length: m.forearmLen,
      topRadius: m.armRadius * 0.85,
      midRadius: m.armRadius * 0.78,
      bottomRadius: wristR,
      muscleProfile: 'forearm',
      capTopHemisphere: true,
      capBottomHemisphere: true,
    });
    const fMesh = new THREE.Mesh(foreGeo, skinMat);
    fMesh.castShadow = true;
    fMesh.receiveShadow = true;
    fGrp.add(fMesh);
    ctx.addOutline(fGrp, config);
    ctx.register('body', foreBone, fGrp);

    if (!hideHands) {
      const hGrp = createHandGroup(m.handSize, wristR, side, style, skinMat);
      ctx.addOutline(hGrp, config, 0.75);
      ctx.register('body', handBone, hGrp);
    }
  }

  if (!hideLegs) {
    for (const side of [-1, 1] as const) {
      const thighBone = side > 0 ? ctx.rig.thighL : ctx.rig.thighR;
    const shinBone = side > 0 ? ctx.rig.shinL : ctx.rig.shinR;

      const tGrp = new THREE.Group();
      const thighGeo = createLimbSegmentGeometry({
        style,
        polyDensity: poly,
        length: m.thighLen,
        topRadius: m.legRadius * 1.14,
        midRadius: m.legRadius * 1.0,
        bottomRadius: m.legRadius * 0.8,
        muscleProfile: 'thigh',
        capTopHemisphere: true,
        capBottomHemisphere: true,
      });
      const tMesh = new THREE.Mesh(thighGeo, skinMat);
      tMesh.castShadow = true;
      tMesh.receiveShadow = true;
      tGrp.add(tMesh);
      ctx.addOutline(tGrp, config);
      ctx.register('body', thighBone, tGrp);

      const sGrp = new THREE.Group();
      const shinGeo = createLimbSegmentGeometry({
        style,
        polyDensity: poly,
        length: m.shinLen,
        topRadius: m.legRadius * 0.8,
        midRadius: m.legRadius * 0.82,
        bottomRadius: m.legRadius * 0.58,
        muscleProfile: 'shin',
        capTopHemisphere: true,
        capBottomHemisphere: true,
      });
      const sMesh = new THREE.Mesh(shinGeo, skinMat);
      sMesh.castShadow = true;
      sMesh.receiveShadow = true;
      sGrp.add(sMesh);
      ctx.addOutline(sGrp, config);
      ctx.register('body', shinBone, sGrp);
    }
  }
}
