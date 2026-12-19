import {
  BUILTIN_PRESETS,
  DEFAULT_CHARACTER_CONFIG,
  DEFAULT_CUSTOM_JOINTS,
  HAIR_STYLE_TEXTURE_PRESETS,
  HAIR_TEXTURE_CONTROLS,
} from '../core/catalog';
import { enforceCompatibility, randomizeCharacter } from '../core/prng';
import { StudioViewportEngine } from '../engine/viewportEngine';
import {
  CameraPresetId,
  CharacterConfig,
  ModelStats,
  ShaderId,
  ViewportSettings,
} from '../types/character';

export type PoseCaseId = 'neutral' | 'walk' | 'run' | 'elbow_flex' | 'knee_flex';

export interface RandomBatchOptions {
  count?: number;
  seedPrefix?: string;
  camera?: CameraPresetId;
  poseCase?: PoseCaseId;
  bottomStyle?: CharacterConfig['bottom']['style'];
  topStyle?: CharacterConfig['top']['style'];
  footwearStyle?: CharacterConfig['footwear']['style'];
  backStyle?: CharacterConfig['accessories']['back'];
  headwearStyle?: CharacterConfig['accessories']['headwear'];
  beltStyle?: CharacterConfig['accessories']['belt'];
  hairStyle?: CharacterConfig['hair']['style'];
  hairTexture?: CharacterConfig['hair']['texture'];
  waveAmount?: number;
  curlAmount?: number;
  strandDensity?: number;
}

export interface StudioTestHarness {
  getConfig(): CharacterConfig;
  getViewport(): ViewportSettings;
  getRendererInfo(): ReturnType<StudioViewportEngine['getRendererInfo']> | null;
  getPerformanceMetrics(): ReturnType<StudioViewportEngine['getPerformanceMetrics']> | null;
  inspectRig(): ReturnType<StudioViewportEngine['inspectRig']>;
  loadConfig(
    config: CharacterConfig,
    camera?: CameraPresetId
  ): {
    seed: string;
    artStyle: CharacterConfig['artStyle'];
    shader: ShaderId;
    camera: CameraPresetId;
    pose: CharacterConfig['rig']['pose'];
    renderer: ReturnType<StudioViewportEngine['getRendererInfo']>;
    buildTimeMs: number;
    renderTimeMs: number;
    stats: ModelStats;
    config: CharacterConfig;
  } | null;
  loadSeed(seed: string, camera?: CameraPresetId): ReturnType<StudioTestHarness['loadConfig']>;
  loadPreset(presetId: string, camera?: CameraPresetId): ReturnType<StudioTestHarness['loadConfig']>;
  loadPresetAsync(presetId: string, camera?: CameraPresetId): Promise<ReturnType<StudioTestHarness['loadConfig']>>;
  setView(camera: CameraPresetId): CameraPresetId;
  focus(part: 'head' | 'neck' | 'handL' | 'handR' | 'torso' | 'armL', distance?: number, fromBack?: boolean): void;
  setShader(
    shaderId: ShaderId,
    shaderOverrides?: Partial<CharacterConfig['shader']>,
    materialOverrides?: Partial<CharacterConfig['materials']>
  ): ReturnType<StudioViewportEngine['benchmarkBuildAndRender']> | null;
  setPoseCase(caseId: PoseCaseId): { caseId: PoseCaseId; animTime: number };
  setAnimTime(timeSec: number): { animTime: number };
  previewBlink(timeSec: number): { animTime: number };
  randomBatch(options?: RandomBatchOptions): Array<{
    seed: string;
    stats: ModelStats;
    config: CharacterConfig;
  }>;
}

interface HarnessContext {
  getEngine(): StudioViewportEngine | null;
  getConfig(): CharacterConfig;
  getViewport(): ViewportSettings;
  commitConfig(next: CharacterConfig): void;
}

/**
 * Deterministic browser harness used by the visual-regression scripts.
 * It is installed once by the app shell and always reads live state through the
 * provided context, so it never captures a stale configuration.
 */
export function createStudioTestHarness(context: HarnessContext): StudioTestHarness {
  const getLiveConfig = (): CharacterConfig => context.getEngine()?.getCurrentConfig() ?? context.getConfig();

  const loadConfig = (
    nextConfig: CharacterConfig,
    camera: CameraPresetId = 'threeQuarter'
  ): ReturnType<StudioTestHarness['loadConfig']> => {
    const engine = context.getEngine();
    if (!engine) return null;

    const clean = enforceCompatibility(structuredClone(nextConfig));
    const benchmark = engine.benchmarkBuildAndRender(clean);
    engine.setCameraPresetImmediate(camera);
    context.commitConfig(clean);
    void engine.ensureStyleAssets(clean);

    return {
      seed: clean.seed,
      artStyle: clean.artStyle,
      shader: clean.shader.activeShader,
      camera,
      pose: clean.rig.pose,
      renderer: engine.getRendererInfo(),
      ...benchmark,
      config: clean,
    };
  };

  const setPoseCase = (caseId: PoseCaseId): { caseId: PoseCaseId; animTime: number } => {
    const next = structuredClone(getLiveConfig());
    next.rig.customJoints = structuredClone(DEFAULT_CUSTOM_JOINTS);
    let animTime = 0;

    switch (caseId) {
      case 'neutral':
        next.rig.pose = 'neutral';
        next.rig.animation = 'none';
        next.rig.isPlaying = false;
        break;
      case 'walk':
        next.rig.pose = 'neutral';
        next.rig.animation = 'walk';
        next.rig.isPlaying = true;
        animTime = 0.25;
        break;
      case 'run':
        next.rig.pose = 'neutral';
        next.rig.animation = 'run';
        next.rig.isPlaying = true;
        animTime = 0.18;
        break;
      case 'elbow_flex':
        next.rig.pose = 'custom';
        next.rig.animation = 'none';
        next.rig.isPlaying = false;
        next.rig.customJoints.upperArmL = { x: -18, y: 0, z: 14 };
        next.rig.customJoints.upperArmR = { x: -18, y: 0, z: -14 };
        next.rig.customJoints.forearmL = { x: -82, y: 0, z: 0 };
        next.rig.customJoints.forearmR = { x: -82, y: 0, z: 0 };
        break;
      case 'knee_flex':
        next.rig.pose = 'custom';
        next.rig.animation = 'none';
        next.rig.isPlaying = false;
        next.rig.customJoints.thighL = { x: -32, y: 0, z: 2 };
        next.rig.customJoints.thighR = { x: 18, y: 0, z: -2 };
        next.rig.customJoints.shinL = { x: 78, y: 0, z: 0 };
        next.rig.customJoints.shinR = { x: 52, y: 0, z: 0 };
        break;
    }

    const engine = context.getEngine();
    if (engine) {
      engine.updateCharacter(next);
      engine.setAnimTimeImmediate(animTime);
    }
    context.commitConfig(next);
    return { caseId, animTime };
  };

  return {
    getConfig: getLiveConfig,
    getViewport: () => context.getViewport(),
    getRendererInfo: () => context.getEngine()?.getRendererInfo() ?? null,
    getPerformanceMetrics: () => context.getEngine()?.getPerformanceMetrics() ?? null,
    inspectRig: () => context.getEngine()?.inspectRig() ?? [],
    loadConfig,
    loadSeed: (seed, camera = 'threeQuarter') =>
      loadConfig(randomizeCharacter(structuredClone(DEFAULT_CHARACTER_CONFIG), seed, {}), camera),
    loadPreset: (presetId, camera = 'threeQuarter') => {
      const preset = BUILTIN_PRESETS.find((entry) => entry.id === presetId || entry.name === presetId);
      return preset ? loadConfig(preset.config, camera) : null;
    },
    loadPresetAsync: async (presetId, camera = 'threeQuarter') => {
      const preset = BUILTIN_PRESETS.find((entry) => entry.id === presetId || entry.name === presetId);
      const engine = context.getEngine();
      if (!preset || !engine) return null;
      const clean = enforceCompatibility(structuredClone(preset.config));
      await engine.ensureStyleAssets(clean);
      return loadConfig(clean, camera);
    },
    setView: (camera) => {
      context.getEngine()?.setCameraPresetImmediate(camera);
      return camera;
    },
    focus: (part, distance, fromBack) => {
      context.getEngine()?.focusOn(part, distance, fromBack);
    },
    setShader: (shaderId, shaderOverrides = {}, materialOverrides = {}) => {
      const live = getLiveConfig();
      const next: CharacterConfig = {
        ...live,
        materials: { ...live.materials, ...materialOverrides },
        shader: { ...live.shader, activeShader: shaderId, ...shaderOverrides },
      };
      const engine = context.getEngine();
      if (!engine) return null;
      const result = engine.benchmarkBuildAndRender(next);
      context.commitConfig(next);
      return result;
    },
    setPoseCase,
    setAnimTime: (timeSec) => {
      context.getEngine()?.setAnimTimeImmediate(timeSec);
      return { animTime: timeSec };
    },
    previewBlink: (timeSec) => {
      context.getEngine()?.previewBlink(timeSec);
      return { animTime: timeSec };
    },
    randomBatch: (options = {}) => {
      const count = Math.max(1, Math.min(50, Math.floor(options.count ?? 12)));
      const prefix = options.seedPrefix ?? 'RANDOM-QC';
      const rows: Array<{ seed: string; stats: ModelStats; config: CharacterConfig }> = [];
      for (let i = 0; i < count; i++) {
        const seed = `${prefix}-${String(i + 1).padStart(2, '0')}`;
        const next = randomizeCharacter(structuredClone(DEFAULT_CHARACTER_CONFIG), seed, {});
        if (options.bottomStyle) next.bottom.style = options.bottomStyle;
        if (options.topStyle) next.top.style = options.topStyle;
        if (options.footwearStyle) next.footwear.style = options.footwearStyle;
        if (options.backStyle) next.accessories.back = options.backStyle;
        if (options.headwearStyle) next.accessories.headwear = options.headwearStyle;
        if (options.beltStyle) next.accessories.belt = options.beltStyle;
        if (options.hairStyle) {
          next.hair.style = options.hairStyle;
          const preset = HAIR_STYLE_TEXTURE_PRESETS[options.hairStyle];
          if (preset) Object.assign(next.hair, preset);
        }
        if (options.hairTexture) {
          next.hair.texture = options.hairTexture;
          Object.assign(next.hair, HAIR_TEXTURE_CONTROLS[options.hairTexture]);
        }
        if (options.waveAmount !== undefined) next.hair.waveAmount = options.waveAmount;
        if (options.curlAmount !== undefined) next.hair.curlAmount = options.curlAmount;
        if (options.strandDensity !== undefined) next.hair.strandDensity = options.strandDensity;
        const result = loadConfig(next, options.camera ?? 'threeQuarter');
        if (!result) continue;
        if (options.poseCase) setPoseCase(options.poseCase);
        rows.push({ seed, stats: result.stats, config: result.config });
      }
      return rows;
    },
  };
}
