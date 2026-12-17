import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AnimationCheckState,
  BoneWeightDebugState,
  BoneWeightGroupStats,
  CameraPresetId,
  CharacterConfig,
  LightingPresetId,
  ModelStats,
  RigIkTelemetry,
  ViewportSettings,
} from '../types/character';
import {
  DEFAULT_ANIMATION_CHECK_STATE,
  DEFAULT_BONE_WEIGHT_DEBUG_STATE,
} from '../core/catalog';
import { ModularCharacterAssembly } from './characterBuilder';
import { getStyleModule } from './styles/registry';
import { applyHandGrip, evaluateRigPose, getExtraArmOutward, updateRigTwist } from './rigSystem';
import {
  getPoseCollisionSettings,
  measureTorsoUpperLimbValidation,
  PoseObstacle,
  resolvePoseCollisions,
} from './anatomy/poseCollision';
import { TorsoArmCollisionOverlay } from './anatomy/collisionOverlay';
import {
  applyBoneWeightOverridesToTree,
  clearBoneWeightHeatmapMaterials,
  updateBoneWeightHeatmapOnTree,
} from './anatomy/boneWeightTools';
import { isAnimationCheckActive, measureRigIkTelemetry } from './animation/procedural';
import {
  evaluateLoadedCinevvaClipOnRig,
  getCinevvaClipInfo,
  getLoadedCinevvaClip,
  loadCinevvaCatalogBrowser,
  loadCinevvaClip,
} from './animation/cinevva';
import { getLoadedMhPackBvhPose } from './mhpacks';
import {
  DEFAULT_SCENE_LIGHT_STATE,
  SceneLightState,
} from './shaderSystem';
import { createContactShadowTexture, disposeTextureCache } from './textureGenerator';
import { disposeObject3D } from './dispose';
import { computeMeshStats } from './sceneStats';
import { applySecondaryMotion, createMotionState, hairMotionTarget, stepHairMotion } from './secondaryMotion';
import { classifyConfigChange } from './performance/dirtyClassifier';
import { CharacterBakeWorkerClient } from './workers/bakeWorkerClient';
import { getMpfb2AssetVersion, getMpfb2BaseMesh, getMpfb2FullPositions, isMpfb2Ready } from './styles/mpfb2/data';
import { evaluateMpfb2CompactAndFullPositions, getBakedMpfb2Body } from './styles/mpfb2/morph';
import { getMpfb2StaticSupportWeights } from './styles/mpfb2';
import { placeMpfb2Rig } from './styles/mpfb2/rigAdapter';
import { captureRigPose, restoreRigPose } from './rigSystem';
import type { Hm08BodySupport } from './styles/types';

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class StudioViewportEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private perspCamera: THREE.PerspectiveCamera;
  private orthoCamera: THREE.OrthographicCamera;
  private activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private controls: OrbitControls;

  private keyLight: THREE.DirectionalLight;
  private fillLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private gridHelper: THREE.GridHelper;
  private axesHelper: THREE.AxesHelper;
  private contactShadow: THREE.Mesh;
  private shadowCatcher: THREE.Mesh;
  private collisionOverlay: TorsoArmCollisionOverlay;
  private envTexture: THREE.Texture | null = null;

  public character: ModularCharacterAssembly;
  private currentConfig: CharacterConfig;
  private currentViewport: ViewportSettings;
  private poseObstacles: readonly PoseObstacle[] = [];
  private animationCheckState: AnimationCheckState = structuredClone(DEFAULT_ANIMATION_CHECK_STATE);
  private boneWeightDebugState: BoneWeightDebugState = { ...DEFAULT_BONE_WEIGHT_DEBUG_STATE };
  private lastWeightOverrideSig = '{}';
  private lastBoneWeightStats: BoneWeightGroupStats = {
    affectedVertices: 0,
    totalVertices: 0,
    avgWeight: 0,
    maxWeight: 0,
    matchedBoneNames: [],
  };

  private isSoftwareGl: boolean;
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private continuousRunning = false;
  private disposed = false;
  private hasRenderedBody = false;
  private lastW = 0;
  private lastH = 0;

  private lastTickMs = 0;
  private animTime = 0;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private workerPrewarmTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPrewarmKey = '';
  private syncToken = 0;
  private interactiveDragActive = false;
  private interactiveDirty = false;
  private interactiveRafId: number | null = null;
  private bakeWorker = new CharacterBakeWorkerClient();
  private perfMetrics: {
    lastInteractiveMs: number;
    lastWorkerBakeMs: number;
    lastWorkerPhases: Record<string, number> | null;
    interactivePreviewCount: number;
    fastPathSkipCount: number;
    workerFinalizeCount: number;
    syncRebuildCount: number;
  } = {
    lastInteractiveMs: 0,
    lastWorkerBakeMs: 0,
    lastWorkerPhases: null,
    interactivePreviewCount: 0,
    fastPathSkipCount: 0,
    workerFinalizeCount: 0,
    syncRebuildCount: 0,
  };
  private motionState = createMotionState();
  private lightState: SceneLightState = {
    keyDir: DEFAULT_SCENE_LIGHT_STATE.keyDir.clone(),
    keyColor: DEFAULT_SCENE_LIGHT_STATE.keyColor.clone(),
    fillSkyColor: DEFAULT_SCENE_LIGHT_STATE.fillSkyColor.clone(),
    fillGroundColor: DEFAULT_SCENE_LIGHT_STATE.fillGroundColor.clone(),
    rimColor: DEFAULT_SCENE_LIGHT_STATE.rimColor.clone(),
    keyIntensity: DEFAULT_SCENE_LIGHT_STATE.keyIntensity,
    ambientIntensity: DEFAULT_SCENE_LIGHT_STATE.ambientIntensity,
  };

  // Smooth camera transition state (reusable pre-allocated vectors)
  private camTransitionActive = false;
  private camTargetPos = new THREE.Vector3();
  private camTargetLook = new THREE.Vector3();
  private _box = new THREE.Box3();
  private _size = new THREE.Vector3();
  private _center = new THREE.Vector3();

  private onStatsCallback: (stats: ModelStats) => void;
  private resizeObserver: ResizeObserver;

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
  };

  private readonly handleContextRestored = (): void => {
    this.requestRender();
  };

  constructor(
    container: HTMLElement,
    initialConfig: CharacterConfig,
    initialViewport: ViewportSettings,
    onStats: (stats: ModelStats) => void
  ) {
    this.container = container;
    this.currentConfig = initialConfig;
    this.currentViewport = initialViewport;
    this.onStatsCallback = onStats;
    this.isSoftwareGl = detectSoftwareWebGL();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const aspect = w / h;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.lastW = w;
    this.lastH = h;
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && initialViewport.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Roll helpers follow whatever pose/clip code ran this frame (after the scene's
    // world-matrix update, before skeletons upload their bone matrices).
    this.scene.onBeforeRender = () => {
      if (this.character) {
        const r = this.currentConfig.rig;
        const bendy = !r.externalClipId && r.isPlaying && r.animation !== 'none' ? r.bendyStrength : 0;
        updateRigTwist(this.character.rig, true, bendy);
      }
    };

    // Studio RoomEnvironment PMREM reflections (runs on both GPU & software WebGL)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envTexture = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environment = this.envTexture;
    roomEnv.dispose();
    pmrem.dispose();

    // Cameras
    this.perspCamera = new THREE.PerspectiveCamera(36, aspect, 0.08, 100);
    const frustum = 2.85;
    this.orthoCamera = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2,
      (frustum * aspect) / 2,
      frustum / 2,
      -frustum / 2,
      0.08,
      100
    );
    this.activeCamera =
      initialViewport.projection === 'orthographic' ? this.orthoCamera : this.perspCamera;

    this.perspCamera.position.set(1.75, 1.48, 3.65);
    this.orthoCamera.position.copy(this.perspCamera.position);

    // Controls
    this.controls = new OrbitControls(this.activeCamera, this.renderer.domElement);
    this.controls.target.set(0, 1.0, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 12;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.addEventListener('start', () => {
      this.camTransitionActive = false;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
    });

    // Three-point Studio Lighting Rig (warm key, cool hemisphere fill, crisp rim)
    this.fillLight = new THREE.HemisphereLight(0xdce8ff, 0x7c746b, initialViewport.ambientIntensity);
    this.scene.add(this.fillLight);

    this.keyLight = new THREE.DirectionalLight(0xfff4e4, initialViewport.keyLightIntensity);
    this.keyLight.position.set(2.8, 4.6, 3.4);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 14;
    this.keyLight.shadow.camera.left = -2.2;
    this.keyLight.shadow.camera.right = 2.2;
    this.keyLight.shadow.camera.top = 2.6;
    this.keyLight.shadow.camera.bottom = -1.2;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xc2dcff, 0.75);
    this.rimLight.position.set(-2.6, 2.8, -3.0);
    this.scene.add(this.rimLight);

    // Grounded Contact Shadow Disc (always visible on both GPU and software WebGL)
    const contactMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.contactShadow = new THREE.Mesh(new THREE.CircleGeometry(0.68, 32), contactMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.004;
    this.scene.add(this.contactShadow);

    // Real PCF shadow catcher plane for GPU shadows
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.22 });
    this.shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), shadowMat);
    this.shadowCatcher.rotation.x = -Math.PI / 2;
    this.shadowCatcher.position.y = 0.001;
    this.shadowCatcher.receiveShadow = true;
    this.scene.add(this.shadowCatcher);

    // Real-time 3D Torso ↔ Upper-Limb collision inspector overlay
    this.collisionOverlay = new TorsoArmCollisionOverlay();
    this.scene.add(this.collisionOverlay.group);

    // Grid & Axes
    this.gridHelper = new THREE.GridHelper(6, 12, 0x9aa3b2, 0xd1d6df);
    this.gridHelper.position.y = 0;
    this.scene.add(this.gridHelper);

    this.axesHelper = new THREE.AxesHelper(1.2);
    this.axesHelper.visible = initialViewport.showAxes;
    this.scene.add(this.axesHelper);

    // Build Modular Character with active lighting state
    this.character = new ModularCharacterAssembly(
      initialConfig,
      initialViewport.wireframe,
      this.lightState
    );
    this.scene.add(this.character.rig.root);

    this.applyViewportSettings(initialViewport);
    this.evaluatePoseNow();
    this.frameCharacter(false);
    this.emitStats();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.activeCamera);
    }

    // Synchronous first paint so canvas is immediately populated on load
    this.controls.update();
    this.renderer.render(this.scene, this.activeCamera);

    // Handle WebGL context loss and restore cleanly
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // ResizeObserver for split-pane resizing
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.updateLoopState();
    void this.ensureStyleAssets(initialConfig);
  }

  public async ensureStyleAssets(config: CharacterConfig = this.currentConfig): Promise<void> {
    const mod = getStyleModule(config.artStyle);
    const clipId = config.rig.externalClipId;
    const hadClipBefore = clipId ? Boolean(getLoadedCinevvaClip(clipId)) : true;
    let loadedStyleNew = false;
    try {
      loadedStyleNew = await (mod.ensureAssets ? mod.ensureAssets(config) : Promise.resolve(false));
    } catch (err) {
      console.warn('[polyforge] Failed to load style assets:', err);
      loadedStyleNew = false;
    }
    if (clipId && !hadClipBefore) {
      await loadCinevvaCatalogBrowser()
        .then(() => loadCinevvaClip(clipId))
        .catch(() => null);
    }
    if (this.disposed) return;
    const active = this.currentConfig;
    if (getStyleModule(active.artStyle).id !== mod.id) return;
    const clipArrived = Boolean(clipId && !hadClipBefore && getLoadedCinevvaClip(clipId));
    if (!loadedStyleNew && !clipArrived && this.hasRenderedBody) return;

    const shouldFrame = !this.hasRenderedBody;
    this.hasRenderedBody = true;
    if (loadedStyleNew || shouldFrame) {
      this.character.rebuildAll(active, this.currentViewport.wireframe);
      this.refreshBoneWeightVisualization();
    }
    this.evaluatePoseNow();
    if (shouldFrame) {
      this.frameCharacter(false);
    }
    this.emitStats();
    this.updateLoopState();
    this.controls.update();
    this.renderer.render(this.scene, this.activeCamera);
    this.scheduleBakeWorkerPrewarm(active);
  }

  private scheduleBakeWorkerPrewarm(config: CharacterConfig): void {
    if (
      this.disposed ||
      !this.bakeWorker.isAvailable() ||
      config.artStyle !== 'mpfb2' ||
      !isMpfb2Ready(config.mpfb2.rigPreset)
    ) {
      return;
    }
    const subLevel: 0 | 1 = config.mpfb2.subdivisionLevel === 1 ? 1 : 0;
    const prewarmKey = `${config.mpfb2.rigPreset}|sub${subLevel}|v${getMpfb2AssetVersion()}`;
    if (this.lastPrewarmKey === prewarmKey) return;
    this.lastPrewarmKey = prewarmKey;

    if (this.workerPrewarmTimer !== null) {
      clearTimeout(this.workerPrewarmTimer);
    }
    this.workerPrewarmTimer = setTimeout(() => {
      this.workerPrewarmTimer = null;
      if (this.disposed || this.interactiveDragActive) return;
      const active = this.currentConfig;
      if (active.artStyle !== 'mpfb2' || !isMpfb2Ready(active.mpfb2.rigPreset)) return;
      const base = getMpfb2BaseMesh();
      const activeSub: 0 | 1 = active.mpfb2.subdivisionLevel === 1 ? 1 : 0;
      const staticWeights = getMpfb2StaticSupportWeights(active, this.character.rig, activeSub);
      const support: Hm08BodySupport | null = staticWeights
        ? {
            fullPositions: getMpfb2FullPositions(),
            baseFullPositions: getMpfb2FullPositions(),
            globalToCompact: base.globalToCompact,
            globalCanonicalWeights: staticWeights.globalCanonicalWeights,
            boneNames: staticWeights.boneNames,
            bodySurface: {
              positions: base.positions,
              triangles: base.compactIndices,
              compactWeights: staticWeights.compactWeights,
              compactToGlobal: base.compactToGlobal,
              subdivisionLevel: activeSub,
            },
          }
        : null;
      this.bakeWorker.prewarm({
        baseKey: `mpfb2-v${getMpfb2AssetVersion()}`,
        base,
        weightsKey: `${active.mpfb2.rigPreset}|sub${activeSub}|v${getMpfb2AssetVersion()}`,
        support,
      });
    }, 350);
  }

  public getPerformanceMetrics() {
    return {
      ...this.perfMetrics,
      workerAvailable: this.bakeWorker.isAvailable(),
      lastWorkerError: this.bakeWorker.getLastError(),
      interactiveDragActive: this.interactiveDragActive,
    };
  }

  /**
   * Begins or ends an interactive slider/color drag session.
   * During drag: cancels background high-res worker jobs and runs rAF-paced
   * GPU morph / Level-0 in-place previews. On release: dispatches the canonical
   * high-quality Catmull-Clark L1 + BVH garment clearance bake to the Web Worker.
   */
  public setInteractiveDrag(active: boolean, latestConfig?: CharacterConfig): void {
    if (latestConfig) {
      this.currentConfig = latestConfig;
    }
    if (active) {
      this.interactiveDragActive = true;
      if (this.syncTimer !== null) {
        clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      this.syncToken++;
      this.bakeWorker.cancelPending();
      this.character.beginInteractiveSession(this.currentConfig);
      return;
    }

    this.interactiveDragActive = false;
    if (this.interactiveRafId !== null) {
      cancelAnimationFrame(this.interactiveRafId);
      this.interactiveRafId = null;
    }

    const needsFinalize =
      this.interactiveDirty || this.character.hasPendingInteractivePreview();
    this.interactiveDirty = false;
    if (needsFinalize) {
      void this.applyConfigWhenAssetsReady(true);
    } else {
      this.character.resetInteractiveSession();
    }
  }

  /**
   * Load any style/wardrobe assets the latest config needs *before* syncing the
   * character. Dispatches heavy MPFB2 L1 subdivision & MakeHuman garment
   * clearance to the Web Worker so the main thread stays interactive.
   */
  private async applyConfigWhenAssetsReady(forceAfterInteractive = false): Promise<void> {
    const token = ++this.syncToken;
    const config = this.currentConfig;
    const mod = getStyleModule(config.artStyle);
    let loadedNew = false;
    try {
      loadedNew = mod.ensureAssets ? await mod.ensureAssets(config) : false;
    } catch {
      loadedNew = false;
    }
    // A newer config arrived or user resumed dragging while loading: yield cleanly.
    if (this.disposed || token !== this.syncToken || this.interactiveDragActive) return;

    const active = this.currentConfig;
    let precomputedSubdivision:
      | {
          compactPositions: Float32Array;
          renderPositions: Float32Array;
          renderNormals: Float32Array;
        }
      | undefined;
    let precomputedGarmentPass = undefined;

    const work = this.character.analyzeHeavyWorkNeeded(
      active,
      this.currentViewport.wireframe,
      forceAfterInteractive || loadedNew
    );

    if (
      work.needsWorker &&
      this.bakeWorker.isAvailable() &&
      active.artStyle === 'mpfb2' &&
      isMpfb2Ready(active.mpfb2.rigPreset)
    ) {
      const base = getMpfb2BaseMesh();
      const subLevel: 0 | 1 = work.needsSubdivisionL1 ? 1 : 0;
      const staticWeights = getMpfb2StaticSupportWeights(active, this.character.rig, subLevel);

      // Compute L0 morph positions ONCE: when garments need posed clearance we use
      // getBakedMpfb2Body(L0) for both positions and rest-pose bone placement;
      // otherwise we skip all 50 bone projections completely.
      let compactPositionsL0: Float32Array;
      let fullPositions: Float32Array;
      let savedPose: ReturnType<typeof captureRigPose> | null = null;
      if (work.needsGarmentPass) {
        savedPose = captureRigPose(this.character.rig);
        const bakedL0 = getBakedMpfb2Body(active, undefined, { forceSubdivisionLevel: 0 });
        compactPositionsL0 = bakedL0.compactPositions;
        fullPositions = bakedL0.fullPositions;
        placeMpfb2Rig(this.character.rig, bakedL0);
        this.character.rig.root.updateMatrixWorld(true);
      } else {
        const fast = evaluateMpfb2CompactAndFullPositions(active, undefined, { skipRigBones: true });
        compactPositionsL0 = fast.compactPositions;
        fullPositions = fast.fullPositions;
      }

      let supportForWorker: Hm08BodySupport | null = null;
      if (staticWeights) {
        supportForWorker = {
          fullPositions,
          baseFullPositions: getMpfb2FullPositions(),
          globalToCompact: base.globalToCompact,
          globalCanonicalWeights: staticWeights.globalCanonicalWeights,
          boneNames: staticWeights.boneNames,
          bodySurface: {
            positions: compactPositionsL0,
            triangles: base.compactIndices,
            compactWeights: staticWeights.compactWeights,
            compactToGlobal: base.compactToGlobal,
            subdivisionLevel: subLevel,
          },
        };
      }

      const workerPromise = this.bakeWorker.runFullBakePass({
        config: active,
        baseKey: `mpfb2-v${getMpfb2AssetVersion()}`,
        base,
        weightsKey: `${active.mpfb2.rigPreset}|sub${subLevel}|v${getMpfb2AssetVersion()}`,
        support: supportForWorker,
        compactPositionsL0,
        fullPositions,
        baseFullPositions: getMpfb2FullPositions(),
        runSubdivisionL1: work.needsSubdivisionL1,
        includeGarments: work.needsGarmentPass,
        rig: work.needsGarmentPass ? this.character.rig : undefined,
        totalGlobalVertices: base.totalGlobalVertices,
      });

      if (savedPose) {
        restoreRigPose(this.character.rig, savedPose);
      }

      const workerOutput = await workerPromise;
      if (this.disposed || token !== this.syncToken || this.interactiveDragActive) return;

      if (workerOutput) {
        precomputedSubdivision = workerOutput.subdivision;
        precomputedGarmentPass = workerOutput.garmentPass;
        this.perfMetrics.lastWorkerBakeMs = Math.round(workerOutput.elapsedMs * 100) / 100;
        this.perfMetrics.lastWorkerPhases = workerOutput.phaseTimings ?? null;
        this.perfMetrics.workerFinalizeCount++;
      }
    }

    if (this.disposed || token !== this.syncToken || this.interactiveDragActive) return;

    if (loadedNew && this.hasRenderedBody && !precomputedSubdivision && !precomputedGarmentPass) {
      this.character.rebuildAll(active, this.currentViewport.wireframe);
      this.perfMetrics.syncRebuildCount++;
    } else {
      const rebuilt = this.character.syncConfig(
        active,
        this.currentViewport.wireframe,
        this.animTime,
        {
          precomputedSubdivision,
          precomputedGarmentPass,
          forceSyncAfterInteractive: forceAfterInteractive || loadedNew,
        }
      );
      if (rebuilt) this.perfMetrics.syncRebuildCount++;
    }
    this.syncBoneWeightOverridesLive(active);
    this.refreshBoneWeightVisualization();
    this.evaluatePoseNow();
    this.emitStats();
    this.updateLoopState();
    this.requestRender();
    // Handles first framing and late-arriving animation clips; style assets are
    // already loaded so this does not trigger another garment pass.
    void this.ensureStyleAssets(active);
  }

  public updateCharacter(
    config: CharacterConfig,
    options?: { interactive?: boolean }
  ): void {
    const prev = this.currentConfig;
    this.currentConfig = config;
    this.syncBoneWeightOverridesLive(config);

    const cls = classifyConfigChange(prev, config);
    const isInteractive = Boolean(options?.interactive || this.interactiveDragActive);

    // Zero-rebuild fast paths: execute immediately on the current tick without timer or worker
    if (cls.poseOnly) {
      this.character.rig.skeletonHelper.visible = config.rig.showSkeleton;
      this.perfMetrics.fastPathSkipCount++;
      this.evaluatePoseNow();
      this.updateLoopState();
      this.requestRender();
      return;
    }

    if (cls.shaderUniformOnly) {
      this.character.updateShaderUniformsFast(
        config.shader,
        this.animTime,
        this.lightState
      );
      this.perfMetrics.fastPathSkipCount++;
      this.requestRender();
      return;
    }

    if (cls.skinRoughnessOnly) {
      this.character.updateSkinRoughnessDirect(config.materials.skinRoughness);
      this.perfMetrics.fastPathSkipCount++;
      this.requestRender();
      return;
    }

    if (cls.eyeColorOnly && this.character.updateEyeColorsDirect(config)) {
      this.perfMetrics.fastPathSkipCount++;
      this.requestRender();
      return;
    }

    // Interactive drag path: rAF-coalesced GPU morph targets / Level-0 in-place preview (no 60ms delay!)
    if (isInteractive) {
      this.interactiveDirty = true;
      if (this.syncTimer !== null) {
        clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      if (this.interactiveRafId === null) {
        this.interactiveRafId = requestAnimationFrame(() => {
          this.interactiveRafId = null;
          if (this.disposed) return;
          const t0 = performance.now();
          this.character.applyInteractivePreview(
            this.currentConfig,
            this.currentViewport.wireframe,
            this.animTime
          );
          this.evaluatePoseNow();
          this.perfMetrics.lastInteractiveMs =
            Math.round((performance.now() - t0) * 100) / 100;
          this.perfMetrics.interactivePreviewCount++;
          if (!this.continuousRunning && !this.isSoftwareGl && !this.renderBusy) {
            this.controls.update();
            this.renderer.render(this.scene, this.activeCamera);
          } else {
            this.requestRender();
          }
        });
      }
      return;
    }

    if (cls.skinAppearanceOnly && this.character.updateMpfb2SkinAppearanceDirect(config)) {
      this.perfMetrics.fastPathSkipCount++;
      this.requestRender();
      return;
    }

    // Discrete edit (preset, randomize, numeric entry, undo/redo): dispatch immediately to async Worker pipeline
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      if (this.disposed || this.interactiveDragActive) return;
      void this.applyConfigWhenAssetsReady(false);
    }, 16);
    this.evaluatePoseNow();
    this.updateLoopState();
    this.requestRender();
  }

  private syncBoneWeightOverridesLive(config: CharacterConfig): void {
    const sig = JSON.stringify(config.rig.boneWeightOverrides ?? {});
    if (sig === this.lastWeightOverrideSig) return;
    this.lastWeightOverrideSig = sig;
    applyBoneWeightOverridesToTree(
      this.character.rig.root,
      this.character.rig.skeleton,
      config.rig.boneWeightOverrides
    );
    if (this.boneWeightDebugState.enabled) {
      this.refreshBoneWeightVisualization();
    }
  }

  private refreshBoneWeightVisualization(): void {
    this.lastBoneWeightStats = updateBoneWeightHeatmapOnTree(
      this.character.rig.root,
      this.character.rig.skeleton,
      this.boneWeightDebugState
    );
  }

  public setAnimationCheck(state: AnimationCheckState): void {
    this.animationCheckState = {
      enabled: state.enabled,
      mode: state.mode,
      regions: { ...state.regions },
      showCollisionOverlay: Boolean(state.showCollisionOverlay),
    };
    this.evaluatePoseNow();
    this.updateLoopState();
    if (!this.continuousRunning && !this.renderBusy) {
      this.controls.update();
      this.renderer.render(this.scene, this.activeCamera);
    } else {
      this.requestRender();
    }
  }

  public setBoneWeightDebug(state: BoneWeightDebugState): BoneWeightGroupStats {
    this.boneWeightDebugState = { ...state };
    this.refreshBoneWeightVisualization();
    if (!this.continuousRunning && !this.renderBusy) {
      this.controls.update();
      this.renderer.render(this.scene, this.activeCamera);
    } else {
      this.requestRender();
    }
    return this.lastBoneWeightStats;
  }

  public getBoneWeightStats(): BoneWeightGroupStats {
    return this.lastBoneWeightStats;
  }

  public getIkTelemetry(): RigIkTelemetry {
    const includeClothing = !this.currentConfig.rig.showBaseMesh;
    const margin = this.currentConfig.rig.collisionMargin;
    return measureRigIkTelemetry(
      this.character.rig,
      this.character.metrics,
      includeClothing,
      margin
    );
  }

  public getCurrentConfig(): CharacterConfig {
    return this.currentConfig;
  }

  /** Read-only development inspection of mesh ownership and current world bounds. */
  public inspectRig(): Array<{
    name: string;
    type: string;
    material: string;
    color?: string;
    parent?: string;
    vertices: number;
    hasMap: boolean;
    bindY: number;
    bindX: number;
    geometryY: [number, number];
    geometryX: [number, number];
    geometryZ: [number, number];
    secondaryFlex?: number;
    slot?: string;
    min: [number, number, number];
    max: [number, number, number];
  }> {
    this.character.rig.root.updateMatrixWorld(true);
    const rows: ReturnType<StudioViewportEngine['inspectRig']> = [];
    this.character.rig.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.userData.isOutline) return;
      const box = new THREE.Box3().setFromObject(object);
      const material = Array.isArray(object.material) ? object.material[0] : object.material;
      let parent: THREE.Object3D | null = object;
      let slot: string | undefined;
      while (parent) {
        if (typeof parent.userData.moduleSlot === 'string') slot = parent.userData.moduleSlot;
        parent = parent.parent;
      }
      rows.push({
        name: object.name,
        type: object.type,
        material: material.type,
        color: material instanceof THREE.MeshStandardMaterial
          ? `#${material.color.getHexString()}`
          : material instanceof THREE.ShaderMaterial && material.uniforms.uColor?.value instanceof THREE.Color
            ? `#${material.uniforms.uColor.value.getHexString()}`
            : undefined,
        parent: object.parent?.name || object.parent?.type,
        vertices: object.geometry.attributes.position?.count ?? 0,
        hasMap: Boolean(material instanceof THREE.ShaderMaterial ? material.uniforms.uHasMap?.value : material instanceof THREE.MeshStandardMaterial && material.map),
        bindY: object instanceof THREE.SkinnedMesh ? object.bindMatrix.elements[13] : 0,
        bindX: object instanceof THREE.SkinnedMesh ? object.bindMatrix.elements[12] : 0,
        geometryX: (() => {
          object.geometry.computeBoundingBox();
          return [object.geometry.boundingBox?.min.x ?? 0, object.geometry.boundingBox?.max.x ?? 0];
        })(),
        geometryY: (() => [object.geometry.boundingBox?.min.y ?? 0, object.geometry.boundingBox?.max.y ?? 0])(),
        geometryZ: (() => [object.geometry.boundingBox?.min.z ?? 0, object.geometry.boundingBox?.max.z ?? 0])(),
        secondaryFlex: typeof object.userData.secondaryFlex === 'number' ? object.userData.secondaryFlex : undefined,
        slot,
        min: box.min.toArray(),
        max: box.max.toArray(),
      });
    });
    return rows;
  }

  public getRendererInfo(): {
    isSoftwareGl: boolean;
    unmaskedRenderer: string;
    pixelRatio: number;
    width: number;
    height: number;
  } {
    const gl = this.renderer.getContext();
    let unmaskedRenderer = 'WebGL';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      unmaskedRenderer = String(gl.getParameter(param) || 'WebGL');
    } catch {
      unmaskedRenderer = 'WebGL';
    }
    return {
      isSoftwareGl: this.isSoftwareGl,
      unmaskedRenderer,
      pixelRatio: this.renderer.getPixelRatio(),
      width: this.lastW,
      height: this.lastH,
    };
  }

  public setCameraPresetImmediate(preset: CameraPresetId): void {
    this.setCameraPreset(preset);
    this.activeCamera.position.copy(this.camTargetPos);
    this.controls.target.copy(this.camTargetLook);
    this.controls.update();
    this.camTransitionActive = false;
    this.renderer.render(this.scene, this.activeCamera);
  }

  public focusOn(
    part: 'head' | 'neck' | 'handL' | 'handR' | 'torso' | 'armL',
    distance = 0.6,
    fromBack = false
  ): void {
    const rig = this.character.rig;
    const bone =
      part === 'head' ? rig.head
      : part === 'neck' ? rig.neck
      : part === 'handL' ? rig.handL
      : part === 'handR' ? rig.handR
      : part === 'armL' ? rig.upperArmL
      : rig.hips;
    rig.root.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    bone.getWorldPosition(p);
    this.controls.target.copy(p);
    const dz = fromBack ? -distance : distance;
    this.activeCamera.position.set(p.x + distance * 0.5, p.y + distance * 0.2, p.z + dz);
    this.controls.update();
    this.camTransitionActive = false;
    this.renderer.render(this.scene, this.activeCamera);
  }

  public setAnimTimeImmediate(timeSec: number): void {
    this.animTime = Math.max(0, timeSec);
    this.motionState = createMotionState();
    const steps = Math.min(240, Math.ceil(this.animTime * 60));
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * this.animTime;
      const target = hairMotionTarget(this.currentConfig, t);
      stepHairMotion(this.motionState, target.x, target.z, 1 / 60);
    }
    this.evaluatePoseNow(0);
    this.character.updateShaderUniformsFast(
      this.currentConfig.shader,
      this.animTime,
      this.lightState
    );
    this.controls.update();
    this.renderer.render(this.scene, this.activeCamera);
  }

  public previewBlink(timeSec: number): void {
    this.continuousRunning = false;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.character.updateBlinkLidsFast(this.currentConfig, Math.max(0, timeSec), true);
    this.character.rig.root.updateMatrixWorld(true);
    this.renderer.render(this.scene, this.activeCamera);
  }

  public benchmarkBuildAndRender(config: CharacterConfig): {
    buildTimeMs: number;
    renderTimeMs: number;
    stats: ModelStats;
  } {
    this.currentConfig = config;
    this.motionState = createMotionState();
    const t0 = performance.now();
    this.character.rebuildAll(config, this.currentViewport.wireframe);
    this.evaluatePoseNow();
    const t1 = performance.now();
    this.controls.update();
    this.renderer.render(this.scene, this.activeCamera);
    const gl = this.renderer.getContext();
    gl.finish?.();
    const t2 = performance.now();

    const stats = computeMeshStats(this.character.rig.root, config.shader.outlineEnabled);
    this.onStatsCallback(stats);
    return {
      buildTimeMs: Math.round((t1 - t0) * 100) / 100,
      renderTimeMs: Math.round((t2 - t1) * 100) / 100,
      stats,
    };
  }

  public applyViewportSettings(vp: ViewportSettings): void {
    const prevWireframe = this.currentViewport.wireframe;
    const prevGridSize = this.currentViewport.gridSize;
    this.currentViewport = vp;

    if (vp.transparentBg) {
      this.scene.background = null;
      this.renderer.setClearColor(0x000000, 0);
    } else {
      const bg = new THREE.Color(vp.backgroundColor);
      this.scene.background = bg;
      this.renderer.setClearColor(bg, 1);
    }

    if (prevGridSize !== vp.gridSize) {
      this.scene.remove(this.gridHelper);
      this.gridHelper.dispose();
      const isDarkBg = new THREE.Color(vp.backgroundColor).getHSL({ h: 0, s: 0, l: 0 }).l < 0.35;
      this.gridHelper = new THREE.GridHelper(
        vp.gridSize,
        vp.gridSize * 2,
        isDarkBg ? 0x4b5563 : 0x9aa3b2,
        isDarkBg ? 0x262c36 : 0xd0d5de
      );
      this.scene.add(this.gridHelper);
    }
    this.gridHelper.visible = vp.showGrid;
    this.axesHelper.visible = vp.showAxes;

    const wantOrtho = vp.projection === 'orthographic';
    const isOrtho = this.activeCamera === this.orthoCamera;
    if (wantOrtho !== isOrtho) {
      const prevCam = this.activeCamera;
      this.activeCamera = wantOrtho ? this.orthoCamera : this.perspCamera;
      this.activeCamera.position.copy(prevCam.position);
      this.activeCamera.quaternion.copy(prevCam.quaternion);
      this.controls.object = this.activeCamera;
      this.handleResize();
    }

    this.controls.autoRotate = !this.isSoftwareGl && vp.autoRotate;
    this.controls.autoRotateSpeed = 2.0;

    this.applyLightingPreset(vp.lightingPreset, vp.keyLightIntensity, vp.ambientIntensity, vp.environmentIntensity);

    this.renderer.shadowMap.enabled = !this.isSoftwareGl && vp.shadowsEnabled;
    this.keyLight.castShadow = !this.isSoftwareGl && vp.shadowsEnabled;
    this.contactShadow.visible = vp.shadowsEnabled;

    if (prevWireframe !== vp.wireframe) {
      this.character.syncConfig(this.currentConfig, vp.wireframe, this.animTime);
      this.emitStats();
    }

    this.updateLoopState();
    this.requestRender();
  }

  private applyLightingPreset(
    preset: LightingPresetId,
    keyMult: number,
    ambMult: number,
    envMult: number
  ): void {
    this.scene.environmentIntensity = envMult;
    if (preset === 'warm') {
      this.keyLight.color.setHex(0xffd6a5);
      this.keyLight.position.set(3.4, 3.2, 2.8);
      this.fillLight.color.setHex(0xc8d8ff);
      this.fillLight.groundColor.setHex(0x6b4f3b);
      this.rimLight.color.setHex(0xffb775);
      this.rimLight.intensity = 0.95;
    } else if (preset === 'cool') {
      this.keyLight.color.setHex(0xe0f2fe);
      this.keyLight.position.set(-2.4, 4.4, 3.2);
      this.fillLight.color.setHex(0xbae6fd);
      this.fillLight.groundColor.setHex(0x334155);
      this.rimLight.color.setHex(0x7dd3fc);
      this.rimLight.intensity = 1.05;
    } else if (preset === 'dramatic') {
      this.keyLight.color.setHex(0xfff1dc);
      this.keyLight.position.set(3.8, 3.6, 1.2);
      this.fillLight.color.setHex(0x475569);
      this.fillLight.groundColor.setHex(0x1e293b);
      this.rimLight.color.setHex(0x93c5fd);
      this.rimLight.intensity = 1.35;
    } else if (preset === 'flat') {
      this.keyLight.color.setHex(0xffffff);
      this.keyLight.position.set(0.5, 4.0, 4.0);
      this.fillLight.color.setHex(0xffffff);
      this.fillLight.groundColor.setHex(0xd4d4d8);
      this.rimLight.intensity = 0.3;
    } else {
      this.keyLight.color.setHex(0xfff4e4);
      this.keyLight.position.set(2.8, 4.6, 3.4);
      this.fillLight.color.setHex(0xdce8ff);
      this.fillLight.groundColor.setHex(0x7c746b);
      this.rimLight.color.setHex(0xc2dcff);
      this.rimLight.intensity = 0.75;
    }
    this.keyLight.intensity = keyMult;
    this.fillLight.intensity = ambMult;

    // Sync active studio lighting preset into all custom GLSL shaders
    this.lightState.keyDir.copy(this.keyLight.position).normalize();
    this.lightState.keyColor.copy(this.keyLight.color);
    this.lightState.fillSkyColor.copy(this.fillLight.color);
    this.lightState.fillGroundColor.copy(this.fillLight.groundColor);
    this.lightState.rimColor.copy(this.rimLight.color);
    this.lightState.keyIntensity = keyMult;
    this.lightState.ambientIntensity = ambMult;
    if (this.character) {
      this.character.setLightState(this.lightState, this.currentConfig, this.animTime);
    }
  }

  public setCameraPreset(preset: CameraPresetId): void {
    const h = this.character.metrics.totalHeight;
    const midY = h * 0.54;
    const headY =
      this.character.metrics.hipY +
      this.character.metrics.torsoHeight +
      this.character.metrics.neckHeight +
      this.character.metrics.headRadius * 0.9;
    const dist = Math.max(3.1, h * 2.18);

    if (preset === 'front') {
      this.camTargetPos.set(0, midY + 0.1, dist);
      this.camTargetLook.set(0, midY, 0);
    } else if (preset === 'back') {
      this.camTargetPos.set(0, midY + 0.1, -dist);
      this.camTargetLook.set(0, midY, 0);
    } else if (preset === 'side') {
      this.camTargetPos.set(dist, midY + 0.1, 0.01);
      this.camTargetLook.set(0, midY, 0);
    } else if (preset === 'top') {
      this.camTargetPos.set(0, dist * 1.15, 0.35);
      this.camTargetLook.set(0, midY * 0.85, 0);
    } else if (preset === 'face') {
      this.camTargetPos.set(0.18, headY + 0.04, 1.05);
      this.camTargetLook.set(0, headY, 0);
    } else {
      this.camTargetPos.set(dist * 0.44, midY + 0.28, dist * 0.88);
      this.camTargetLook.set(0, midY, 0);
    }

    if (this.isSoftwareGl) {
      this.activeCamera.position.copy(this.camTargetPos);
      this.controls.target.copy(this.camTargetLook);
      this.controls.update();
      this.camTransitionActive = false;
      this.requestRender();
    } else {
      this.camTransitionActive = true;
      this.requestRender();
    }
  }

  public frameCharacter(animate = true): void {
    this._box.setFromObject(this.character.rig.root);
    if (this._box.isEmpty()) {
      this.setCameraPreset('threeQuarter');
      return;
    }
    this._box.getSize(this._size);
    this._box.getCenter(this._center);
    const maxDim = Math.max(this._size.y, this._size.x, 1.25);
    const dist = maxDim * 2.18;

    this.camTargetLook.set(0, this._center.y + 0.05, 0);
    this.camTargetPos.set(dist * 0.42, this._center.y + maxDim * 0.16, dist * 0.9);

    if (!animate || this.isSoftwareGl) {
      this.activeCamera.position.copy(this.camTargetPos);
      this.controls.target.copy(this.camTargetLook);
      this.controls.update();
      this.camTransitionActive = false;
      this.requestRender();
    } else {
      this.camTransitionActive = true;
      this.requestRender();
    }
  }

  public setPoseObstacles(obstacles: readonly PoseObstacle[]): void {
    this.poseObstacles = obstacles;
    this.evaluatePoseNow();
    this.requestRender();
  }

  private evaluatePoseNow(motionDt = 1 / 60): void {
    const r = this.currentConfig.rig;
    const isProceduralPlaying = !r.externalClipId && r.isPlaying && r.animation !== 'none';
    // During procedural animations, let the animation's expressive finger grip (fists for combat,
    // open palm for wave) show unless the user moved the grip slider away from the neutral default (0.14).
    const DEFAULT_NEUTRAL_GRIP = 0.14;
    const gripLeft = isProceduralPlaying
      ? Math.abs(r.gripLeft - DEFAULT_NEUTRAL_GRIP) > 1e-3 ? r.gripLeft : undefined
      : r.gripLeft > 1e-4 ? r.gripLeft : undefined;
    const gripRight = isProceduralPlaying
      ? Math.abs(r.gripRight - DEFAULT_NEUTRAL_GRIP) > 1e-3 ? r.gripRight : undefined
      : r.gripRight > 1e-4 ? r.gripRight : undefined;
    const bvhPose =
      !r.externalClipId &&
      (!r.isPlaying || r.animation === 'none') &&
      r.pose !== 'custom' &&
      this.currentConfig.mhpacks.enabled &&
      this.currentConfig.mhpacks.poseId
        ? getLoadedMhPackBvhPose(this.currentConfig.mhpacks.poseId)
        : null;

    if (bvhPose) {
      for (const bone of this.character.rig.allBones) bone.quaternion.identity();
      evaluateLoadedCinevvaClipOnRig(this.character.rig, this.character.metrics, bvhPose, 0, {
        rootMotion: r.externalRootMotion,
      });
      if (gripLeft !== undefined || gripRight !== undefined) {
        applyHandGrip(this.character.rig, r.gripLeft, r.gripRight);
      }
      resolvePoseCollisions(
        this.character.rig,
        this.character.metrics,
        getPoseCollisionSettings(this.currentConfig, this.character.rig, this.poseObstacles)
      );
      updateRigTwist(this.character.rig, false, 0);
      this.character.rig.root.updateMatrixWorld(true);
    } else {
      evaluateRigPose(
        this.character.rig,
        this.character.metrics,
        r.pose,
        r.animation,
        r.isPlaying,
        this.animTime,
        this.currentConfig.body.posture,
        r.customJoints,
        getExtraArmOutward(this.currentConfig),
        {
          gripLeft,
          gripRight,
          collision: getPoseCollisionSettings(this.currentConfig, this.character.rig, this.poseObstacles),
          externalClipId: r.externalClipId ?? undefined,
          externalRootMotion: r.externalRootMotion,
          ikEnabled: r.ikEnabled,
          footLocking: r.footLocking,
          bendyStrength: r.bendyStrength,
          lookAtStrength: r.lookAtStrength,
          animationCheck: this.animationCheckState,
        }
      );
    }
    applySecondaryMotion(
      this.character.rig,
      this.currentConfig,
      this.character.metrics,
      this.motionState,
      this.animTime,
      motionDt
    );
    this.character.updateClothCollisionsFast();
    this.character.updateBlinkLidsFast(this.currentConfig, this.animTime);
    this.character.rig.root.updateMatrixWorld(true);

    const showOverlay =
      Boolean(this.animationCheckState.enabled && this.animationCheckState.showCollisionOverlay) &&
      !this.character.metrics.voxel;
    this.collisionOverlay.setVisible(showOverlay);
    if (showOverlay) {
      const validation = measureTorsoUpperLimbValidation(
        this.character.rig,
        this.character.metrics,
        !this.currentConfig.rig.showBaseMesh,
        this.currentConfig.rig.collisionMargin
      );
      this.collisionOverlay.update(validation.overlay);
    }
  }

  private needsContinuousLoop(): boolean {
    const r = this.currentConfig.rig;
    const clipInfo = r.externalClipId ? getCinevvaClipInfo(r.externalClipId) : undefined;
    const playingExternal = Boolean(r.externalClipId) && r.isPlaying && clipInfo?.kind !== 'pose';
    const playingBuiltin = !r.externalClipId && r.isPlaying && r.animation !== 'none';
    const playingCheckCalibrate =
      isAnimationCheckActive(this.animationCheckState) && this.animationCheckState.mode === 'calibrate';
    const playingAnim = playingExternal || playingBuiltin || playingCheckCalibrate;
    const rotating = !this.isSoftwareGl && this.currentViewport.autoRotate;
    const ps1Jitter =
      this.currentConfig.shader.activeShader === 'retro_ps1' &&
      this.currentConfig.shader.ps1Jitter > 0.01;
    return playingAnim || rotating || ps1Jitter;
  }

  private updateLoopState(): void {
    const shouldRun = this.needsContinuousLoop();
    if (shouldRun && !this.continuousRunning) {
      this.continuousRunning = true;
      this.lastTickMs = performance.now();
      this.scheduleContinuousFrame();
    } else if (!shouldRun) {
      this.continuousRunning = false;
    }
  }

  private afterDraw(cb: () => void, cooldownMs = 80): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, cooldownMs);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, cooldownMs);
    }
  }

  private scheduleContinuousFrame(): void {
    if (this.disposed || !this.continuousRunning) return;
    const tick = () => {
      if (this.disposed || !this.continuousRunning) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;
      this.animTime += dt * this.currentConfig.rig.animationSpeed;
      this.evaluatePoseNow(dt);
      this.character.updateShaderUniformsFast(
        this.currentConfig.shader,
        this.animTime,
        this.lightState
      );
      this.stepCameraTransition(dt);
      this.controls.update();
      this.renderer.render(this.scene, this.activeCamera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick, 80);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private stepCameraTransition(dt: number): boolean {
    if (!this.camTransitionActive) return false;
    const k = 1 - Math.exp(-8 * dt);
    this.activeCamera.position.lerp(this.camTargetPos, k);
    this.controls.target.lerp(this.camTargetLook, k);
    if (
      this.activeCamera.position.distanceToSquared(this.camTargetPos) < 0.0004 &&
      this.controls.target.distanceToSquared(this.camTargetLook) < 0.0004
    ) {
      this.activeCamera.position.copy(this.camTargetPos);
      this.controls.target.copy(this.camTargetLook);
      this.camTransitionActive = false;
      return false;
    }
    return true;
  }

  public requestRender(): void {
    if (this.disposed || this.continuousRunning) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;
      const stillMoving = this.stepCameraTransition(0.016);
      this.controls.update();
      this.renderer.render(this.scene, this.activeCamera);
      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || stillMoving) {
          this.requestRender();
        }
      };
      if (this.isSoftwareGl) {
        this.afterDraw(done, 16);
      } else {
        done();
      }
    });
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    const aspect = w / h;

    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();

    const frustum = 2.6;
    this.orthoCamera.left = (-frustum * aspect) / 2;
    this.orthoCamera.right = (frustum * aspect) / 2;
    this.orthoCamera.top = frustum / 2;
    this.orthoCamera.bottom = -frustum / 2;
    this.orthoCamera.updateProjectionMatrix();

    this.renderer.setSize(w, h);
    // Immediately repopulate the drawing buffer so resizes never leave a blank canvas!
    this.controls.update();
    this.renderer.render(this.scene, this.activeCamera);
  }

  private emitStats(): void {
    this.onStatsCallback(
      computeMeshStats(this.character.rig.root, this.currentConfig.shader.outlineEnabled)
    );
  }

  public async captureScreenshotPng(transparent: boolean, resolution = 1024): Promise<Blob | null> {
    const prevBg = this.scene.background;
    const prevGrid = this.gridHelper.visible;
    const prevAxes = this.axesHelper.visible;
    const prevW = this.container.clientWidth;
    const prevH = this.container.clientHeight;
    const prevPr = this.renderer.getPixelRatio();

    if (transparent) {
      this.scene.background = null;
      this.renderer.setClearColor(0x000000, 0);
      this.gridHelper.visible = false;
      this.axesHelper.visible = false;
    }

    const aspect = Math.max(0.5, prevW / Math.max(1, prevH));
    const targetH = Math.min(2048, resolution);
    const targetW = Math.round(targetH * aspect);

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(targetW, targetH, false);
    this.renderer.render(this.scene, this.activeCamera);

    const blob = await new Promise<Blob | null>((resolve) =>
      this.renderer.domElement.toBlob(resolve, 'image/png')
    );

    // Restore viewport
    this.scene.background = prevBg;
    if (!this.currentViewport.transparentBg && prevBg instanceof THREE.Color) {
      this.renderer.setClearColor(prevBg, 1);
    }
    this.gridHelper.visible = prevGrid;
    this.axesHelper.visible = prevAxes;
    this.renderer.setPixelRatio(prevPr);
    this.renderer.setSize(prevW, prevH, false);
    this.requestRender();
    return blob;
  }

  public dispose(): void {
    this.disposed = true;
    this.continuousRunning = false;
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.workerPrewarmTimer !== null) {
      clearTimeout(this.workerPrewarmTimer);
      this.workerPrewarmTimer = null;
    }
    if (this.interactiveRafId !== null) {
      cancelAnimationFrame(this.interactiveRafId);
      this.interactiveRafId = null;
    }
    this.bakeWorker.dispose();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    clearBoneWeightHeatmapMaterials(this.character.rig.root);
    this.collisionOverlay.dispose();
    this.character.dispose();
    disposeObject3D(this.contactShadow);
    disposeObject3D(this.shadowCatcher);
    this.gridHelper.dispose();
    this.axesHelper.dispose();
    this.envTexture?.dispose();
    disposeTextureCache();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
