import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { MPFB2_RULES } from '../../../core/styleRules';
import { computeBodyMetrics, BodyMetrics } from '../../anatomy/bodyMetrics';
import {
  FaceLandmarks,
  computeFaceLandmarks,
  resolveFaceRenderPlan,
  computeExpressionRigState,
} from '../../anatomy/landmarks';
import { SurfaceAnchor, createSurfaceFrameQuaternion } from '../../anatomy/faceSurface';
import { createLocalEyebrowGeometry } from '../../geometryHelpers';
import { shiftHex } from '../../colorUtils';
import { HumanoidRig, createHumanoidRig, resetRigToRestPose } from '../../rigSystem';
import { ModuleBuildContext } from '../../builders/context';
import {
  buildMhPackProxyBody,
  ensureMhPacksForConfig,
  filterBodyIndicesByDeletedVerts,
  getLoadedMhPackObj,
  getMhPackMeshMeta,
  resolveMhPackSkinTextures,
} from '../../mhpacks';
import { computeHiddenBodyQuads } from '../../mhpacks/builder';
import { Hm08BodySupport, StyleModule } from '../types';
import { getMpfb2BaseMesh, getMpfb2FullPositions, getMpfb2RigWeights, isMpfb2Ready } from './data';
import { ensureMpfb2AssetsForConfig } from './assetLoader';
import { getBakedMpfb2Body } from './morph';
import { getRigRoleNames, placeMpfb2Rig } from './rigAdapter';
import { accumulateCanonicalGlobalWeights, buildMpfb2SkinWeights } from './skinWeights';
import { getMpfb2SubdivisionData } from './subdivision';
import { createMpfb2SkinNormalTexture, createMpfb2SkinTexture } from './skinTexture';
import { prepareGeometryForGpuMorphs } from './gpuMorphTargets';
import { DEFAULT_CREATURE_PARAMS, isLevel2ContinuousBody } from '../../creature/creatureConfig';
import { buildCreatureEyePupil, buildCreatureHeadAttachments } from '../../creature/creatureAttachments';
import { hasSculptedBeastSnout } from '../../creature/creatureSnout';
import { computeLevel2WaistCutY } from '../../creature/creatureFaceSculpt';
import {
  buildCreatureLowerBodyAndTail,
  computeCreatureAnkleStumps,
  computeCreatureDeletedGlobalVerts,
} from '../../creature/creatureHybridBody';
import { filterCreatureCleanCutIndices } from '../../creature/creatureMeshWeld';
import { buildCreatureShellFurMesh } from '../../creature/shellFurSystem';
import { mpfb2BoneNamesForCanonical } from './skinWeights';

function makeAnchor(
  worldPt: [number, number, number],
  headOrigin: [number, number, number],
  refCenter: [number, number, number],
  fallbackNormal: [number, number, number],
  uv: [number, number] = [0.5, 0.5]
): SurfaceAnchor {
  const position = new THREE.Vector3(
    worldPt[0] - headOrigin[0],
    worldPt[1] - headOrigin[1],
    worldPt[2] - headOrigin[2]
  );
  const normal = new THREE.Vector3(
    worldPt[0] - refCenter[0],
    worldPt[1] - refCenter[1],
    worldPt[2] - refCenter[2]
  );
  if (normal.lengthSq() < 1e-8) {
    normal.set(fallbackNormal[0], fallbackNormal[1], fallbackNormal[2]);
  }
  normal.normalize();
  const tangent = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), normal);
  if (tangent.lengthSq() < 1e-6) tangent.set(1, 0, 0);
  else tangent.normalize();
  return {
    position,
    normal,
    tangent,
    uv: new THREE.Vector2(uv[0], uv[1]),
  };
}

/**
 * Returns cached canonical global & compact skin weights for the active MPFB2
 * rig preset and subdivision level without running L1 Catmull-Clark on the main thread.
 */
export function getMpfb2StaticSupportWeights(
  config: CharacterConfig,
  rig: HumanoidRig,
  subLevel: 0 | 1
): {
  boneNames: string[];
  globalCanonicalWeights: Array<Map<number, number>>;
  compactWeights: Array<Map<number, number>>;
} | null {
  if (!isMpfb2Ready(config.mpfb2.rigPreset)) return null;
  const base = getMpfb2BaseMesh();
  const weights = getMpfb2RigWeights(config.mpfb2.rigPreset);
  const boneNames = rig.skeleton.bones.map((b) => b.name);
  const globalCanonicalWeights = accumulateCanonicalGlobalWeights(
    config.mpfb2.rigPreset,
    base.totalGlobalVertices,
    weights,
    boneNames
  );
  const subData = subLevel === 1 ? getMpfb2SubdivisionData(base) : undefined;
  const skinAttrs = buildMpfb2SkinWeights(
    config.mpfb2.rigPreset,
    base.globalToCompact,
    base.positions.length / 3,
    base.compactQuads,
    weights,
    boneNames,
    base.renderToCompact,
    subData
  );
  return {
    boneNames,
    globalCanonicalWeights,
    compactWeights: skinAttrs.compactMaps ?? [],
  };
}

function buildMpfb2Hm08Support(
  config: CharacterConfig,
  rig: HumanoidRig
): Hm08BodySupport | null {
  if (!isMpfb2Ready(config.mpfb2.rigPreset)) return null;
  const baked = getBakedMpfb2Body(config);
  const base = getMpfb2BaseMesh();
  const subLevel: 0 | 1 = config.mpfb2.subdivisionLevel === 1 ? 1 : 0;
  const subData = subLevel === 1 ? getMpfb2SubdivisionData(base) : undefined;
  const staticWeights = getMpfb2StaticSupportWeights(config, rig, subLevel);
  if (!staticWeights) return null;
  const { boneNames, globalCanonicalWeights, compactWeights } = staticWeights;
  const compactVertCount = baked.compactPositions.length / 3;
  const compactToGlobal =
    subData && compactVertCount !== base.compactToGlobal.length
      ? (() => {
          const out = new Int32Array(compactVertCount);
          out.fill(-1);
          const nCopy = Math.min(compactVertCount, base.compactToGlobal.length);
          out.set(base.compactToGlobal.subarray(0, nCopy));
          return out;
        })()
      : base.compactToGlobal;
  const subdividedOriginalPositions =
    subLevel === 1 && compactVertCount >= base.compactToGlobal.length
      ? baked.compactPositions.subarray(0, base.compactToGlobal.length * 3)
      : undefined;
  return {
    fullPositions: baked.fullPositions,
    baseFullPositions: getMpfb2FullPositions(),
    globalToCompact: base.globalToCompact,
    globalCanonicalWeights,
    boneNames,
    bodySurface: {
      positions: baked.compactPositions,
      triangles: subData ? subData.compactIndices : base.compactIndices,
      compactWeights,
      compactToGlobal,
      subdivisionLevel: subLevel,
      subdividedOriginalPositions,
    },
  };
}

function buildBody(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('body');
  if (!isMpfb2Ready(config.mpfb2.rigPreset)) return;

  const baked = getBakedMpfb2Body(config);
  const base = getMpfb2BaseMesh();
  const weights = getMpfb2RigWeights(config.mpfb2.rigPreset);
  const skinTex = createMpfb2SkinTexture(config);

  if (
    config.mhpacks.enabled &&
    config.mhpacks.proxyId &&
    !config.rig.showBaseMesh &&
    !isLevel2ContinuousBody(config.creature)
  ) {
    const support = buildMpfb2Hm08Support(config, ctx.rig);
    if (support && buildMhPackProxyBody(ctx, support, skinTex)) return;
  }

  // Merge Level 1/2 creature lower-body occlusion mask (waist cut for naga/mermaid, ankle cut for hooves/paws)
  const cInf = (canonicals: string[]): Float32Array => {
    const out = new Float32Array(base.compactToGlobal.length);
    const names = new Set(canonicals.flatMap((c) => mpfb2BoneNamesForCanonical(config.mpfb2.rigPreset, c)));
    for (const [bone, pairs] of Object.entries(weights)) {
      if (!names.has(bone)) continue;
      for (const [gi, w] of pairs) {
        const ci = base.globalToCompact[gi];
        if (ci >= 0 && ci < out.length) out[ci] += w;
      }
    }
    return out;
  };
  const baseCompactForMask =
    baked.subdivisionLevel === 1
      ? baked.compactPositions.subarray(0, base.compactToGlobal.length * 3)
      : baked.compactPositions;
  const waistCutY = baked.waistRim?.waistCutY ?? computeLevel2WaistCutY(baked.hipY, baked.neckY);
  const footWeightsForMask = cInf(['Foot_L', 'Foot_R']);
  const ankleCutYOverride = baked.waistRim?.ankleCutY;
  const ankleStumps =
    baked.waistRim?.ankleRingL || baked.waistRim?.ankleRingR
      ? {
          L: baked.waistRim.ankleRingL
            ? {
                x: baked.waistRim.ankleRingL.cx,
                y: baked.waistRim.ankleRingL.cy,
                z: baked.waistRim.ankleRingL.cz,
                rx: baked.waistRim.ankleRingL.rx,
                rz: baked.waistRim.ankleRingL.rz,
              }
            : undefined,
          R: baked.waistRim.ankleRingR
            ? {
                x: baked.waistRim.ankleRingR.cx,
                y: baked.waistRim.ankleRingR.cy,
                z: baked.waistRim.ankleRingR.cz,
                rx: baked.waistRim.ankleRingR.rx,
                rz: baked.waistRim.ankleRingR.rz,
              }
            : undefined,
        }
      : computeCreatureAnkleStumps(
          baseCompactForMask,
          footWeightsForMask,
          baked.ankleY,
          config.creature,
          ankleCutYOverride
        );
  const creatureDeleted = computeCreatureDeletedGlobalVerts(
    baseCompactForMask,
    base.compactToGlobal,
    base.totalGlobalVertices,
    footWeightsForMask,
    cInf(['UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R', 'Hand_L', 'Hand_R']),
    waistCutY,
    baked.ankleY,
    config.creature,
    ankleCutYOverride
  );

  // First apply strict quad-level creature cut on L1 so zero orphan `(e, fc, e)` sub-triangles
  // ever survive below the ankle/waist cut, while preserving garment occlusion on remaining quads!
  let filteredIndices: Uint32Array;
  const quadCount = base.compactQuads.length / 4;
  if (baked.subdivisionLevel === 1 && baked.indices.length === quadCount * 24) {
    const garmentHidden = ctx.deletedGlobalVerts
      ? computeHiddenBodyQuads(base.compactQuads, base.compactToGlobal, ctx.deletedGlobalVerts, 1)
      : null;
    const maxG = creatureDeleted ? creatureDeleted.length : 0;
    const kept: number[] = [];
    for (let q = 0; q < quadCount; q++) {
      if (garmentHidden && garmentHidden[q]) continue;
      if (creatureDeleted) {
        const qb = q * 4;
        let hit = false;
        for (let k = 0; k < 4; k++) {
          const ci = base.compactQuads[qb + k];
          const gi = ci >= 0 && ci < base.compactToGlobal.length ? base.compactToGlobal[ci] : -1;
          if (gi >= 0 && gi < maxG && creatureDeleted[gi] === 1) {
            hit = true;
            break;
          }
        }
        if (hit) continue;
      }
      const ib = q * 24;
      for (let k = 0; k < 24; k++) {
        kept.push(baked.indices[ib + k]);
      }
    }
    filteredIndices = new Uint32Array(kept);
  } else {
    const garmentFiltered = filterBodyIndicesByDeletedVerts(
      baked.indices,
      baked.renderToCompact,
      base.compactToGlobal,
      ctx.deletedGlobalVerts,
      baked.subdivisionLevel,
      base.compactQuads
    );
    filteredIndices = filterCreatureCleanCutIndices(
      garmentFiltered,
      baked.renderToCompact,
      base.compactToGlobal,
      creatureDeleted,
      baked.subdivisionLevel,
      base.compactQuads
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(baked.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(baked.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(baked.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(filteredIndices, 1));

  ctx.rig.root.updateWorldMatrix(true, true);
  const boneNames = ctx.rig.skeleton.bones.map((b) => b.name);
  const subdivision = baked.subdivisionLevel === 1 ? getMpfb2SubdivisionData(base) : undefined;
  const { skinIndex, skinWeight } = buildMpfb2SkinWeights(
    config.mpfb2.rigPreset,
    base.globalToCompact,
    base.positions.length / 3,
    base.compactQuads,
    weights,
    boneNames,
    base.renderToCompact,
    subdivision
  );
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  prepareGeometryForGpuMorphs(geo);

  const packSkin = resolveMhPackSkinTextures(config);
  const skinMat = ctx.makeMat(
    {
      color: '#ffffff',
      map: packSkin?.map ?? skinTex,
      // Packs ship their own normal map; procedural skin gets a tiled pore map
      // so highlights break up instead of sliding over a vinyl-smooth surface.
      normalMap: packSkin?.normalMap ?? createMpfb2SkinNormalTexture(),
      normalScale: packSkin?.normalMap ? undefined : 0.14,
      roughness: packSkin?.roughness ?? config.materials.skinRoughness,
      metalness: 0.02,
      isSkin: true,
    },
    config,
    wireframe
  );
  const mesh = new THREE.SkinnedMesh(geo, skinMat);
  mesh.name = 'MPFB2_Body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
  const group = new THREE.Group();
  group.add(mesh);

  // Attach optimized WebGL2 single-draw-call shell fur pass (`fur-threejs` technique).
  // On L1 subdivision, build fur from the coarse L0 hm08 cage so WebGL2 stays ~3× faster (<200k tris)!
  if (!wireframe && config.creature && config.creature.skinPattern === 'fur') {
    let furSourceGeo: THREE.BufferGeometry = geo;
    let disposeFurSource = false;
    if (baked.subdivisionLevel === 1) {
      const l0GarmentFiltered = filterBodyIndicesByDeletedVerts(
        base.indices,
        base.renderToCompact,
        base.compactToGlobal,
        ctx.deletedGlobalVerts,
        0,
        base.compactQuads
      );
      const l0Filtered = filterCreatureCleanCutIndices(
        l0GarmentFiltered,
        base.renderToCompact,
        base.compactToGlobal,
        creatureDeleted
      );
      const rLen = base.renderToCompact.length;
      const l0Pos = new Float32Array(rLen * 3);
      for (let rv = 0; rv < rLen; rv++) {
        const ci = base.renderToCompact[rv];
        l0Pos[rv * 3] = baked.compactPositions[ci * 3];
        l0Pos[rv * 3 + 1] = baked.compactPositions[ci * 3 + 1];
        l0Pos[rv * 3 + 2] = baked.compactPositions[ci * 3 + 2];
      }
      const l0Skin = buildMpfb2SkinWeights(
        config.mpfb2.rigPreset,
        base.globalToCompact,
        base.positions.length / 3,
        base.compactQuads,
        weights,
        boneNames,
        base.renderToCompact,
        undefined
      );
      const l0Geo = new THREE.BufferGeometry();
      l0Geo.setAttribute('position', new THREE.BufferAttribute(l0Pos, 3));
      l0Geo.setAttribute('uv', new THREE.BufferAttribute(base.uvs, 2));
      l0Geo.setAttribute('skinIndex', new THREE.BufferAttribute(l0Skin.skinIndex, 4));
      l0Geo.setAttribute('skinWeight', new THREE.BufferAttribute(l0Skin.skinWeight, 4));
      l0Geo.setIndex(new THREE.BufferAttribute(l0Filtered, 1));
      l0Geo.computeVertexNormals();
      furSourceGeo = l0Geo;
      disposeFurSource = true;
    }

    const shellFurMesh = buildCreatureShellFurMesh({
      bodyGeometry: furSourceGeo,
      skeleton: ctx.rig.skeleton,
      hipY: baked.hipY,
      neckY: baked.neckY,
      ankleCutY: ankleCutYOverride,
      baseOffset: baked.subdivisionLevel === 1 ? 0.0042 : 0.0012,
      hasBottomGarment: Boolean(config.mhpacks.bottomId),
      creature: config.creature,
      skinColorHex: config.body.skinColor,
      polyDensity: config.materials.polyDensity,
    });
    if (disposeFurSource) furSourceGeo.dispose();
    if (shellFurMesh) {
      group.add(shellFurMesh);
    }
  }

  ctx.rig.creatureProfile = config.creature ?? DEFAULT_CREATURE_PARAMS;
  buildCreatureLowerBodyAndTail(
    ctx,
    group,
    waistCutY,
    baked.waistRim?.waistRimRx ?? baked.waistW,
    baked.waistRim?.waistRimRz ?? baked.torsoDepth * 0.85,
    baked.waistRim?.waistRimCenterX ?? 0,
    baked.waistRim?.waistRimCenterZ ?? 0,
    ankleStumps
  );

  ctx.addOutline(group, config);
  ctx.register('body', ctx.rig.root, group);
}

function buildHead(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('head');
  if (!isMpfb2Ready(config.mpfb2.rigPreset)) return;

  const baked = getBakedMpfb2Body(config);
  const roles = getRigRoleNames(config.mpfb2.rigPreset);
  const lm = ctx.landmarks;
  const renderPlan = resolveFaceRenderPlan(config);
  const exprState = computeExpressionRigState(config.eyes);
  const group = new THREE.Group();
  const headOrigin = baked.rigBones[roles.head]?.head ?? [0, baked.headBaseY, 0];

  const skinPlainMat = ctx.makeMat(
    { color: config.body.skinColor, roughness: config.materials.skinRoughness, metalness: 0.02, isSkin: true },
    config,
    wireframe
  );
  const lidSkinMat = ctx.makeMat(
    { color: shiftHex(config.body.skinColor, -0.04), roughness: config.materials.skinRoughness, metalness: 0.02, isSkin: true },
    config,
    wireframe
  );
  const scleraMat = ctx.makeMat({ color: '#F7F8FA', roughness: 0.14, metalness: 0.0 }, config, wireframe);
  const irisMat = ctx.makeMat({ color: config.eyes.eyeColor, roughness: 0.12, metalness: 0.04 }, config, wireframe);
  irisMat.userData.role = 'iris';
  const limbalMat = ctx.makeMat({ color: shiftHex(config.eyes.eyeColor, -0.32), roughness: 0.16, metalness: 0.02 }, config, wireframe);
  limbalMat.userData.role = 'limbal';
  const pupilMat = ctx.makeMat({ color: '#0E1117', roughness: 0.08, metalness: 0.05 }, config, wireframe);
  const highlightMat = ctx.makeMat({ color: '#FFFFFF', roughness: 0.04, metalness: 0.0 }, config, wireframe);
  const lashMat = ctx.makeMat({ color: '#181920', roughness: 0.55, metalness: 0.02 }, config, wireframe);

  const eyeRotRad = (config.eyes.eyeRotation * Math.PI) / 180;
  const feminineLashes = config.body.gender === 'feminine' || config.face.makeup === 'eyeliner';

  const hasPackEyes = Boolean(
    config.mhpacks.enabled &&
      config.mhpacks.eyesId &&
      (() => {
        const meta = getMhPackMeshMeta(config.mhpacks.eyesId);
        return meta ? getLoadedMhPackObj(meta.obj) : null;
      })()
  );
  const hasPackBrows = Boolean(
    config.mhpacks.enabled &&
      config.mhpacks.eyebrowsId &&
      (() => {
        const meta = getMhPackMeshMeta(config.mhpacks.eyebrowsId);
        return meta ? getLoadedMhPackObj(meta.obj) : null;
      })()
  );

  const eyeHelperSpecs = [
    { side: 1 as const, helper: baked.eyeHelpers.left, drop: exprState.upperLidDropL, tilt: exprState.upperLidTiltL },
    { side: -1 as const, helper: baked.eyeHelpers.right, drop: exprState.upperLidDropR, tilt: exprState.upperLidTiltR },
  ];

  for (const { side, helper, drop, tilt } of eyeHelperSpecs) {
    const eyeRadius = helper.radius * 0.84 * THREE.MathUtils.clamp(config.eyes.eyeScale, 0.72, 1.28);
    const localCenter = new THREE.Vector3(
      helper.center[0] - headOrigin[0],
      helper.center[1] - headOrigin[1],
      helper.center[2] - headOrigin[2] + eyeRadius * 0.06
    );

    const eyePivot = new THREE.Group();
    eyePivot.position.copy(localCenter);
    eyePivot.rotation.z = side * eyeRotRad;

    if (renderPlan.build3DEyes && !hasPackEyes) {
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius, 20, 14), scleraMat);
      sclera.userData.noOutline = true;
      eyePivot.add(sclera);

      const irisAngle = THREE.MathUtils.clamp(0.46 * config.eyes.irisSize, 0.28, 0.62);
      const limbalGeo = new THREE.SphereGeometry(eyeRadius * 1.012, 20, 10, 0, Math.PI * 2, 0, irisAngle * 1.07);
      limbalGeo.rotateX(Math.PI / 2);
      const limbal = new THREE.Mesh(limbalGeo, limbalMat);
      limbal.userData.noOutline = true;
      eyePivot.add(limbal);

      const irisGeo = new THREE.SphereGeometry(eyeRadius * 1.018, 20, 10, 0, Math.PI * 2, 0, irisAngle * 0.96);
      irisGeo.rotateX(Math.PI / 2);
      const iris = new THREE.Mesh(irisGeo, irisMat);
      iris.userData.noOutline = true;
      eyePivot.add(iris);

      const pupilBuilt = buildCreatureEyePupil(
        eyeRadius,
        irisAngle,
        config.eyes.pupilSize,
        config.creature?.pupilShape ?? 'round',
        pupilMat,
        irisMat
      );
      for (const pm of pupilBuilt.meshes) {
        eyePivot.add(pm);
      }

      const spec1 = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius * 0.11, 8, 6), highlightMat);
      spec1.position.set(-eyeRadius * 0.21, eyeRadius * 0.22, eyeRadius * 0.97);
      spec1.scale.set(1.0, 0.9, 0.35);
      spec1.userData.noOutline = true;
      eyePivot.add(spec1);

      const spec2 = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius * 0.055, 6, 5), highlightMat);
      spec2.position.set(eyeRadius * 0.17, -eyeRadius * 0.15, eyeRadius * 0.96);
      spec2.scale.set(1.0, 1.0, 0.35);
      spec2.userData.noOutline = true;
      eyePivot.add(spec2);

      const clampedDrop = THREE.MathUtils.clamp(drop, 0, 0.55);
      if (clampedDrop > 0.04) {
        const lidPivot = new THREE.Group();
        lidPivot.rotation.z = tilt;
        const startTheta = Math.PI * THREE.MathUtils.clamp(0.42 - clampedDrop * 0.32, 0.16, 0.42);
        const lidGeo = new THREE.SphereGeometry(eyeRadius * 1.035, 16, 8, Math.PI, Math.PI, startTheta, Math.PI * 0.45);
        lidGeo.rotateX(Math.PI / 2);
        const lid = new THREE.Mesh(lidGeo, lidSkinMat);
        lid.userData.noOutline = true;
        lidPivot.add(lid);
        eyePivot.add(lidPivot);
      }

      if (exprState.lowerLidLift > 0.15) {
        const lowerGeo = new THREE.SphereGeometry(
          eyeRadius * 1.032,
          14,
          6,
          0,
          Math.PI,
          Math.PI * (0.44 - exprState.lowerLidLift * 0.16),
          Math.PI * (0.14 + exprState.lowerLidLift * 0.14)
        );
        lowerGeo.rotateX(Math.PI / 2);
        const lowerLid = new THREE.Mesh(lowerGeo, lidSkinMat);
        lowerLid.userData.noOutline = true;
        eyePivot.add(lowerLid);
      }

      if (feminineLashes && config.eyes.lashLength > 0.15) {
        const lashCurve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(-side * eyeRadius * 0.68, eyeRadius * 0.16, eyeRadius * 0.72),
          new THREE.Vector3(0, eyeRadius * 0.36, eyeRadius * 0.94),
          new THREE.Vector3(side * eyeRadius * (0.76 + config.eyes.lashLength * 0.18), eyeRadius * (0.18 + config.eyes.lashLength * 0.1), eyeRadius * 0.64)
        );
        const lashGeo = new THREE.TubeGeometry(lashCurve, 10, eyeRadius * (0.04 + config.eyes.lashLength * 0.04), 6, false);
        const lash = new THREE.Mesh(lashGeo, lashMat);
        lash.userData.noOutline = true;
        eyePivot.add(lash);
      }
    }

    const blinkLid = new THREE.Mesh(
      new THREE.SphereGeometry(eyeRadius * 1.05, 14, 8, Math.PI, Math.PI, Math.PI * 0.18, Math.PI * 0.36),
      skinPlainMat
    );
    blinkLid.geometry.rotateX(Math.PI / 2);
    blinkLid.scale.set(1.02, 0.001, 1.02);
    blinkLid.position.y = eyeRadius * 0.42;
    blinkLid.visible = false;
    blinkLid.userData.noOutline = true;
    blinkLid.userData.blinkLid = true;
    blinkLid.userData.blinkBaseY = eyeRadius * 0.02;
    blinkLid.userData.blinkTopY = eyeRadius * 0.42;
    blinkLid.userData.blinkPhase = side > 0 ? 0 : 0.065;
    eyePivot.add(blinkLid);

    group.add(eyePivot);
  }

  if (renderPlan.build3DBrows && config.eyes.eyebrowStyle !== 'pixel' && !hasPackBrows && !hasSculptedBeastSnout(config.creature)) {
    const browMat = ctx.makeMat({ color: config.eyes.eyebrowColor, roughness: 0.78, metalness: 0.02 }, config, wireframe);
    browMat.userData.role = 'eyebrow';
    const browWidth = baked.eyeHelpers.left.radius * 1.95;
    const browSpecs: Array<[-1 | 1, SurfaceAnchor, number, number]> = [
      [-1, lm.rightBrow, exprState.rightBrowTilt, exprState.browLiftR],
      [1, lm.leftBrow, exprState.leftBrowTilt, exprState.browLiftL],
    ];
    for (const [side, anchor, tilt, lift] of browSpecs) {
      const brow = new THREE.Mesh(
        createLocalEyebrowGeometry({
          eyebrowStyle: config.eyes.eyebrowStyle,
          width: browWidth,
          thickness: config.eyes.eyebrowThickness * 0.92,
          archAmount: config.eyes.eyebrowArch,
          lengthScale: config.eyes.eyebrowLength,
          side,
          style: 'mpfb2',
          polyDensity: config.materials.polyDensity,
        }),
        browMat
      );
      brow.position
        .copy(anchor.position)
        .addScaledVector(anchor.normal, 0.0018)
        .add(new THREE.Vector3(0, lift * baked.headRadius * 0.42, 0));
      brow.quaternion.copy(createSurfaceFrameQuaternion(anchor));
      brow.rotateZ(tilt);
      brow.userData.noOutline = true;
      group.add(brow);
    }
  }

  buildCreatureHeadAttachments({
    ctx,
    group,
    config,
    wireframe,
    landmarks: lm,
    headOrigin,
    cranium: baked.cranium,
    skullPositions: baked.compactPositions,
  });

  ctx.addOutline(group, config);
  ctx.register('head', ctx.rig.head, group);
}

export const mpfb2Style: StyleModule = {
  id: 'mpfb2',
  rules: MPFB2_RULES,
  createRig: createHumanoidRig,
  ensureAssets: async (config: CharacterConfig): Promise<boolean> => {
    const [mpfbLoaded, mhLoaded] = await Promise.all([
      ensureMpfb2AssetsForConfig(config),
      ensureMhPacksForConfig(config),
    ]);
    return mpfbLoaded || mhLoaded;
  },
  getHm08Support: buildMpfb2Hm08Support,
  computeMetrics: (config: CharacterConfig): BodyMetrics => {
    const fallback = computeBodyMetrics(config);
    if (!isMpfb2Ready(config.mpfb2.rigPreset)) return fallback;
    const b = getBakedMpfb2Body(config);
    return {
      ...fallback,
      totalHeight: b.height,
      hipY: b.hipY,
      torsoHeight: b.neckY - b.hipY,
      neckHeight: b.headBaseY - b.neckY,
      neckRadius: b.headRadius * 0.4,
      headRadius: b.headRadius,
      chestW: b.chestW,
      waistW: b.waistW,
      hipW: b.hipW,
      torsoDepth: b.torsoDepth,
      shoulderX: b.shoulderX,
      shoulderY: b.shoulderY,
      upperArmLen: b.upperArmLen,
      forearmLen: b.forearmLen,
      armRadius: b.armRadius,
      hipOffsetX: b.hipOffsetX,
      thighLen: b.thighLen,
      shinLen: b.shinLen,
      legRadius: b.legRadius,
    };
  },
  computeFaceLandmarks: (config: CharacterConfig, headRadius: number): FaceLandmarks => {
    if (!isMpfb2Ready(config.mpfb2.rigPreset)) {
      return computeFaceLandmarks(config, headRadius);
    }
    const b = getBakedMpfb2Body(config);
    const roles = getRigRoleNames(config.mpfb2.rigPreset);
    const ho = b.rigBones[roles.head]?.head ?? [0, b.headBaseY, 0];
    const hc: [number, number, number] = [0, b.headCenterY, b.headCenterZ];
    const fp = b.facePoints;
    const eyeC: [number, number, number] = [
      0,
      (b.eyeHelpers.left.center[1] + b.eyeHelpers.right.center[1]) * 0.5,
      b.headCenterZ,
    ];

    return {
      leftEye: makeAnchor(b.eyeHelpers.left.center, ho, [b.eyeHelpers.left.center[0] * 0.5, b.eyeHelpers.left.center[1], b.headCenterZ], [0.1, 0, 1]),
      rightEye: makeAnchor(b.eyeHelpers.right.center, ho, [b.eyeHelpers.right.center[0] * 0.5, b.eyeHelpers.right.center[1], b.headCenterZ], [-0.1, 0, 1]),
      leftBrow: makeAnchor(fp.browL, ho, eyeC, [0.1, 0.2, 1]),
      rightBrow: makeAnchor(fp.browR, ho, eyeC, [-0.1, 0.2, 1]),
      noseBridge: makeAnchor(fp.noseBridge, ho, hc, [0, 0.05, 1]),
      noseTip: makeAnchor(fp.noseTip, ho, hc, [0, -0.05, 1]),
      mouthCenter: makeAnchor(fp.mouthCenter, ho, hc, [0, -0.1, 1]),
      leftMouthCorner: makeAnchor(fp.mouthCornerL, ho, hc, [0.3, -0.1, 0.95]),
      rightMouthCorner: makeAnchor(fp.mouthCornerR, ho, hc, [-0.3, -0.1, 0.95]),
      leftEar: makeAnchor(fp.earL, ho, hc, [1, 0, 0]),
      rightEar: makeAnchor(fp.earR, ho, hc, [-1, 0, 0]),
      leftEarLobe: makeAnchor(fp.earLobeL, ho, hc, [1, -0.2, 0]),
      rightEarLobe: makeAnchor(fp.earLobeR, ho, hc, [-1, -0.2, 0]),
      chinTip: makeAnchor(fp.chinTip, ho, hc, [0, -0.5, 0.85]),
      foreheadCenter: makeAnchor(fp.forehead, ho, hc, [0, 0.45, 0.9]),
      crownTop: makeAnchor(fp.crown, ho, hc, [0, 1, 0]),
      napeCenter: makeAnchor(fp.nape, ho, hc, [0, -0.2, -1]),
      leftTemple: makeAnchor(fp.templeL, ho, hc, [0.85, 0.2, 0.5]),
      rightTemple: makeAnchor(fp.templeR, ho, hc, [-0.85, 0.2, 0.5]),
      jawLeft: makeAnchor(fp.jawL, ho, hc, [0.85, -0.35, 0.4]),
      jawRight: makeAnchor(fp.jawR, ho, hc, [-0.85, -0.35, 0.4]),
    };
  },
  computeCraniumFit: (config: CharacterConfig, totalHeight?: number) => {
    if (!isMpfb2Ready(config.mpfb2.rigPreset)) return undefined;
    return getBakedMpfb2Body(config, totalHeight).cranium;
  },
  placeRig: (rig: HumanoidRig, metrics: BodyMetrics, config: CharacterConfig): void => {
    rig.creatureProfile = config.creature ?? DEFAULT_CREATURE_PARAMS;
    if (!isMpfb2Ready(config.mpfb2.rigPreset)) {
      resetRigToRestPose(rig, metrics);
      return;
    }
    placeMpfb2Rig(rig, getBakedMpfb2Body(config));
  },
  buildBody,
  buildHead,
};
