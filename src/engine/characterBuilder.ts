import { resolveHeadCenterY } from '../core/headProfiles';
import * as THREE from 'three';
import { CharacterConfig } from '../types/character';
import { BodyMetrics } from './anatomy/bodyMetrics';
import { calibrateBodyColliders } from './anatomy/bodyCollisionPhysics';
import {
  applyBoneWeightOverridesToTree,
  clearBoneWeightHeatmapMaterials,
} from './anatomy/boneWeightTools';
import { FaceLandmarks } from './anatomy/landmarks';
import { shiftHex } from './colorUtils';
import {
  HumanoidRig,
  captureRigPose,
  resetRigToRestPose,
  restoreRigPose,
} from './rigSystem';
import {
  DEFAULT_CREATURE_PARAMS,
  shouldSuppressBottomWardrobe,
  shouldSuppressFootwearWardrobe,
} from './creature/creatureConfig';
import { getStyleModule } from './styles/registry';
import { Hm08BodySupport } from './styles/types';
import {
  buildMhPackModuleSlot,
  collectMhPackDeletedGlobalVerts,
  getMhPacksAssetVersion,
  prepareMhPackGarmentPass,
  resolveEffectiveHairId,
  resolveMhPackSkinTextures,
  buildExpandedRenderNormals,
  evaluateMhcloCompactPositions,
  type MhPackPreparedPass,
} from './mhpacks';
import { expandGarmentCompactWithMidpoints } from './mhpacks/garmentClearance';
import { getMpfb2BaseMesh, getMpfb2FullPositions, isMpfb2Ready } from './styles/mpfb2/data';
import {
  computeSeamlessNormals,
  evaluateMpfb2CompactAndFullPositions,
  getBakedMpfb2Body,
} from './styles/mpfb2/morph';
import { createMpfb2SkinTexture } from './styles/mpfb2/skinTexture';
import {
  Mpfb2GpuMorphController,
  type MhcloMorphMeta,
} from './styles/mpfb2/gpuMorphTargets';
import {
  buildBodyGeometrySignature,
  buildHm08FaceMorphSignature,
  buildSkinAppearanceSignature,
  classifyConfigChange,
} from './performance/dirtyClassifier';
import {
  DEFAULT_SCENE_LIGHT_STATE,
  MaterialSpec,
  SceneLightState,
  buildSmoothOutlineGeometry,
  createOutlineMaterial,
  createStyledMaterial,
  updateCustomShaderMaterials,
} from './shaderSystem';
import { updateShellFurUniforms } from './creature/shellFurSystem';
import { updateAnisotropicHairUniforms } from './creature/anisotropicHairShader';
import { disposeObject3D } from './dispose';
import {
  ClothCollisionState,
  attachClothLegCollision,
  updateClothLegCollision,
} from './garments/clothCollision';
import { updateBlinkLidMeshes } from './animation/faceAnimation';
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

export interface SyncConfigOptions {
  /** Worker-computed Catmull-Clark level-1 buffers to avoid main-thread subdivision. */
  precomputedSubdivision?: {
    compactPositions: Float32Array;
    renderPositions: Float32Array;
    renderNormals: Float32Array;
  };
  /** Worker-computed MakeHuman garment clearance geometries & occlusion mask. */
  precomputedGarmentPass?: MhPackPreparedPass;
  /** Force re-evaluation of dirty slots even if previous interactive preview ran. */
  forceSyncAfterInteractive?: boolean;
}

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
  private lastConfig: CharacterConfig | null = null;
  private lastWireframe = false;
  private lightState: SceneLightState = DEFAULT_SCENE_LIGHT_STATE;
  private currentDeletedGlobalVerts: Uint8Array | null = null;
  private garmentPassSig = '';
  private garmentPass: MhPackPreparedPass | null = null;
  private gpuMorph = new Mpfb2GpuMorphController();
  private interactiveAnchorConfig: CharacterConfig | null = null;
  private interactiveAnchorSig = '';
  private interactiveModifiedMeshes = false;
  private cachedCustomShaderMaterials: THREE.ShaderMaterial[] = [];
  private cachedClothCollisionStates: ClothCollisionState[] = [];
  private cachedBlinkLidMeshes: THREE.Mesh[] = [];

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
    this.rig.creatureProfile = initialConfig.creature ?? DEFAULT_CREATURE_PARAMS;
    if (style.placeRig) style.placeRig(this.rig, this.metrics, initialConfig);
    else resetRigToRestPose(this.rig, this.metrics);
    this.rebuildAll(initialConfig, wireframe);
  }

  private refreshRuntimeSceneCache(): void {
    const customShaders = new Set<THREE.ShaderMaterial>();
    const clothStates = new Set<ClothCollisionState>();
    const blinkLids: THREE.Mesh[] = [];

    this.rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.userData.blinkLid) {
        blinkLids.push(obj);
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (mat instanceof THREE.ShaderMaterial && mat.userData.isCustomShader) {
          customShaders.add(mat);
        }
        const clothState = mat.userData.clothCollisionState as ClothCollisionState | undefined;
        if (clothState) {
          clothStates.add(clothState);
        }
      }
    });

    this.cachedCustomShaderMaterials = Array.from(customShaders);
    this.cachedClothCollisionStates = Array.from(clothStates);
    this.cachedBlinkLidMeshes = blinkLids;
  }

  public updateShaderUniformsFast(
    shader: CharacterConfig['shader'],
    elapsed: number,
    lightState: SceneLightState = this.lightState
  ): void {
    updateCustomShaderMaterials(this.cachedCustomShaderMaterials, shader, elapsed, lightState);
    if (this.rig.creatureProfile?.skinPattern === 'fur') {
      updateShellFurUniforms(
        this.rig.root,
        elapsed,
        lightState?.keyDir,
        lightState?.keyColor,
        lightState?.rimColor
      );
    }
    if (
      this.rig.creatureProfile?.morphology === 'werewolf' ||
      this.rig.creatureProfile?.morphology === 'minotaur'
    ) {
      updateAnisotropicHairUniforms(
        this.rig.root,
        elapsed,
        lightState?.keyDir,
        lightState?.keyColor,
        lightState?.rimColor
      );
    }
  }

  public updateClothCollisionsFast(): void {
    const states = this.cachedClothCollisionStates;
    if (states.length === 0) return;
    for (let i = 0; i < states.length; i++) {
      updateClothLegCollision(states[i], this.rig, this.metrics);
    }
  }

  public updateBlinkLidsFast(config: CharacterConfig, time: number, force = false): void {
    updateBlinkLidMeshes(this.cachedBlinkLidMeshes, config, time, force);
  }

  public setLightState(lightState: SceneLightState, config: CharacterConfig, elapsed = 0): void {
    this.lightState = lightState;
    this.updateShaderUniformsFast(config.shader, elapsed, lightState);
  }

  public hasPendingInteractivePreview(): boolean {
    return this.gpuMorph.hasActiveSession() || this.interactiveModifiedMeshes;
  }

  public beginInteractiveSession(anchorConfig: CharacterConfig): void {
    this.interactiveAnchorConfig = anchorConfig;
    this.interactiveAnchorSig = `${this.lastSignature.body ?? ''}|${this.lastSignature.head ?? ''}`;
    this.gpuMorph.prewarmBaseAnchor(anchorConfig, this.interactiveAnchorSig);
  }

  public resetInteractiveSession(): void {
    this.gpuMorph.reset(this.rig.root);
    this.interactiveAnchorConfig = null;
    this.interactiveAnchorSig = '';
  }

  /**
   * Direct zero-rebuild material update for skin roughness slider.
   */
  public updateSkinRoughnessDirect(roughness: number): void {
    this.rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj.userData.isOutline) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat.userData?.spec?.isSkin) continue;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.roughness = roughness;
        } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uRoughness) {
          mat.uniforms.uRoughness.value = roughness;
        }
      }
    });
  }

  /**
   * Direct zero-rebuild skin texture & head-skin tint update for MPFB2 skin color,
   * basewear, and face makeup controls (avoids geometry & garment rebuilds).
   */
  public updateMpfb2SkinAppearanceDirect(config: CharacterConfig): boolean {
    if (config.artStyle !== 'mpfb2' || !isMpfb2Ready(config.mpfb2.rigPreset)) return false;
    if (config.mhpacks.enabled && config.mhpacks.skinId) return false;
    const packSkin = resolveMhPackSkinTextures(config);
    if (packSkin) return false;

    const skinTex = createMpfb2SkinTexture(config);
    const plainColor = new THREE.Color(config.body.skinColor);
    const lidColor = new THREE.Color(shiftHex(config.body.skinColor, -0.04));
    let updatedBody = false;

    this.rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj.userData.isOutline) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat.userData?.spec?.isSkin) continue;
        if (obj.name === 'MPFB2_Body' || obj.name.startsWith('MHProxy_')) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.map = skinTex;
            mat.roughness = config.materials.skinRoughness;
            mat.needsUpdate = true;
          } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uMap) {
            mat.uniforms.uMap.value = skinTex;
            if (mat.uniforms.uRoughness) {
              mat.uniforms.uRoughness.value = config.materials.skinRoughness;
            }
          }
          updatedBody = true;
        } else {
          const targetCol = obj.userData.blinkLid ? plainColor : lidColor;
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.color.copy(targetCol);
            mat.roughness = config.materials.skinRoughness;
          } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uColor) {
            (mat.uniforms.uColor.value as THREE.Color).copy(targetCol);
          }
        }
      }
    });

    if (updatedBody) {
      this.lastSignature.skin = buildSkinAppearanceSignature(config);
      this.lastConfig = config;
    }
    return updatedBody;
  }

  /**
   * Direct zero-rebuild color update for iris, limbal ring, and 3D eyebrows.
   */
  public updateEyeColorsDirect(config: CharacterConfig): boolean {
    const irisColor = new THREE.Color(config.eyes.eyeColor);
    const limbalColor = new THREE.Color(shiftHex(config.eyes.eyeColor, -0.32));
    const browColor = new THREE.Color(config.eyes.eyebrowColor);
    let touched = false;

    this.rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj.userData.isOutline) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        const role = mat.userData?.role;
        if (role !== 'iris' && role !== 'limbal' && role !== 'eyebrow') continue;
        const c = role === 'iris' ? irisColor : role === 'limbal' ? limbalColor : browColor;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.color.copy(c);
        } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uColor) {
          (mat.uniforms.uColor.value as THREE.Color).copy(c);
        }
        touched = true;
      }
    });

    if (touched) {
      this.lastConfig = config;
    }
    return touched;
  }

  /**
   * Interactive drag preview path (< 0.05 ms via GPU morph targets, or ~2 ms
   * via in-place Level-0 vertex update + linear mhclo refit without BVH/clearance).
   */
  public applyInteractivePreview(
    config: CharacterConfig,
    wireframe: boolean,
    elapsed = 0
  ): boolean {
    const prev = this.lastConfig;
    const cls = classifyConfigChange(prev, config);

    if (cls.poseOnly) {
      this.rig.skeletonHelper.visible = config.rig.showSkeleton;
      this.lastConfig = config;
      return false;
    }
    if (cls.shaderUniformOnly) {
      this.updateShaderUniformsFast(config.shader, elapsed, this.lightState);
      this.lastConfig = config;
      return false;
    }
    if (cls.skinRoughnessOnly) {
      this.updateSkinRoughnessDirect(config.materials.skinRoughness);
      this.lastConfig = config;
      return false;
    }
    if (cls.eyeColorOnly && this.updateEyeColorsDirect(config)) {
      return false;
    }
    if (cls.skinAppearanceOnly && this.updateMpfb2SkinAppearanceDirect(config)) {
      return false;
    }

    // Pillar 4: GPU Morph Targets for any single numeric MPFB2/hm08 morph slider!
    if (config.artStyle === 'mpfb2' && isMpfb2Ready(config.mpfb2.rigPreset)) {
      const anchor = this.interactiveAnchorConfig ?? prev;
      const anchorCls = anchor ? classifyConfigChange(anchor, config) : cls;
      const singleDiff = anchorCls.singleSliderDiff ?? cls.singleSliderDiff;

      if (singleDiff) {
        const anchorCfg = anchor ?? config;
        const activated = this.gpuMorph.activateSession(
          this.rig.root,
          anchorCfg,
          singleDiff.path,
          this.interactiveAnchorSig,
          singleDiff.nextValue - singleDiff.prevValue
        );
        if (activated && this.gpuMorph.applyValue(this.rig.root, config)) {
          this.interactiveModifiedMeshes = true;
          this.lastConfig = config;
          this.updateShaderUniformsFast(config.shader, elapsed, this.lightState);
          return true;
        }
      }

      // Pillar 1 fallback: fast in-place Level-0 + linear mhclo preview (skips Catmull-Clark L1 & BVH clearance)
      if (this.applyMpfb2InPlaceFastPreview(config)) {
        this.interactiveModifiedMeshes = true;
        this.lastConfig = config;
        this.updateShaderUniformsFast(config.shader, elapsed, this.lightState);
        return true;
      }
    }

    // Procedural lightweight styles (lowpoly, anime, chibi, voxel, etc.) sync fast directly
    return this.syncConfig(config, wireframe, elapsed);
  }

  /**
   * Updates `MPFB2_Body` (when L0) and all active MakeHuman garment meshes
   * in-place using linear `mhclo` evaluation without BVH/clearance or disposal.
   */
  private applyMpfb2InPlaceFastPreview(config: CharacterConfig): boolean {
    if (!isMpfb2Ready(config.mpfb2.rigPreset)) return false;
    const base = getMpfb2BaseMesh();
    const fast = evaluateMpfb2CompactAndFullPositions(config, undefined, { skipRigBones: true });

    let updatedAny = false;
    let bodyMatchedL0 = false;
    const l0VertCount = base.renderToCompact.length;

    this.rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj.userData.isOutline) return;

      if (obj.name === 'MPFB2_Body') {
        const posAttr = obj.geometry.attributes.position as THREE.BufferAttribute | undefined;
        const normAttr = obj.geometry.attributes.normal as THREE.BufferAttribute | undefined;
        if (posAttr && normAttr && posAttr.count === l0VertCount) {
          const compactNormals = computeSeamlessNormals(fast.compactPositions, base.compactIndices);
          const posArr = posAttr.array as Float32Array;
          const normArr = normAttr.array as Float32Array;
          const r2c = base.renderToCompact;
          for (let ri = 0; ri < l0VertCount; ri++) {
            const ci = r2c[ri];
            const ro = ri * 3;
            const co = ci * 3;
            posArr[ro] = fast.compactPositions[co];
            posArr[ro + 1] = fast.compactPositions[co + 1];
            posArr[ro + 2] = fast.compactPositions[co + 2];
            normArr[ro] = compactNormals[co];
            normArr[ro + 1] = compactNormals[co + 1];
            normArr[ro + 2] = compactNormals[co + 2];
          }
          posAttr.needsUpdate = true;
          normAttr.needsUpdate = true;
          bodyMatchedL0 = true;
          updatedAny = true;
        }
      } else if (obj.userData.mhcloMorphMeta) {
        const meta = obj.userData.mhcloMorphMeta as MhcloMorphMeta;
        const posAttr = obj.geometry.attributes.position as THREE.BufferAttribute | undefined;
        const normAttr = obj.geometry.attributes.normal as THREE.BufferAttribute | undefined;
        if (!posAttr || !normAttr || posAttr.count !== meta.renderToCompact.length) return;
        const baseCompact = evaluateMhcloCompactPositions(
          meta.binding,
          fast.fullPositions,
          undefined,
          getMpfb2FullPositions()
        );
        const expandedCompact = expandGarmentCompactWithMidpoints(baseCompact, meta.midpointParents);
        const renderNormals = buildExpandedRenderNormals(
          expandedCompact,
          meta.compactTriangles,
          meta.renderToCompact
        );
        const posArr = posAttr.array as Float32Array;
        const normArr = normAttr.array as Float32Array;
        const r2c = meta.renderToCompact;
        const cCount = expandedCompact.length / 3;
        for (let ri = 0; ri < r2c.length; ri++) {
          const ci = r2c[ri];
          if (ci < 0 || ci >= cCount) continue;
          const ro = ri * 3;
          const co = ci * 3;
          posArr[ro] = expandedCompact[co];
          posArr[ro + 1] = expandedCompact[co + 1];
          posArr[ro + 2] = expandedCompact[co + 2];
        }
        normArr.set(renderNormals);
        posAttr.needsUpdate = true;
        normAttr.needsUpdate = true;
        updatedAny = true;
      }
    });

    return bodyMatchedL0 && updatedAny;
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

  /**
   * Computes whether `syncConfig` will require heavy MPFB2 subdivision or MakeHuman
   * garment clearance, so `StudioViewportEngine` can dispatch it to the Web Worker.
   */
  public analyzeHeavyWorkNeeded(
    config: CharacterConfig,
    wireframe: boolean,
    forceAfterInteractive = false
  ): {
    needsWorker: boolean;
    needsSubdivisionL1: boolean;
    needsGarmentPass: boolean;
  } {
    if (config.artStyle !== 'mpfb2' || !isMpfb2Ready(config.mpfb2.rigPreset)) {
      return { needsWorker: false, needsSubdivisionL1: false, needsGarmentPass: false };
    }

    const sigs = this.computeSignatures(config, wireframe);
    const globalChanged =
      this.lastSignature.style !== sigs.styleKey || this.lastWireframe !== wireframe;
    const bodyGeomChanged =
      forceAfterInteractive || globalChanged || this.lastSignature.bodyGeom !== sigs.bodyGeomKey;
    const faceMorphChanged =
      forceAfterInteractive || this.lastSignature.faceMorph !== sigs.hm08FaceBodySig;

    const needsSubdivisionL1 =
      (bodyGeomChanged || faceMorphChanged) && config.mpfb2.subdivisionLevel === 1;
    const needsGarmentPass =
      config.mhpacks.enabled &&
      !config.rig.showBaseMesh &&
      (forceAfterInteractive || sigs.garmentPassSig !== this.garmentPassSig);

    return {
      needsWorker: needsSubdivisionL1 || needsGarmentPass,
      needsSubdivisionL1,
      needsGarmentPass,
    };
  }

  private computeSignatures(config: CharacterConfig, wireframe: boolean) {
    const style = getStyleModule(config.artStyle);
    const styleKey = `${config.artStyle}|${config.materials.polyDensity}|${config.materials.textureResolution}|${config.materials.textureFilter}|${config.materials.seamDetail}|${config.materials.handPaintedShading}|${config.shader.activeShader}|${config.shader.outlineEnabled}|${config.shader.outlineThickness}|${config.shader.outlineColor}|${wireframe}|wb=${style.rules.showWardrobe}`;
    const baseMesh = style.rules.baseMeshPreview && config.rig.showBaseMesh;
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
    const hm08FaceBodySig = style.getHm08Support ? buildHm08FaceMorphSignature(config) : '';
    const mhHeadSig = mh.enabled
      ? `${mhPackVer}|${mh.eyebrowsId ?? ''}:${mh.eyebrowsMaterialId ?? ''}|${mh.eyelashesId ?? ''}:${mh.eyelashesMaterialId ?? ''}|${mh.eyesId ?? ''}:${mh.eyesMaterialId ?? ''}|${mh.teethId ?? ''}:${mh.teethMaterialId ?? ''}|${mh.tongueId ?? ''}:${mh.tongueMaterialId ?? ''}|${mh.facialhairId ?? ''}:${mh.facialhairMaterialId ?? ''}`
      : 'off';
    const mhHairSig = mh.enabled
      ? `${mhPackVer}|${effHairId ?? ''}:${mh.hairMaterialId ?? ''}|${config.hair.primaryColor}`
      : 'off';
    const extraClothSig = JSON.stringify(mh.extraClothes ?? []);
    const mhTopSig = mh.enabled
      ? `${mhPackVer}|${mh.topId ?? ''}:${mh.topMaterialId ?? ''}|${mh.suitId ?? ''}:${mh.suitMaterialId ?? ''}|${mh.dressId ?? ''}:${mh.dressMaterialId ?? ''}|${extraClothSig}`
      : 'off';
    const mhBottomSig = mh.enabled
      ? `${mhPackVer}|${mh.bottomId ?? ''}:${mh.bottomMaterialId ?? ''}|${mh.underwearId ?? ''}:${mh.underwearMaterialId ?? ''}|${extraClothSig}`
      : 'off';
    const mhFootSig = mh.enabled
      ? `${mhPackVer}|${mh.footwearId ?? ''}:${mh.footwearMaterialId ?? ''}|${extraClothSig}`
      : 'off';
    const mhAccSig = mh.enabled
      ? `${mhPackVer}|${mh.hatId ?? ''}:${mh.hatMaterialId ?? ''}|${mh.glovesId ?? ''}:${mh.glovesMaterialId ?? ''}|${mh.eyewearId ?? ''}:${mh.eyewearMaterialId ?? ''}|${mh.facewearId ?? ''}:${mh.facewearMaterialId ?? ''}|${JSON.stringify(mh.accessories)}|${extraClothSig}`
      : 'off';

    const bodyGeomPart = buildBodyGeometrySignature(config);
    const skinSig = buildSkinAppearanceSignature(config);
    const headGarmentsActive = Boolean(
      mh.enabled && (mh.hatId || mh.eyewearId || mh.facewearId)
    );

    // Geometry-only body key (excludes posture, skinColor, basewear, skinRoughness!)
    const bodyGeomKey = `${styleKey}|${baseMesh}|${bodyGeomPart}|${JSON.stringify(config.mpfb2)}|${mhBodySig}|${config.footwear.style}|${config.footwear.soleHeight}|${config.bottom.style}|${config.bottom.length}|${config.top.style}|${config.top.sleeveLength}|${config.accessories.hands}`;
    // Full body slot key includes face morphs on hm08 + skin appearance
    const bodyKey = `${bodyGeomKey}|${hm08FaceBodySig}|${skinSig}|${config.materials.skinRoughness}`;
    const headKey = `${bodyGeomKey}|${hm08FaceBodySig}|${skinSig}|${JSON.stringify(config.head)}|${JSON.stringify(config.face)}|${JSON.stringify(config.eyes)}|${config.accessories.facewear}|${mhHeadSig}`;
    const hairKey = `${bodyGeomKey}|${hm08FaceBodySig}|${JSON.stringify(config.head)}|${JSON.stringify(config.hair)}|${config.eyes.eyeHeight}|${config.accessories.headwear}|${mhHairSig}|${config.seed}`;
    // Body garments depend on bodyGeomKey, NEVER on face morphs or skin color/roughness!
    const topKey = `${bodyGeomKey}|${JSON.stringify(config.top)}|${config.bottom.style}|${mhTopSig}`;
    const bottomKey = `${bodyGeomKey}|${JSON.stringify(config.bottom)}|${config.top.style}|${config.top.fit}|${mhBottomSig}`;
    const footKey = `${bodyGeomKey}|${JSON.stringify(config.footwear)}|${mhFootSig}`;
    const accKey = `${bodyGeomKey}|${headGarmentsActive ? hm08FaceBodySig : ''}|${JSON.stringify(config.head)}|${JSON.stringify(config.accessories)}|${config.eyes.eyeSpacing}|${config.eyes.eyeHeight}|${config.eyes.eyeScale}|${config.hair.style}|${config.hair.volume}|${config.hair.length}|${config.top.fit}|${config.top.style}|${mhAccSig}`;

    const garmentPassSig =
      mh.enabled && style.getHm08Support
        ? `${styleKey}|${bodyGeomPart}|${JSON.stringify(config.mpfb2)}|${headGarmentsActive ? hm08FaceBodySig : ''}|${config.rig.showBaseMesh}|${mhBodySig}`
        : '';

    return {
      style,
      styleKey,
      baseMesh,
      hm08FaceBodySig,
      skinSig,
      bodyGeomKey,
      bodyKey,
      headKey,
      hairKey,
      topKey,
      bottomKey,
      footKey,
      accKey,
      garmentPassSig,
    };
  }

  public syncConfig(
    config: CharacterConfig,
    wireframe: boolean,
    elapsed = 0,
    options?: SyncConfigOptions
  ): boolean {
    this.rig.creatureProfile = config.creature ?? DEFAULT_CREATURE_PARAMS;
    const forceAfterInteractive = Boolean(
      options?.forceSyncAfterInteractive || this.interactiveModifiedMeshes
    );

    // Direct zero-rebuild fast paths when not recovering from interactive preview
    if (!forceAfterInteractive && this.lastConfig && this.lastWireframe === wireframe) {
      const cls = classifyConfigChange(this.lastConfig, config);
      if (cls.poseOnly) {
        this.rig.skeletonHelper.visible = config.rig.showSkeleton;
        this.lastConfig = config;
        return false;
      }
      if (cls.shaderUniformOnly) {
        this.updateShaderUniformsFast(config.shader, elapsed, this.lightState);
        this.rig.skeletonHelper.visible = config.rig.showSkeleton;
        this.lastConfig = config;
        return false;
      }
      if (cls.skinRoughnessOnly) {
        this.updateSkinRoughnessDirect(config.materials.skinRoughness);
        this.lastSignature.body = this.computeSignatures(config, wireframe).bodyKey;
        this.lastConfig = config;
        return false;
      }
      if (cls.eyeColorOnly && this.updateEyeColorsDirect(config)) {
        const s = this.computeSignatures(config, wireframe);
        this.lastSignature.head = s.headKey;
        this.lastConfig = config;
        return false;
      }
      if (cls.skinAppearanceOnly && this.updateMpfb2SkinAppearanceDirect(config)) {
        const s = this.computeSignatures(config, wireframe);
        this.lastSignature.body = s.bodyKey;
        this.lastSignature.head = s.headKey;
        this.lastConfig = config;
        return false;
      }
    }

    // Clear active GPU morph influences before canonical buffers swap in
    this.gpuMorph.reset(this.rig.root);
    this.gpuMorph.invalidateCache();
    this.interactiveModifiedMeshes = false;

    // Seed MPFB2 bake cache with Worker-computed Catmull-Clark L1 buffers when available
    if (
      options?.precomputedSubdivision &&
      config.artStyle === 'mpfb2' &&
      isMpfb2Ready(config.mpfb2.rigPreset)
    ) {
      getBakedMpfb2Body(config, undefined, {
        precomputedSubdivision: options.precomputedSubdivision,
      });
    }

    const sigs = this.computeSignatures(config, wireframe);
    const {
      style,
      styleKey,
      baseMesh,
      hm08FaceBodySig,
      skinSig,
      bodyGeomKey,
      bodyKey,
      headKey,
      hairKey,
      topKey,
      bottomKey,
      footKey,
      accKey,
      garmentPassSig,
    } = sigs;

    const headConfig = baseMesh
      ? {
          ...config,
          accessories: {
            ...config.accessories,
            back: 'none' as const,
            headwear: 'none' as const,
            facewear: 'none' as const,
          },
        }
      : config;

    const globalChanged = this.lastSignature.style !== styleKey || this.lastWireframe !== wireframe;
    const bodyGeomChanged =
      forceAfterInteractive || globalChanged || this.lastSignature.bodyGeom !== bodyGeomKey;
    const bodyChanged =
      bodyGeomChanged || this.lastSignature.body !== bodyKey;

    const needBody = bodyChanged;
    const needHead = bodyGeomChanged || this.lastSignature.head !== headKey;
    const needHair = bodyGeomChanged || this.lastSignature.hair !== hairKey;
    // Garments only rebuild when body geometry or garment inputs change (NOT on face-only or skin-only changes!)
    const needTop = bodyGeomChanged || this.lastSignature.top !== topKey;
    const needBottom = bodyGeomChanged || this.lastSignature.bottom !== bottomKey;
    const needFoot = bodyGeomChanged || this.lastSignature.foot !== footKey;
    const needAcc = bodyGeomChanged || this.lastSignature.acc !== accKey;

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

      let preparedMhPass: MhPackPreparedPass | undefined;
      if (allowMhWardrobe && hm08Support) {
        if (options?.precomputedGarmentPass) {
          this.garmentPass = options.precomputedGarmentPass;
          this.garmentPassSig = garmentPassSig;
        } else if (forceAfterInteractive || garmentPassSig !== this.garmentPassSig) {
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
        if (
          baseMesh ||
          shouldSuppressBottomWardrobe(config.creature) ||
          (!style.rules.showWardrobe && !allowMhWardrobe)
        ) {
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
        if (
          baseMesh ||
          shouldSuppressFootwearWardrobe(config.creature) ||
          (!style.rules.showWardrobe && !allowMhWardrobe)
        ) {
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

      // Apply any non-destructive bone-group weight corrections onto freshly built SkinnedMeshes
      applyBoneWeightOverridesToTree(this.rig.root, this.rig.skeleton, config.rig.boneWeightOverrides);

      // Calibrate tapered limb capsules & torso ellipsoids when body geometry changed
      if (bodyGeomChanged || globalChanged) {
        calibrateBodyColliders(this.rig, this.metrics, !config.rig.showBaseMesh);
      }

      // Restore active pose while keeping updated hipY ground clearance
      poseSnapshot.hipsPosition.y = this.metrics.hipY + (poseSnapshot.hipsPosition.y - oldHipY);
      restoreRigPose(this.rig, poseSnapshot);
      this.refreshRuntimeSceneCache();
    }

    this.lastSignature = {
      style: styleKey,
      bodyGeom: bodyGeomKey,
      faceMorph: hm08FaceBodySig,
      skin: skinSig,
      body: bodyKey,
      head: headKey,
      hair: hairKey,
      top: topKey,
      bottom: bottomKey,
      foot: footKey,
      acc: accKey,
    };
    this.lastConfig = config;
    this.lastWireframe = wireframe;

    this.updateShaderUniformsFast(config.shader, elapsed, this.lightState);
    this.rig.skeletonHelper.visible = config.rig.showSkeleton;
    return anyRebuilt;
  }

  public rebuildAll(config: CharacterConfig, wireframe: boolean): void {
    this.lastSignature = {};
    this.lastConfig = null;
    this.garmentPassSig = '';
    this.garmentPass = null;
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
    this.gpuMorph.reset(this.rig.root);
    this.gpuMorph.invalidateCache();
    clearBoneWeightHeatmapMaterials(this.rig.root);
    for (const list of this.slotGroups.values()) {
      for (const g of list) {
        g.parent?.remove(g);
        disposeGroup(g);
      }
    }
    this.slotGroups.clear();
    this.cachedCustomShaderMaterials = [];
    this.cachedClothCollisionStates = [];
    this.cachedBlinkLidMeshes = [];
    this.rig.skeletonHelper.dispose();
  }
}
