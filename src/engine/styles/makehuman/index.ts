import * as THREE from 'three';
import { CharacterConfig } from '../../../types/character';
import { MAKEHUMAN_RULES } from '../../../core/styleRules';
import { computeBodyMetrics, BodyMetrics } from '../../anatomy/bodyMetrics';
import { computeFaceLandmarks, FaceLandmarks, resolveFaceRenderPlan, computeExpressionRigState } from '../../anatomy/landmarks';
import { createSurfaceFrameQuaternion } from '../../anatomy/faceSurface';
import { createStylizedEyeGroup } from '../../geometryHelpers';
import { FINGERS, getFingerLayout } from '../../anatomy/fingers';
import { shiftHex } from '../../colorUtils';
import { HumanoidRig } from '../../rigSystem';
import { ModuleBuildContext } from '../../builders/context';
import { proceduralBackend } from '../proceduralBackend';
import { StyleModule } from '../types';
import { getBaseMesh, getWeights } from './data';
import { getBakedBody, computeSkinWeights, BakedBody } from './morph';
import { buildRealSkinWeights } from './skinWeights';

function bakedFor(config: CharacterConfig): BakedBody {
  const base = computeBodyMetrics(config);
  return getBakedBody(config, base.totalHeight);
}

/**
 * Places the canonical rig on the morphed mesh's measured joints so procedural
 * animations pivot at real anatomy and auto-skinning aligns with the mesh.
 */
function placeRig(rig: HumanoidRig, metrics: BodyMetrics, baked: BakedBody): void {
  const J = baked.joints;
  const j = (key: string, fb: [number, number, number]) =>
    J[key] ? new THREE.Vector3(J[key][0], J[key][1], J[key][2]) : new THREE.Vector3(fb[0], fb[1], fb[2]);
  const source = new Map<THREE.Bone, THREE.Vector3>();
  const canonical = new Map<THREE.Bone, THREE.Vector3>();
  const sourceChains: Array<[THREE.Bone, THREE.Bone]> = [];
  rig.bindInverses.clear();
  rig.restPositions.clear();

  const leftHip = j('upperleg01.L____head', [baked.hipOffsetX, baked.hipY, 0]);
  const rightHip = j('upperleg01.R____head', [-baked.hipOffsetX, baked.hipY, 0]);
  const pelvis = leftHip.clone().add(rightHip).multiplyScalar(0.5);
  const headBase = new THREE.Vector3(0, baked.headBaseY, baked.headCenterZ);
  source.set(rig.hips, pelvis);
  canonical.set(rig.hips, pelvis.clone().setY(baked.hipY));
  source.set(rig.spine, j('spine05____head', [0, baked.hipY, 0]));
  canonical.set(rig.spine, source.get(rig.spine)!.clone());
  source.set(rig.chest, j('spine01____head', [0, baked.shoulderY, 0]));
  canonical.set(rig.chest, source.get(rig.chest)!.clone());
  source.set(rig.neck, j('neck01____head', [0, baked.neckY, 0]));
  canonical.set(rig.neck, source.get(rig.neck)!.clone());
  source.set(rig.head, headBase.clone());
  canonical.set(rig.head, headBase.clone());

  const bones = rig as unknown as Record<string, THREE.Bone>;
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
    const shoulderSource = j(`clavicle.${s}____head`, [side * baked.shoulderX * 0.72, baked.shoulderY, 0]);
    const upperSource = j(`upperarm01.${s}____head`, [side * baked.shoulderX, baked.shoulderY, 0]);
    const foreSource = j(`lowerarm01.${s}____head`, [side * baked.shoulderX, baked.elbowY, 0]);
    const handSource = j(`wrist.${s}____head`, [side * baked.shoulderX, baked.wristY, 0]);
    const thighSource = j(`upperleg01.${s}____head`, [side * baked.hipOffsetX, baked.hipY, 0]);
    const shinSource = j(`lowerleg01.${s}____head`, [side * baked.hipOffsetX, baked.kneeY, 0]);
    const footSource = j(`foot.${s}____head`, [side * baked.hipOffsetX, baked.ankleY, 0]);
    for (const [bone, point] of [
      [shoulder, shoulderSource], [upper, upperSource], [fore, foreSource], [hand, handSource],
      [thigh, thighSource], [shin, shinSource], [foot, footSource],
    ] as Array<[THREE.Bone, THREE.Vector3]>) source.set(bone, point);

    const upperLength = upperSource.distanceTo(foreSource);
    const foreLength = foreSource.distanceTo(handSource);
    const thighLength = thighSource.distanceTo(shinSource);
    const shinLength = shinSource.distanceTo(footSource);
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
    sourceChains.push([upper, fore], [fore, hand], [thigh, shin], [shin, foot]);

    const layouts = getFingerLayout(metrics, side);
    FINGERS.forEach((f, fi) => {
      for (let k = 1; k <= 3; k++) {
        const bone = bones[`${f.name}_0${k}_${s}`];
        if (!bone) continue;
        source.set(bone, j(`finger${fi + 1}-${k}.${s}____head`, [handSource.x, handSource.y, handSource.z]));
        canonical.set(bone, handCanonical.clone().add(layouts[fi].joints[k - 1]));
        const next = bones[`${f.name}_0${k + 1}_${s}`];
        if (next) sourceChains.push([bone, next]);
      }
      layouts[fi].indices.forEach((index, segment) => {
        rig.fingerAxes[index - boneStart].copy(layouts[fi].flexAxes[segment]);
      });
    });
    const middle = bones[`Middle_01_${s}`];
    if (middle) sourceChains.push([hand, middle]);
  }

  const parentOf = new Map<THREE.Bone, THREE.Bone | null>();
  for (const bone of rig.allBones) {
    parentOf.set(bone, bone.parent instanceof THREE.Bone ? bone.parent : null);
    bone.quaternion.identity();
    const point = canonical.get(bone);
    if (!point) continue;
    const parentPoint = parentOf.get(bone) ? canonical.get(parentOf.get(bone)!) : undefined;
    bone.position.copy(point).sub(parentPoint ?? new THREE.Vector3());
    rig.restPositions.set(bone, bone.position.clone());
  }

  // Keep the source vertices untouched. Custom inverse binds retarget the
  // official A-pose onto this canonical rest skeleton; poses then use the same
  // transforms as Highpoly and Voxel, including export sampling.
  const sourceRotations = new Map<THREE.Bone, THREE.Quaternion>();
  for (const [bone, child] of sourceChains) {
    const a = source.get(bone);
    const b = source.get(child);
    if (!a || !b) continue;
    const direction = b.clone().sub(a);
    if (direction.lengthSq() > 1e-8) {
      sourceRotations.set(bone, new THREE.Quaternion().setFromUnitVectors(down, direction.normalize()));
    }
  }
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

function buildBody(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('body');
  const baked = bakedFor(config);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(baked.positions, 3));
  geo.setIndex(new THREE.BufferAttribute(baked.indices, 1));
  geo.computeVertexNormals();

  // Bone segments in rest world space, indexed by skeleton bone order.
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
  const base = getBaseMesh();
  const weights = getWeights();
  const boneNames = ctx.rig.skeleton.bones.map((b) => b.name);
  const real = weights
    ? buildRealSkinWeights(base.map, baked.positions.length / 3, weights, boneNames)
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

  const skinMat = ctx.makeMat(
    { color: config.body.skinColor, roughness: config.materials.skinRoughness, metalness: 0.02, isSkin: true },
    config,
    wireframe
  );
  const mesh = new THREE.SkinnedMesh(geo, skinMat);
  mesh.name = 'MakeHuman_Body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(ctx.rig.skeleton, new THREE.Matrix4());
  const group = new THREE.Group();
  group.add(mesh);
  ctx.addOutline(group, config);
  ctx.register('body', ctx.rig.root, group);
}

/** Eyes + universal blink lids seated on the real mesh head via shared landmarks. */
function buildHead(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
  ctx.clear('head');
  const lm = ctx.landmarks;
  const r = ctx.metrics.headRadius;
  const renderPlan = resolveFaceRenderPlan(config);
  const exprState = computeExpressionRigState(config.eyes);
  const group = new THREE.Group();
  const skinPlainMat = ctx.makeMat(
    { color: config.body.skinColor, roughness: config.materials.skinRoughness, metalness: 0.02, isSkin: true },
    config,
    wireframe
  );
  const eyeRadius = r * 0.145 * config.eyes.eyeScale;
  const eyeRotRad = (config.eyes.eyeRotation * Math.PI) / 180;
  const feminineLashes = config.body.gender === 'feminine' || config.face.makeup === 'eyeliner';

  if (renderPlan.build3DEyes) {
    const scleraMat = ctx.makeMat({ color: '#F8FAFC', roughness: 0.18, metalness: 0.0 }, config, wireframe);
    const irisMat = ctx.makeMat({ color: config.eyes.eyeColor, roughness: 0.14, metalness: 0.04 }, config, wireframe);
    const limbalMat = ctx.makeMat({ color: shiftHex(config.eyes.eyeColor, -0.24), roughness: 0.18, metalness: 0.02 }, config, wireframe);
    const pupilMat = ctx.makeMat({ color: '#11141B', roughness: 0.12, metalness: 0.05 }, config, wireframe);
    const highlightMat = ctx.makeMat({ color: '#FFFFFF', roughness: 0.08, metalness: 0.0 }, config, wireframe);
    const lashMat = ctx.makeMat({ color: '#161820', roughness: 0.58, metalness: 0.02 }, config, wireframe);
    const lidSkinMat = ctx.makeMat({ color: shiftHex(config.body.skinColor, -0.04), roughness: config.materials.skinRoughness, metalness: 0.02, isSkin: true }, config, wireframe);
    const eyeSpecs: Array<[-1 | 1, typeof lm.rightEye, number, number]> = [
      [-1, lm.rightEye, exprState.upperLidDropR, exprState.upperLidTiltR],
      [1, lm.leftEye, exprState.upperLidDropL, exprState.upperLidTiltL],
    ];
    for (const [side, anchor, lidDrop, lidTilt] of eyeSpecs) {
      const eyePivot = new THREE.Group();
      eyePivot.position.copy(anchor.position).addScaledVector(anchor.normal, -eyeRadius * 0.15);
      eyePivot.quaternion.copy(createSurfaceFrameQuaternion(anchor));
      const eyeContent = createStylizedEyeGroup({
        eyeStyle: config.eyes.eyeStyle,
        eyeRadius,
        side,
        feminineLashes,
        upperLidDrop: lidDrop,
        upperLidTilt: lidTilt,
        lowerLidLift: exprState.lowerLidLift,
        irisSize: config.eyes.irisSize,
        pupilSize: config.eyes.pupilSize,
        eyeRoundness: config.eyes.eyeRoundness,
        lashLength: config.eyes.lashLength,
        scleraMat,
        irisMat,
        limbalMat,
        pupilMat,
        highlightMat,
        lashMat,
        lidSkinMat,
      });
      eyeContent.rotation.z = side * eyeRotRad;
      eyeContent.scale.z = 0.93;
      eyePivot.add(eyeContent);
      group.add(eyePivot);
    }
  }

  for (const [side, anchor] of [[-1, lm.rightEye], [1, lm.leftEye]] as const) {
    const blinkPivot = new THREE.Group();
    blinkPivot.position.copy(anchor.position).addScaledVector(anchor.normal, eyeRadius * 0.54);
    blinkPivot.quaternion.copy(createSurfaceFrameQuaternion(anchor));
    const lid = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), skinPlainMat);
    lid.scale.set(eyeRadius * 1.06, 0.001, eyeRadius * 0.18);
    lid.position.y = eyeRadius * 0.94;
    lid.visible = false;
    lid.userData.noOutline = true;
    lid.userData.blinkLid = true;
    lid.userData.blinkBaseY = eyeRadius * 0.98;
    lid.userData.blinkTopY = eyeRadius * 0.94;
    lid.userData.blinkPhase = side > 0 ? 0 : 0.065;
    blinkPivot.add(lid);
    group.add(blinkPivot);
  }

  ctx.addOutline(group, config);
  ctx.register('head', ctx.rig.head, group);
}

export const makehumanStyle: StyleModule = {
  id: 'makehuman',
  rules: MAKEHUMAN_RULES,
  createRig: proceduralBackend.createRig,
  computeMetrics: (config: CharacterConfig): BodyMetrics => {
    const m = computeBodyMetrics(config);
    const b = bakedFor(config);
    return {
      ...m,
      hipY: b.hipY,
      torsoHeight: b.neckY - b.hipY,
      neckHeight: b.headBaseY - b.neckY,
      neckRadius: b.headRadius * 0.42,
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
  computeFaceLandmarks: (config: CharacterConfig, _headRadius: number): FaceLandmarks =>
    computeFaceLandmarks(config, bakedFor(config).headRadius),
  placeRig: (rig: HumanoidRig, metrics: BodyMetrics, config: CharacterConfig): void => {
    placeRig(rig, metrics, getBakedBody(config, metrics.totalHeight));
  },
  buildBody,
  buildHead,
};
