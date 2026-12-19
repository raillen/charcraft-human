import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { LOWPOLYRES_RULES } from '../../../core/styleRules';
import { computeBodyMetrics, BodyMetrics } from '../../anatomy/bodyMetrics';
import { FaceLandmarks, resolveFaceRenderPlan, computeExpressionRigState, computeFaceLandmarks as computeGenericFaceLandmarks } from '../../anatomy/landmarks';
import { SurfaceAnchor, createSurfaceFrameQuaternion } from '../../anatomy/faceSurface';
import { createLocalEyebrowGeometry } from '../../geometryHelpers';
import { FINGERS } from '../../anatomy/fingers';
import { shiftHex } from '../../colorUtils';
import { HumanoidRig, bindTwistBonesToParents, createHumanoidRig } from '../../rigSystem';
import { ModuleBuildContext } from '../../builders/context';
import {
  buildMhPackProxyBody,
  ensureMhPacksForConfig,
  filterBodyIndicesByDeletedVerts,
  getLoadedMhPackObj,
  getMhPackMeshMeta,
  resolveMhPackSkinTextures,
} from '../../mhpacks';
import { Hm08BodySupport, StyleModule } from '../types';
import { getBaseMesh, getFullPositions, getWeights, isLowPolyResDataLoaded, loadLowPolyResAssets } from './data';
import { getBakedBody, computeSkinWeights, BakedBody } from './morph';
import { accumulateLowPolyGlobalWeights, buildRealSkinWeights } from './skinWeights';
import { createMakeHumanSkinTexture } from './skinTexture';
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
import { mhNamesFor } from './skinWeights';

const WORLD_X = new THREE.Vector3(1, 0, 0);
const WORLD_Z = new THREE.Vector3(0, 0, 1);

/**
 * Orthonormal rotation whose local -Y matches `downDir` and whose local +X
 * aligns cleanly with `xHint` (or world +X), eliminating axial limb twist.
 */
function makeBoneBasisYDown(downDir: THREE.Vector3, xHint: THREE.Vector3 = WORLD_X): THREE.Quaternion {
  const yAxis = downDir.clone().normalize().negate(); // +Y points opposite to bone direction
  const zAxis = new THREE.Vector3().crossVectors(xHint, yAxis);
  if (zAxis.lengthSq() < 1e-6) {
    zAxis.crossVectors(WORLD_Z, yAxis);
  }
  zAxis.normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

/**
 * Orthonormal hand frame with local -Y pointing down from wrist toward middle knuckle
 * and dorsal (+X for L, -X for R outward, or world-consistent forward/normal) twist-free.
 */
function makeHandBasis(downDir: THREE.Vector3, dorsalOut: THREE.Vector3): THREE.Quaternion {
  const yAxis = downDir.clone().normalize().negate(); // -Y along hand
  // Keep hand dorsal normal aligned with local +Z/+X matching canonical arm-down orientation
  const zAxis = new THREE.Vector3().crossVectors(dorsalOut, yAxis);
  if (zAxis.lengthSq() < 1e-6) zAxis.crossVectors(WORLD_X, yAxis);
  zAxis.normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

/**
 * Places the canonical rig cleanly on MakeHuman's morphed anatomy using true
 * skeleton bone lookup (`rig.skeleton.bones`), twist-free orthonormal bind frames,
 * and anatomically calibrated local finger curl axes.
 */
function placeRig(rig: HumanoidRig, _metrics: BodyMetrics, baked: BakedBody): void {
  const J = baked.joints;
  const j = (key: string, fb: [number, number, number]) =>
    J[key] ? new THREE.Vector3(J[key][0], J[key][1], J[key][2]) : new THREE.Vector3(fb[0], fb[1], fb[2]);

  const boneByName = new Map<string, THREE.Bone>(rig.skeleton.bones.map((b) => [b.name, b]));
  const source = new Map<THREE.Bone, THREE.Vector3>();
  const canonical = new Map<THREE.Bone, THREE.Vector3>();
  const sourceRotations = new Map<THREE.Bone, THREE.Quaternion>();
  rig.bindInverses.clear();
  rig.restPositions.clear();

  const leftHip = j('upperleg01.L____head', [baked.hipOffsetX, baked.hipY, 0]);
  const rightHip = j('upperleg01.R____head', [-baked.hipOffsetX, baked.hipY, 0]);
  const pelvis = leftHip.clone().add(rightHip).multiplyScalar(0.5);
  const spinePos = j('spine05____head', [0, baked.hipY, pelvis.z]);
  const chestPos = j('spine02____head', [0, baked.shoulderY * 0.8, pelvis.z]);
  const neckPos = j('neck01____head', [0, baked.neckY, pelvis.z]);
  const headPos = j('head____head', [0, baked.headBaseY, 0]);

  source.set(rig.hips, pelvis);
  canonical.set(rig.hips, pelvis.clone());
  source.set(rig.spine, spinePos);
  canonical.set(rig.spine, spinePos.clone());
  source.set(rig.chest, chestPos);
  canonical.set(rig.chest, chestPos.clone());
  source.set(rig.neck, neckPos);
  canonical.set(rig.neck, neckPos.clone());
  source.set(rig.head, headPos);
  canonical.set(rig.head, headPos.clone());

  // Keep identity bind orientations on axial torso joints so the sculpted upright spine stays distortion-free.
  sourceRotations.set(rig.hips, new THREE.Quaternion());
  sourceRotations.set(rig.spine, new THREE.Quaternion());
  sourceRotations.set(rig.chest, new THREE.Quaternion());
  sourceRotations.set(rig.neck, new THREE.Quaternion());
  sourceRotations.set(rig.head, new THREE.Quaternion());

  const down = new THREE.Vector3(0, -1, 0);
  const boneStart = rig.allBones.length - rig.fingerAxes.length;

  for (const side of [-1, 1] as const) {
    const s = side > 0 ? 'L' : 'R';
    const shoulder = rig[`shoulder${s}` as 'shoulderL' | 'shoulderR'];
    const upper = rig[`upperArm${s}` as 'upperArmL' | 'upperArmR'];
    const fore = rig[`forearm${s}` as 'forearmL' | 'forearmR'];
    const hand = rig[`hand${s}` as 'handL' | 'handR'];
    const thigh = rig[`thigh${s}` as 'thighL' | 'thighR'];
    const shin = rig[`shin${s}` as 'shinL' | 'shinR'];
    const foot = rig[`foot${s}` as 'footL' | 'footR'];

    const shoulderSource = j(`clavicle.${s}____head`, [side * baked.shoulderX * 0.35, baked.shoulderY, 0]);
    const upperSource = j(`upperarm01.${s}____head`, [side * baked.shoulderX, baked.shoulderY, 0]);
    const foreSource = j(`lowerarm01.${s}____head`, [side * baked.shoulderX, baked.elbowY, 0]);
    const handSource = j(`wrist.${s}____head`, [side * baked.shoulderX, baked.wristY, 0]);
    const thighSource = j(`upperleg01.${s}____head`, [side * baked.hipOffsetX, baked.hipY, 0]);
    const shinSource = j(`lowerleg01.${s}____head`, [side * baked.hipOffsetX, baked.kneeY, 0]);
    const footSource = j(`foot.${s}____head`, [side * baked.hipOffsetX, baked.ankleY, 0]);

    source.set(shoulder, shoulderSource);
    source.set(upper, upperSource);
    source.set(fore, foreSource);
    source.set(hand, handSource);
    source.set(thigh, thighSource);
    source.set(shin, shinSource);
    source.set(foot, footSource);

    const upperVec = foreSource.clone().sub(upperSource);
    const foreVec = handSource.clone().sub(foreSource);
    const thighVec = shinSource.clone().sub(thighSource);
    const shinVec = footSource.clone().sub(shinSource);

    const upperLength = upperVec.length();
    const foreLength = foreVec.length();
    const thighLength = thighVec.length();
    const shinLength = shinVec.length();

    const foreCanonical = upperSource.clone().addScaledVector(down, upperLength);
    const handCanonical = foreCanonical.clone().addScaledVector(down, foreLength);
    const shinCanonical = thighSource.clone().addScaledVector(down, thighLength);
    const footCanonical = shinCanonical.clone().addScaledVector(down, shinLength);

    canonical.set(shoulder, shoulderSource.clone());
    canonical.set(upper, upperSource.clone());
    canonical.set(fore, foreCanonical);
    canonical.set(hand, handCanonical);
    canonical.set(thigh, thighSource.clone());
    canonical.set(shin, shinCanonical);
    canonical.set(foot, footCanonical);

    // Twist-free limb orientations: keep elbow hinge X aligned across UpperArm -> Forearm
    const qUpper = makeBoneBasisYDown(upperVec, WORLD_X);
    const upperLocalX = WORLD_X.clone().applyQuaternion(qUpper);
    const qFore = makeBoneBasisYDown(foreVec, upperLocalX);
    sourceRotations.set(upper, qUpper);
    sourceRotations.set(fore, qFore);

    // Keep thigh & shin hinge X horizontal (+X) so knees flex straight back
    sourceRotations.set(thigh, makeBoneBasisYDown(thighVec, WORLD_X));
    sourceRotations.set(shin, makeBoneBasisYDown(shinVec, WORLD_X));
    // Shoulder & Foot keep identity bind orientation so shoulders lift purely in Z and soles stay flat on floor
    sourceRotations.set(shoulder, new THREE.Quaternion());
    sourceRotations.set(foot, new THREE.Quaternion());

    // Hand orientation from wrist -> middle01 and across Index01 -> Pinky01
    const thumb01 = j(`finger1-1.${s}____head`, [handSource.x, handSource.y, handSource.z]);
    const index01 = j(`finger2-1.${s}____head`, [handSource.x, handSource.y, handSource.z]);
    const middle01 = j(`finger3-1.${s}____head`, [handSource.x, handSource.y - 0.05, handSource.z]);
    const pinky01 = j(`finger5-1.${s}____head`, [handSource.x, handSource.y - 0.05, handSource.z]);

    const handDown = middle01.clone().sub(handSource);
    const indexToPinky = pinky01.clone().sub(index01);
    const dorsalOut = new THREE.Vector3().crossVectors(handDown, indexToPinky);
    if (side < 0) dorsalOut.negate(); // For R hand cross(handDown, index->pinky) points inward, negate -> outward (-X)
    const palmNormal = dorsalOut.clone().negate().normalize();

    const qHand = handDown.lengthSq() > 1e-8 && dorsalOut.lengthSq() > 1e-8
      ? makeHandBasis(handDown, dorsalOut.clone().multiplyScalar(side))
      : qFore.clone();
    const qHandInv = qHand.clone().invert();
    sourceRotations.set(hand, qHand);

    // Opposing center for Thumb curl (toward Ring/Pinky knuckle area & palm inner side)
    const palmCenter = index01.clone().add(pinky01).multiplyScalar(0.5).addScaledVector(palmNormal, 0.025);

    // Populate ALL 15 finger bones on this side cleanly via boneByName
    FINGERS.forEach((f, fi) => {
      for (let k = 1; k <= 3; k++) {
        const bone = boneByName.get(`${f.name}_0${k}_${s}`);
        if (!bone) continue;
        const headPt = j(`finger${fi + 1}-${k}.${s}____head`, [handSource.x, handSource.y, handSource.z]);
        const nextPt = k < 3
          ? j(`finger${fi + 1}-${k + 1}.${s}____head`, [headPt.x, headPt.y - 0.02, headPt.z])
          : j(`finger${fi + 1}-3.${s}____tail`, [headPt.x, headPt.y - 0.02, headPt.z]);

        source.set(bone, headPt);
        // Place canonical finger bone cleanly in canonical hand space so zero seam twist exists at knuckles
        const relCanonical = headPt.clone().sub(handSource).applyQuaternion(qHandInv);
        canonical.set(bone, handCanonical.clone().add(relCanonical));
        sourceRotations.set(bone, qHand.clone());

        // Compute anatomically accurate local curl axis in canonical bone space
        const segDir = nextPt.clone().sub(headPt);
        let curlWorld: THREE.Vector3;
        if (fi === 0) {
          // Thumb curls inward toward palm center / opposing fingers
          const thumbOppose = palmCenter.clone().sub(thumb01).normalize();
          curlWorld = new THREE.Vector3().crossVectors(segDir, thumbOppose);
        } else {
          // Fingers 2..5 curl cleanly toward the palm normal
          curlWorld = new THREE.Vector3().crossVectors(segDir, palmNormal);
        }
        if (curlWorld.lengthSq() < 1e-8) {
          curlWorld.set(-1, 0, 0);
        } else {
          curlWorld.normalize();
        }
        const axisIndex = rig.allBones.indexOf(bone) - boneStart;
        if (axisIndex >= 0 && axisIndex < rig.fingerAxes.length) {
          rig.fingerAxes[axisIndex].copy(curlWorld.applyQuaternion(qHandInv).normalize());
        }
      }
    });
  }

  // Straightening angled bind legs adds ~1cm to straight vertical reach; lift canonical
  // skeleton slightly so soles rest cleanly on the ground plane (y = 0) instead of sinking.
  const footLSource = source.get(rig.footL)!;
  const footRSource = source.get(rig.footR)!;
  const footLCan = canonical.get(rig.footL)!;
  const footRCan = canonical.get(rig.footR)!;
  const groundLift = Math.max(
    0,
    ((footLSource.y - footLCan.y) + (footRSource.y - footRCan.y)) * 0.5
  );
  if (groundLift > 1e-5) {
    for (const pt of canonical.values()) {
      pt.y += groundLift;
    }
  }

  // Apply local bone offsets in canonical rest pose
  for (const bone of rig.allBones) {
    const parent = bone.parent instanceof THREE.Bone ? bone.parent : null;
    bone.quaternion.identity();
    const point = canonical.get(bone);
    if (!point) continue;
    const parentPoint = parent ? canonical.get(parent) : undefined;
    bone.position.copy(point).sub(parentPoint ?? new THREE.Vector3());
    rig.restPositions.set(bone, bone.position.clone());
  }

  // Compute source inverse bind matrices for GPU/CPU skinning retargeting
  bindTwistBonesToParents(rig, source, sourceRotations);
  const one = new THREE.Vector3(1, 1, 1);
  const bind = new THREE.Matrix4();
  rig.skeleton.bones.forEach((bone, index) => {
    const point = source.get(bone) ?? canonical.get(bone) ?? new THREE.Vector3();
    bind.compose(point, sourceRotations.get(bone) ?? new THREE.Quaternion(), one);
    const inverse = bind.clone().invert();
    rig.bindInverses.set(bone, inverse);
    rig.skeleton.boneInverses[index].copy(inverse);
  });
  rig.root.updateWorldMatrix(true, true);
}

function buildLowPolyHm08Support(
  config: CharacterConfig,
  rig: HumanoidRig
): Hm08BodySupport | null {
  const weights = getWeights();
  if (!weights) return null;
  const baked = getBakedBody(config);
  const base = getBaseMesh();
  const baseFullPositions = getFullPositions();
  const boneNames = rig.skeleton.bones.map((b) => b.name);
  const globalCanonicalWeights = accumulateLowPolyGlobalWeights(
    baseFullPositions.length / 3,
    weights,
    boneNames
  );
  const compactWeights = Array.from(
    base.compactToGlobal,
    (gi) => globalCanonicalWeights[gi] ?? new Map<number, number>()
  );
  return {
    fullPositions: baked.fullPositions,
    baseFullPositions,
    globalToCompact: base.map,
    globalCanonicalWeights,
    boneNames,
    bodySurface: {
      positions: baked.compactPositions,
      triangles: base.compactIndices,
      compactWeights,
      compactToGlobal: base.compactToGlobal,
      subdivisionLevel: 0,
    },
  };
}

function buildBody(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('body');
  if (!isLowPolyResDataLoaded()) return;
  const baked = getBakedBody(config);
  const skinTex = createMakeHumanSkinTexture(config, baked);

  if (
    config.mhpacks.enabled &&
    config.mhpacks.proxyId &&
    !config.rig.showBaseMesh &&
    !isLevel2ContinuousBody(config.creature)
  ) {
    const support = buildLowPolyHm08Support(config, ctx.rig);
    if (support && buildMhPackProxyBody(ctx, support, skinTex)) return;
  }

  const base = getBaseMesh();
  const weightsForMask = getWeights();
  const cInf = (canonicals: string[]): Float32Array => {
    const out = new Float32Array(base.compactToGlobal.length);
    if (!weightsForMask) return out;
    const names = new Set(canonicals.flatMap(mhNamesFor));
    for (const [bone, pairs] of Object.entries(weightsForMask)) {
      if (!names.has(bone)) continue;
      for (const [gi, w] of pairs) {
        const ci = base.map[gi];
        if (ci >= 0 && ci < out.length) out[ci] += w;
      }
    }
    return out;
  };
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
          baked.compactPositions,
          footWeightsForMask,
          baked.ankleY,
          config.creature,
          ankleCutYOverride
        );
  const creatureDeleted = computeCreatureDeletedGlobalVerts(
    baked.compactPositions,
    base.compactToGlobal,
    getFullPositions().length / 3,
    footWeightsForMask,
    cInf(['UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R', 'Hand_L', 'Hand_R']),
    waistCutY,
    baked.ankleY,
    config.creature,
    ankleCutYOverride
  );

  const garmentFiltered = filterBodyIndicesByDeletedVerts(
    baked.indices,
    base.renderToCompact,
    base.compactToGlobal,
    ctx.deletedGlobalVerts,
    0
  );
  const filteredIndices = filterCreatureCleanCutIndices(
    garmentFiltered,
    base.renderToCompact,
    base.compactToGlobal,
    creatureDeleted
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(baked.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(baked.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(baked.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(filteredIndices, 1));

  // Skin weights mapped onto official MakeHuman .mhw bones & expanded cleanly across UV seams
  ctx.rig.root.updateWorldMatrix(true, true);
  const wp = (b: THREE.Bone) => b.getWorldPosition(new THREE.Vector3());
  const pairs: Array<[THREE.Bone, THREE.Vector3]> = [
    [ctx.rig.hips, wp(ctx.rig.spine)],
    [ctx.rig.spine, wp(ctx.rig.chest)],
    [ctx.rig.chest, wp(ctx.rig.neck)],
    [ctx.rig.neck, wp(ctx.rig.head)],
    [ctx.rig.head, wp(ctx.rig.head).add(new THREE.Vector3(0, baked.headRadius, 0))],
  ];
  for (const side of [-1, 1] as const) {
    const s = side > 0 ? 'L' : 'R';
    const shoulder = ctx.rig[`shoulder${s}` as 'shoulderL' | 'shoulderR'];
    const upper = ctx.rig[`upperArm${s}` as 'upperArmL' | 'upperArmR'];
    const fore = ctx.rig[`forearm${s}` as 'forearmL' | 'forearmR'];
    const hand = ctx.rig[`hand${s}` as 'handL' | 'handR'];
    const thigh = ctx.rig[`thigh${s}` as 'thighL' | 'thighR'];
    const shin = ctx.rig[`shin${s}` as 'shinL' | 'shinR'];
    const foot = ctx.rig[`foot${s}` as 'footL' | 'footR'];
    pairs.push(
      [ctx.rig.chest, wp(shoulder)],
      [shoulder, wp(upper)],
      [upper, wp(fore)],
      [fore, wp(hand)],
      [hand, wp(hand).add(new THREE.Vector3(0, -baked.height * 0.05, 0))],
      [ctx.rig.hips, wp(thigh)],
      [thigh, wp(shin)],
      [shin, wp(foot)],
      [foot, wp(foot).add(new THREE.Vector3(0, -baked.height * 0.02, baked.height * 0.06))]
    );
  }
  const segments = pairs.map(([bone, end]) => [wp(bone), end] as [THREE.Vector3, THREE.Vector3]);
  const weights = getWeights();
  const boneNames = ctx.rig.skeleton.bones.map((b) => b.name);
  const real = weights
    ? buildRealSkinWeights(base.map, base.positions.length / 3, weights, boneNames, base.renderToCompact)
    : null;
  let skinIndex: Uint16Array;
  let skinWeight: Float32Array;
  if (real) {
    skinIndex = real.skinIndex;
    skinWeight = real.skinWeight;
  } else {
    const boneIndexOf = new Map<THREE.Bone, number>(ctx.rig.skeleton.bones.map((b, i) => [b, i]));
    const prox = computeSkinWeights(baked.positions, segments);
    const segBone = pairs.map(([bone]) => boneIndexOf.get(bone) ?? 0);
    for (let i = 0; i < prox.skinIndex.length; i++) prox.skinIndex[i] = segBone[prox.skinIndex[i]];
    skinIndex = prox.skinIndex;
    skinWeight = prox.skinWeight;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

  const packSkin = resolveMhPackSkinTextures(config);
  const skinMat = ctx.makeMat(
    {
      color: '#ffffff',
      map: packSkin?.map ?? skinTex,
      normalMap: packSkin?.normalMap ?? null,
      roughness: packSkin?.roughness ?? config.materials.skinRoughness,
      metalness: 0.02,
      isSkin: true,
    },
    config,
    wireframe
  );
  const mesh = new THREE.SkinnedMesh(geo, skinMat);
  mesh.name = 'LowPolyRes_Body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
  const group = new THREE.Group();
  group.add(mesh);

  if (!wireframe && config.creature && config.creature.skinPattern === 'fur') {
    const shellFurMesh = buildCreatureShellFurMesh({
      bodyGeometry: geo,
      skeleton: ctx.rig.skeleton,
      hipY: baked.hipY,
      neckY: baked.neckY,
      ankleCutY: ankleCutYOverride,
      creature: config.creature,
      skinColorHex: config.body.skinColor,
      polyDensity: config.materials.polyDensity,
    });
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

/**
 * Seats realistic 3D eyeballs, expression eyelids, blink lids, and sculpted 3D brows
 * directly into MakeHuman's real eye sockets & brow ridges.
 */
function buildHead(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('head');
  if (!isLowPolyResDataLoaded()) return;
  const baked = getBakedBody(config);
  const lm = ctx.landmarks;
  const renderPlan = resolveFaceRenderPlan(config);
  const exprState = computeExpressionRigState(config.eyes);
  const group = new THREE.Group();
  const headOrigin = baked.joints['head____head'] ?? [0, baked.headBaseY, 0];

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
  const limbalMat = ctx.makeMat({ color: shiftHex(config.eyes.eyeColor, -0.32), roughness: 0.16, metalness: 0.02 }, config, wireframe);
  const pupilMat = ctx.makeMat({ color: '#0E1117', roughness: 0.08, metalness: 0.05 }, config, wireframe);
  const highlightMat = ctx.makeMat({ color: '#FFFFFF', roughness: 0.04, metalness: 0.0 }, config, wireframe);
  const lashMat = ctx.makeMat({ color: '#181920', roughness: 0.55, metalness: 0.02 }, config, wireframe);

  const eyeRotRad = (config.eyes.eyeRotation * Math.PI) / 180;
  const feminineLashes = config.body.gender === 'feminine' || config.face.makeup === 'eyeliner';

  const eyeHelperSpecs = [
    { side: 1 as const, helper: baked.eyeHelpers.L, anchor: lm.leftEye, drop: exprState.upperLidDropL, tilt: exprState.upperLidTiltL },
    { side: -1 as const, helper: baked.eyeHelpers.R, anchor: lm.rightEye, drop: exprState.upperLidDropR, tilt: exprState.upperLidTiltR },
  ];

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

  for (const { side, helper, drop, tilt } of eyeHelperSpecs) {
    // True socket globe radius sits tucked cleanly inside the eyelid aperture (~0.84 * helper.radius)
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
      // 1. Sclera sphere seated squarely inside orbital cavity
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(eyeRadius, 20, 14), scleraMat);
      sclera.userData.noOutline = true;
      eyePivot.add(sclera);

      // 2. Iris + limbal ring + pupil on front cornea surface (+Z)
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

      // Gloss catchlights nestled right on the corneal dome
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

      // 3. Expression upper eyelid hood (only extends downward for squint/angry/determined/sleepy poses)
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

      // Subtle upper lash line hugging socket aperture when eyeliner or feminine presentation is active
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

    // 4. Blink eyelid shutter inside orbital rim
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

  // Sculpted 3D eyebrows seated flush on real MakeHuman supraorbital ridges
  if (renderPlan.build3DBrows && !hasPackBrows && config.eyes.eyebrowStyle !== 'pixel' && !hasSculptedBeastSnout(config.creature)) {
    const browMat = ctx.makeMat({ color: config.eyes.eyebrowColor, roughness: 0.78, metalness: 0.02 }, config, wireframe);
    const browWidth = baked.eyeHelpers.L.radius * 1.95;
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
          style: 'lowpolyres',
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
  if (normal.lengthSq() < 1e-8) normal.set(fallbackNormal[0], fallbackNormal[1], fallbackNormal[2]);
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

export const lowpolyresStyle: StyleModule = {
  id: 'lowpolyres',
  rules: LOWPOLYRES_RULES,
  createRig: createHumanoidRig,
  computeMetrics: (config: CharacterConfig): BodyMetrics => {
    const m = computeBodyMetrics(config);
    if (!isLowPolyResDataLoaded()) return m;
    const b = getBakedBody(config);
    return {
      ...m,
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
    if (!isLowPolyResDataLoaded()) return computeGenericFaceLandmarks(config, headRadius);
    const b = getBakedBody(config);
    const ho = b.joints['head____head'] ?? [0, b.headBaseY, 0];
    const hc: [number, number, number] = [0, b.headCenterY, b.headCenterZ];
    const fp = b.facePoints;
    const eyeC: [number, number, number] = [0, (b.eyeHelpers.L.center[1] + b.eyeHelpers.R.center[1]) * 0.5, b.headCenterZ];

    return {
      leftEye: makeAnchor(b.eyeHelpers.L.center, ho, [b.eyeHelpers.L.center[0] * 0.5, b.eyeHelpers.L.center[1], b.headCenterZ], [0.1, 0, 1]),
      rightEye: makeAnchor(b.eyeHelpers.R.center, ho, [b.eyeHelpers.R.center[0] * 0.5, b.eyeHelpers.R.center[1], b.headCenterZ], [-0.1, 0, 1]),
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
  placeRig: (rig: HumanoidRig, metrics: BodyMetrics, config: CharacterConfig): void => {
    rig.creatureProfile = config.creature ?? DEFAULT_CREATURE_PARAMS;
    if (!isLowPolyResDataLoaded()) return;
    placeRig(rig, metrics, getBakedBody(config));
  },
  computeCraniumFit: (config: CharacterConfig, totalHeight?: number) =>
    isLowPolyResDataLoaded() ? getBakedBody(config, totalHeight).cranium : undefined,
  ensureAssets: async (config: CharacterConfig): Promise<boolean> => {
    const [lowLoaded, mhLoaded] = await Promise.all([
      loadLowPolyResAssets(),
      ensureMhPacksForConfig(config),
    ]);
    return lowLoaded || mhLoaded;
  },
  getHm08Support: (config: CharacterConfig, rig: HumanoidRig) => buildLowPolyHm08Support(config, rig),
  buildBody,
  buildHead,
};
