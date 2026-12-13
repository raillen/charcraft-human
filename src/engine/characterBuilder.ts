import { resolveHeadCenterY } from '../core/headProfiles';
import * as THREE from 'three';
import { CharacterConfig } from '../types/character';
import { BodyMetrics } from './anatomy/bodyMetrics';
import { FaceLandmarks } from './anatomy/landmarks';
import {
  HumanoidRig,
  captureRigPose,
  resetRigToRestPose,
  restoreRigPose,
} from './rigSystem';
import { getStyleModule } from './styles/registry';
import { Hm08BodySupport } from './styles/types';
import {
  buildMhPackModuleSlot,
  collectMhPackDeletedGlobalVerts,
  getMhPacksAssetVersion,
  prepareMhPackGarmentPass,
  resolveEffectiveHairId,
  type MhPackPreparedPass,
} from './mhpacks';
import {
  DEFAULT_SCENE_LIGHT_STATE,
  MaterialSpec,
  SceneLightState,
  buildSmoothOutlineGeometry,
  createOutlineMaterial,
  createStyledMaterial,
  updateShaderUniformsOnTree,
} from './shaderSystem';
import { disposeObject3D } from './dispose';
import { attachClothLegCollision } from './garments/clothCollision';
import { ModuleBuildContext, ModuleSlot } from './builders/context';
import { buildBody } from './builders/body';
import { buildHead } from './builders/head';
import { buildHair } from './builders/hair';
import { buildTop } from './builders/top';
import { buildBottom } from './builders/bottom';
import { buildFootwear } from './builders/footwear';
import { AccessoryBuildContext } from './builders/accessories/context';
import { buildHeadwear } from './builders/accessories/headwear';
import { buildEyewear } from './builders/accessories/eyewear';
import { buildFacewear } from './builders/accessories/facewear';
import { buildEarrings } from './builders/accessories/earrings';
import { buildNeckwear } from './builders/accessories/neckwear';
import { buildBack } from './builders/accessories/back';
import { buildBelt } from './builders/accessories/belt';
import { buildHands } from './builders/accessories/hands';

export { computeBodyMetrics } from './anatomy/bodyMetrics';
export { computeFaceLandmarks } from './anatomy/landmarks';
function disposeGroup(group: THREE.Object3D): void {
  disposeObject3D(group);
}

function addOutlineCloneIfNeeded(
  targetGroup: THREE.Object3D,
  config: CharacterConfig,
  thicknessScale = 1.0
): void {
  const wantOutline =
    config.shader.outlineEnabled || config.shader.activeShader === 'outline';
  if (!wantOutline || config.shader.activeShader === 'wireframe') return;

  const outlineMat = createOutlineMaterial(
    config.shader.outlineThickness * thicknessScale,
    config.shader.outlineColor
  );

  const meshes: THREE.Mesh[] = [];
  const parents = new Map<THREE.Mesh, THREE.Object3D>();
  targetGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.isOutline && !obj.userData.noOutline) {
      meshes.push(obj);
      parents.set(obj, obj.parent ?? targetGroup);
    }
  });

  for (const mesh of meshes) {
    const smoothGeo = buildSmoothOutlineGeometry(mesh.geometry);
    if (mesh instanceof THREE.SkinnedMesh) {
      const collisionMaterial = (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        .find((material) => material.userData.clothCollisionState);
      const collisionState = collisionMaterial?.userData.clothCollisionState;
      const hipY = collisionMaterial?.userData.clothCollisionHipY;
      if (collisionState) {
        attachClothLegCollision(outlineMat, collisionState, hipY);
      }
      const outline = new THREE.SkinnedMesh(smoothGeo, outlineMat);
      outline.bind(mesh.skeleton, mesh.bindMatrix.clone());
      outline.frustumCulled = false;
      outline.userData.isOutline = true;
      outline.userData.outlineSource = mesh.uuid;
      outline.castShadow = false;
      outline.receiveShadow = false;
      parents.get(mesh)?.add(outline);
    } else {
      const outline = new THREE.Mesh(smoothGeo, outlineMat);
      outline.userData.isOutline = true;
      outline.userData.outlineSource = mesh.uuid;
      outline.castShadow = false;
      outline.receiveShadow = false;
      mesh.add(outline);
    }
  }
}

export class ModularCharacterAssembly {
  public readonly rig: HumanoidRig;
  public metrics: BodyMetrics;
  public faceLandmarks: FaceLandmarks;
  private slotGroups: Map<ModuleSlot, THREE.Group[]> = new Map();
  private lastSignature: Record<string, string> = {};
  private lastWireframe = false;
  private lightState: SceneLightState = DEFAULT_SCENE_LIGHT_STATE;
  private currentDeletedGlobalVerts: Uint8Array | null = null;
  private garmentPassSig = '';
  private garmentPass: MhPackPreparedPass | null = null;

  constructor(
    initialConfig: CharacterConfig,
    wireframe = false,
    lightState: SceneLightState = DEFAULT_SCENE_LIGHT_STATE
  ) {
    const style = getStyleModule(initialConfig.artStyle);
    this.rig = style.createRig();
    this.lightState = lightState;
    this.metrics = style.computeMetrics(initialConfig);
    this.faceLandmarks = style.computeFaceLandmarks(initialConfig, this.metrics.headRadius);
    this.lastWireframe = wireframe;
    if (style.placeRig) style.placeRig(this.rig, this.metrics, initialConfig);
    else resetRigToRestPose(this.rig, this.metrics);
    this.rebuildAll(initialConfig, wireframe);
  }

  public setLightState(lightState: SceneLightState, config: CharacterConfig, elapsed = 0): void {
    this.lightState = lightState;
    updateShaderUniformsOnTree(this.rig.root, config.shader, elapsed, lightState);
  }

  private clearSlot(slot: ModuleSlot): void {
    const existing = this.slotGroups.get(slot);
    if (!existing) return;
    for (const grp of existing) {
      grp.parent?.remove(grp);
      disposeGroup(grp);
    }
    this.slotGroups.set(slot, []);
  }

  private registerSlotGroup(slot: ModuleSlot, parent: THREE.Object3D, group: THREE.Group): void {
    parent.add(group);
    const list = this.slotGroups.get(slot) ?? [];
    list.push(group);
    this.slotGroups.set(slot, list);
  }

  private makeMat(spec: MaterialSpec, config: CharacterConfig, wireframe: boolean): THREE.Material {
    return createStyledMaterial(spec, config.shader, wireframe, this.lightState);
  }

  public syncConfig(config: CharacterConfig, wireframe: boolean, elapsed = 0): boolean {
    const style = getStyleModule(config.artStyle);
    const styleKey = `${config.artStyle}|${config.materials.polyDensity}|${config.materials.textureResolution}|${config.materials.textureFilter}|${config.materials.seamDetail}|${config.materials.handPaintedShading}|${config.shader.activeShader}|${config.shader.outlineEnabled}|${config.shader.outlineThickness}|${config.shader.outlineColor}|${wireframe}|wb=${style.rules.showWardrobe}`;
    const baseMesh = style.rules.baseMeshPreview && config.rig.showBaseMesh;
    const headConfig = baseMesh ? {
      ...config,
      accessories: { ...config.accessories, back: 'none' as const, headwear: 'none' as const, facewear: 'none' as const },
    } : config;
    const mh = config.mhpacks;
    const mhPackVer = getMhPacksAssetVersion();
    const effHairId = mh.enabled ? resolveEffectiveHairId(config) : null;
    const mhBodySig = mh.enabled
      ? `${mhPackVer}|${mh.skinId ?? ''}|${mh.proxyId ?? ''}|${JSON.stringify(mh.morphTargets)}|del:${[
          effHairId ?? '',
          mh.underwearId ?? '',
          mh.bottomId ?? '',
          mh.topId ?? '',
          mh.dressId ?? '',
          mh.suitId ?? '',
          mh.footwearId ?? '',
          mh.glovesId ?? '',
          mh.hatId ?? '',
          mh.eyewearId ?? '',
          mh.facewearId ?? '',
          (mh.extraClothes ?? []).map((c) => `${c.id}:${c.materialId ?? ''}`).join(','),
          mh.accessories.map((a) => a.id).join(','),
        ].join(';')}`
      : 'off';
    const hm08FaceBodySig = style.getHm08Support
      ? `${JSON.stringify(config.head)}|${config.eyes.eyeScale}|${config.eyes.eyeSpacing}|${config.eyes.eyeHeight}|${config.eyes.eyeRoundness}|${config.eyes.mouthScale}|${config.eyes.mouthWidth}|${config.eyes.mouthHeight}|${config.eyes.lipFullness}|${config.eyes.expression}|${config.eyes.mouthStyle}`
      : '';
    const mhHeadSig = mh.enabled
      ? `${mhPackVer}|${mh.eyebrowsId ?? ''}:${mh.eyebrowsMaterialId ?? ''}|${mh.eyelashesId ?? ''}:${mh.eyelashesMaterialId ?? ''}|${mh.eyesId ?? ''}:${mh.eyesMaterialId ?? ''}|${mh.teethId ?? ''}:${mh.teethMaterialId ?? ''}|${mh.tongueId ?? ''}:${mh.tongueMaterialId ?? ''}|${mh.facialhairId ?? ''}:${mh.facialhairMaterialId ?? ''}`
      : 'off';
    const mhHairSig = mh.enabled ? `${mhPackVer}|${effHairId ?? ''}:${mh.hairMaterialId ?? ''}|${config.hair.primaryColor}` : 'off';
    const extraClothSig = JSON.stringify(mh.extraClothes ?? []);
    const mhTopSig = mh.enabled ? `${mhPackVer}|${mh.topId ?? ''}:${mh.topMaterialId ?? ''}|${mh.suitId ?? ''}:${mh.suitMaterialId ?? ''}|${mh.dressId ?? ''}:${mh.dressMaterialId ?? ''}|${extraClothSig}` : 'off';
    const mhBottomSig = mh.enabled ? `${mhPackVer}|${mh.bottomId ?? ''}:${mh.bottomMaterialId ?? ''}|${mh.underwearId ?? ''}:${mh.underwearMaterialId ?? ''}|${extraClothSig}` : 'off';
    const mhFootSig = mh.enabled ? `${mhPackVer}|${mh.footwearId ?? ''}:${mh.footwearMaterialId ?? ''}|${extraClothSig}` : 'off';
    const mhAccSig = mh.enabled
      ? `${mhPackVer}|${mh.hatId ?? ''}:${mh.hatMaterialId ?? ''}|${mh.glovesId ?? ''}:${mh.glovesMaterialId ?? ''}|${mh.eyewearId ?? ''}:${mh.eyewearMaterialId ?? ''}|${mh.facewearId ?? ''}:${mh.facewearMaterialId ?? ''}|${JSON.stringify(mh.accessories)}|${extraClothSig}`
      : 'off';

    const bodyKey = `${styleKey}|${baseMesh}|${JSON.stringify(config.body)}|${JSON.stringify(config.mpfb2)}|${mhBodySig}|${hm08FaceBodySig}|${config.footwear.style}|${config.footwear.soleHeight}|${config.materials.skinRoughness}|${config.bottom.style}|${config.bottom.length}|${config.top.style}|${config.top.sleeveLength}|${config.accessories.hands}`;
    const headKey = `${bodyKey}|${JSON.stringify(config.head)}|${JSON.stringify(config.face)}|${JSON.stringify(config.eyes)}|${config.accessories.facewear}|${mhHeadSig}`;
    const hairKey = `${bodyKey}|${JSON.stringify(config.head)}|${JSON.stringify(config.hair)}|${config.eyes.eyeHeight}|${config.accessories.headwear}|${mhHairSig}|${config.seed}`;
    const topKey = `${bodyKey}|${JSON.stringify(config.top)}|${config.bottom.style}|${mhTopSig}`;
    const bottomKey = `${bodyKey}|${JSON.stringify(config.bottom)}|${config.top.style}|${config.top.fit}|${mhBottomSig}`;
    const footKey = `${bodyKey}|${JSON.stringify(config.footwear)}|${mhFootSig}`;
    const accKey = `${bodyKey}|${JSON.stringify(config.head)}|${JSON.stringify(config.accessories)}|${config.eyes.eyeSpacing}|${config.eyes.eyeHeight}|${config.eyes.eyeScale}|${config.hair.style}|${config.hair.volume}|${config.hair.length}|${config.top.fit}|${config.top.style}|${mhAccSig}`;

    const globalChanged = this.lastSignature.style !== styleKey || this.lastWireframe !== wireframe;
    const bodyChanged = globalChanged || this.lastSignature.body !== bodyKey;

    const needBody = bodyChanged;
    const needHead = bodyChanged || this.lastSignature.head !== headKey;
    const needHair = bodyChanged || this.lastSignature.hair !== hairKey;
    const needTop = bodyChanged || this.lastSignature.top !== topKey;
    const needBottom = bodyChanged || this.lastSignature.bottom !== bottomKey;
    const needFoot = bodyChanged || this.lastSignature.foot !== footKey;
    const needAcc = bodyChanged || this.lastSignature.acc !== accKey;

    const anyNeedsRebuild =
      needBody || needHead || needHair || needTop || needBottom || needFoot || needAcc;

    let anyRebuilt = false;

    if (anyNeedsRebuild) {
      const oldHipY = this.metrics.hipY;
      const poseSnapshot = captureRigPose(this.rig);

      if (bodyChanged || needHead) {
        this.metrics = style.computeMetrics(config);
      }
      if (needBody || needHead || needHair || needAcc) {
        this.faceLandmarks = style.computeFaceLandmarks(config, this.metrics.headRadius);
      }

      // Bind all new/updated SkinnedMeshes in canonical rest pose with fresh boneInverses
      if (style.placeRig) style.placeRig(this.rig, this.metrics, config);
      else resetRigToRestPose(this.rig, this.metrics);

      const hm08Support =
        config.mhpacks.enabled && style.getHm08Support
          ? style.getHm08Support(config, this.rig)
          : null;
      const allowMhWardrobe = Boolean(hm08Support);
      // The garment fit pass (clearance solvers + posed clearance) is by far the
      // most expensive part of a rebuild and depends only on body/outfit inputs.
      // Reuse the previous pass when those are unchanged (e.g. hair color, face,
      // or material-only tweaks) instead of refitting every garment every sync.
      const garmentPassSig = allowMhWardrobe
        ? `${styleKey}|${JSON.stringify(config.body)}|${JSON.stringify(config.mpfb2)}|${hm08FaceBodySig}|${config.rig.showBaseMesh}|${mhBodySig}`
        : '';
      let preparedMhPass: MhPackPreparedPass | undefined;
      if (allowMhWardrobe && hm08Support) {
        if (garmentPassSig !== this.garmentPassSig) {
          this.garmentPass = prepareMhPackGarmentPass(headConfig, hm08Support, 19158, this.rig);
          this.garmentPassSig = garmentPassSig;
        }
        preparedMhPass = this.garmentPass ?? undefined;
      } else {
        this.garmentPassSig = '';
        this.garmentPass = null;
      }
      this.currentDeletedGlobalVerts =
        style.getHm08Support && config.mhpacks.enabled
          ? preparedMhPass?.deletedGlobalVerts ?? collectMhPackDeletedGlobalVerts(headConfig)
          : null;

      if (needBody) {
        this.buildBody(config, wireframe);
        anyRebuilt = true;
      }
      if (needHead) {
        this.buildHead(headConfig, wireframe, hm08Support);
        anyRebuilt = true;
      }
      if (needHair) {
        this.buildHair(headConfig, wireframe, hm08Support);
        anyRebuilt = true;
      }
      if (needTop) {
        if (baseMesh || (!style.rules.showWardrobe && !allowMhWardrobe)) {
          this.clearSlot('top');
        } else if (hm08Support) {
          buildMhPackModuleSlot(
            this.createBuildContext(config, wireframe),
            'top',
            hm08Support,
            true,
            preparedMhPass
          );
        } else {
          this.buildTop(config, wireframe);
        }
        anyRebuilt = true;
      }
      if (needBottom) {
        if (baseMesh || (!style.rules.showWardrobe && !allowMhWardrobe)) {
          this.clearSlot('bottom');
        } else if (hm08Support) {
          buildMhPackModuleSlot(
            this.createBuildContext(config, wireframe),
            'bottom',
            hm08Support,
            true,
            preparedMhPass
          );
        } else {
          this.buildBottom(config, wireframe);
        }
        anyRebuilt = true;
      }
      if (needFoot) {
        if (baseMesh || (!style.rules.showWardrobe && !allowMhWardrobe)) {
          this.clearSlot('footwear');
        } else if (hm08Support) {
          buildMhPackModuleSlot(
            this.createBuildContext(config, wireframe),
            'footwear',
            hm08Support,
            true,
            preparedMhPass
          );
        } else {
          this.buildFootwear(config, wireframe);
        }
        anyRebuilt = true;
      }
      if (needAcc) {
        if (baseMesh || (!style.rules.showWardrobe && !allowMhWardrobe)) {
          this.clearSlot('accessories');
        } else if (hm08Support) {
          buildMhPackModuleSlot(
            this.createBuildContext(config, wireframe),
            'accessories',
            hm08Support,
            true,
            preparedMhPass
          );
        } else {
          this.buildAccessories(config, wireframe);
        }
        anyRebuilt = true;
      }

      // Restore active pose while keeping updated hipY ground clearance
      poseSnapshot.hipsPosition.y = this.metrics.hipY + (poseSnapshot.hipsPosition.y - oldHipY);
      restoreRigPose(this.rig, poseSnapshot);
    }

    this.lastSignature = {
      style: styleKey,
      body: bodyKey,
      head: headKey,
      hair: hairKey,
      top: topKey,
      bottom: bottomKey,
      foot: footKey,
      acc: accKey,
    };
    this.lastWireframe = wireframe;

    updateShaderUniformsOnTree(this.rig.root, config.shader, elapsed, this.lightState);
    this.rig.skeletonHelper.visible = config.rig.showSkeleton;
    return anyRebuilt;
  }

  public rebuildAll(config: CharacterConfig, wireframe: boolean): void {
    this.lastSignature = {};
    this.syncConfig(config, wireframe);
  }

  private buildBody(config: CharacterConfig, wireframe: boolean): void {
    const mod = getStyleModule(config.artStyle);
    const ctx = this.createBuildContext(config, wireframe);
    if (mod.buildBody) mod.buildBody(ctx);
    else buildBody(ctx);
  }
  private buildHead(config: CharacterConfig, wireframe: boolean, hm08Support: Hm08BodySupport | null = null): void {
    const mod = getStyleModule(config.artStyle);
    const ctx = this.createBuildContext(config, wireframe);
    if (mod.buildHead) mod.buildHead(ctx);
    else buildHead(ctx);
    if (hm08Support) {
      buildMhPackModuleSlot(ctx, 'head', hm08Support, false);
    }
  }
  private buildHair(config: CharacterConfig, wireframe: boolean, hm08Support: Hm08BodySupport | null = null): void {
    const ctx = this.createBuildContext(config, wireframe);
    if (hm08Support) {
      buildMhPackModuleSlot(ctx, 'hair', hm08Support, true);
      return;
    }
    buildHair(ctx);
  }
  private buildTop(config: CharacterConfig, wireframe: boolean): void {
    buildTop(this.createBuildContext(config, wireframe));
  }
  private buildBottom(config: CharacterConfig, wireframe: boolean): void {
    buildBottom(this.createBuildContext(config, wireframe));
  }
  private buildFootwear(config: CharacterConfig, wireframe: boolean): void {
    buildFootwear(this.createBuildContext(config, wireframe));
  }
  private buildAccessories(config: CharacterConfig, wireframe: boolean): void {
    this.clearSlot('accessories');

    const metrics = this.metrics;
    const context: AccessoryBuildContext = {
      config,
      rig: this.rig,
      metrics,
      landmarks: this.faceLandmarks,
      style: config.artStyle,
      poly: config.materials.polyDensity,
      radius: metrics.headRadius,
      faceWidth: config.head.faceWidth * (config.body.gender === 'feminine' ? 0.96 : 1),
      crownY: metrics.voxel ? metrics.headRadius * 0.96 : resolveHeadCenterY(config.head, metrics.headRadius),
      wireframe,
      goldMetalMat: this.makeMat(
        { color: '#E2B857', roughness: 0.24, metalness: 0.82 },
        config,
        wireframe
      ),
      makeMat: (spec, materialConfig, materialWireframe) =>
        this.makeMat(spec, materialConfig, materialWireframe),
      addOutline: (group, outlineConfig, scale) =>
        addOutlineCloneIfNeeded(group, outlineConfig, scale),
      register: (parent, group) => this.registerSlotGroup('accessories', parent, group),
    };

    buildHeadwear(context);
    buildEyewear(context);
    buildFacewear(context);
    buildEarrings(context);
    buildNeckwear(context);
    buildBack(context);
    buildBelt(context);
    buildHands(context);
  }

  private createBuildContext(config: CharacterConfig, wireframe: boolean): ModuleBuildContext {
    return {
      config,
      wireframe,
      rig: this.rig,
      metrics: this.metrics,
      landmarks: this.faceLandmarks,
      deletedGlobalVerts: this.currentDeletedGlobalVerts,
      makeMat: (spec, materialConfig, materialWireframe) =>
        this.makeMat(spec, materialConfig, materialWireframe),
      addOutline: (group, outlineConfig, scale) =>
        addOutlineCloneIfNeeded(group, outlineConfig, scale),
      register: (slot, parent, group) => this.registerSlotGroup(slot, parent, group),
      clear: (slot) => this.clearSlot(slot),
    };
  }

  public dispose(): void {
    for (const list of this.slotGroups.values()) {
      for (const g of list) {
        g.parent?.remove(g);
        disposeGroup(g);
      }
    }
    this.slotGroups.clear();
    this.rig.skeletonHelper.dispose();
  }
}
