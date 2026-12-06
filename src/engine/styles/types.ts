import { ArtStyleId, CharacterConfig } from '../../types/character';
import { StyleRules } from '../../core/styleRules';
import { BodyMetrics } from '../anatomy/bodyMetrics';
import { FaceLandmarks } from '../anatomy/landmarks';
import { HumanoidRig } from '../rigSystem';
import { ModuleBuildContext } from '../builders/context';

/**
 * Engine-side contract of a style pack. The assembly orchestrator and the
 * shared wardrobe/hair/accessory builders consume exactly this surface
 * (rig + metrics + landmarks), never `config.artStyle` directly.
 *
 * A new style (e.g. the CC0 MakeHuman base mesh + morph targets) plugs in by
 * implementing this interface with its own backend, without touching the
 * existing styles' code paths.
 */
export interface StyleModule {
  readonly id: ArtStyleId;
  readonly rules: StyleRules;
  /** Canonical bone names (Hips, Spine, UpperArm_L, ...) so animations retarget. */
  createRig(): HumanoidRig;
  computeMetrics(config: CharacterConfig): BodyMetrics;
  computeFaceLandmarks(config: CharacterConfig, headRadius: number): FaceLandmarks;
  /** Optional: place canonical bones on the style's own anatomy (rest pose). */
  placeRig?(rig: HumanoidRig, metrics: BodyMetrics, config: CharacterConfig): void;
  /** Optional: own body/head mesh backends; shared builders used when absent. */
  buildBody?(ctx: ModuleBuildContext): void;
  buildHead?(ctx: ModuleBuildContext): void;
}
