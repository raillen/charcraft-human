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
    const bodyKey = `${styleKey}|${baseMesh}|${JSON.stringify(config.body)}|${config.footwear.style}|${config.footwear.soleHeight}|${config.materials.skinRoughness}|${config.bottom.style}|${config.bottom.length}|${config.top.style}|${config.top.sleeveLength}|${config.accessories.hands}`;
    const headKey = `${bodyKey}|${JSON.stringify(config.head)}|${JSON.stringify(config.face)}|${JSON.stringify(config.eyes)}|${config.accessories.facewear}`;
    const hairKey = `${bodyKey}|${JSON.stringify(config.head)}|${JSON.stringify(config.hair)}|${config.eyes.eyeHeight}|${config.accessories.headwear}|${config.seed}`;
    const topKey = `${bodyKey}|${JSON.stringify(config.top)}|${config.bottom.style}`;
    const bottomKey = `${bodyKey}|${JSON.stringify(config.bottom)}|${config.top.style}|${config.top.fit}`;
    const footKey = `${bodyKey}|${JSON.stringify(config.footwear)}`;
    const accKey = `${bodyKey}|${JSON.stringify(config.head)}|${JSON.stringify(config.accessories)}|${config.eyes.eyeSpacing}|${config.eyes.eyeHeight}|${config.eyes.eyeScale}|${config.hair.style}|${config.hair.volume}|${config.hair.length}|${config.top.fit}|${config.top.style}`;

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

      if (needBody) {
        this.buildBody(config, wireframe);
        anyRebuilt = true;
      }
      if (needHead) {
        this.buildHead(headConfig, wireframe);
        anyRebuilt = true;
      }
      if (needHair) {
        this.buildHair(headConfig, wireframe);
        anyRebuilt = true;
      }
      if (needTop) {
        if (baseMesh || !style.rules.showWardrobe) this.clearSlot('top');
        else this.buildTop(config, wireframe);
        anyRebuilt = true;
      }
      if (needBottom) {
        if (baseMesh || !style.rules.showWardrobe) this.clearSlot('bottom');
        else this.buildBottom(config, wireframe);
        anyRebuilt = true;
      }
      if (needFoot) {
        if (baseMesh || !style.rules.showWardrobe) this.clearSlot('footwear');
        else this.buildFootwear(config, wireframe);
        anyRebuilt = true;
      }
      if (needAcc) {
        if (baseMesh || !style.rules.showWardrobe) this.clearSlot('accessories');
        else this.buildAccessories(config, wireframe);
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
  private buildHead(config: CharacterConfig, wireframe: boolean): void {
    const mod = getStyleModule(config.artStyle);
    const ctx = this.createBuildContext(config, wireframe);
    if (mod.buildHead) mod.buildHead(ctx);
    else buildHead(ctx);
  }
  private buildHair(config: CharacterConfig, wireframe: boolean): void {
    buildHair(this.createBuildContext(config, wireframe));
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
