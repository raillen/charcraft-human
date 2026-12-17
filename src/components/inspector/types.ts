import {
  AnimationCheckState,
  ArtStyleId,
  BoneWeightDebugState,
  BoneWeightGroupStats,
  CharacterConfig,
  CharacterPreset,
  CustomJointOverrides,
  ExportFormat,
  LocksMap,
  MhPacksParams,
  Mpfb2Params,
  RigIkTelemetry,
  ViewportSettings,
} from '../../types/character';
import { ColorPalette } from '../../core/catalog';

export interface MhPacksSectionProps {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
}

/** Quick export formats offered inline by the inspector. */
export type QuickExportFormat = Extract<ExportFormat, 'glb' | 'obj' | 'json' | 'png' | 'atlas'>;

/** Shared contract for editable slices such as body, head, hair, shader... */
export interface SliceSectionProps<T> {
  value: T;
  onPatch: (patch: Partial<T>) => void;
}

export interface LockProps {
  locks: LocksMap;
  onToggleLock: (key: string) => void;
}

export interface PresetsSectionProps {
  config: CharacterConfig;
  customPresets: CharacterPreset[];
  onApplySeed: (seed: string) => void;
  onApplyPreset: (preset: CharacterPreset) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportJson: (jsonText: string) => void;
  onApplyPalette: (palette: ColorPalette) => void;
}

export interface ArtStyleSectionProps {
  value: ArtStyleId;
  onChange: (style: ArtStyleId) => void;
}

export interface MaterialsSectionProps {
  artStyle: ArtStyleId;
  value: CharacterConfig['materials'];
  mpfb2: Mpfb2Params;
  onPatch: (patch: Partial<CharacterConfig['materials']>) => void;
  onPatchMpfb2: (patch: Partial<Mpfb2Params>) => void;
  viewport: ViewportSettings;
  onUpdateViewport: (patch: Partial<ViewportSettings>) => void;
}

export interface ShaderSectionProps {
  value: CharacterConfig['shader'];
  onPatch: (patch: Partial<CharacterConfig['shader']>) => void;
  onChangeShader: (shader: CharacterConfig['shader']['activeShader']) => void;
}

export interface RigSectionProps {
  artStyle: ArtStyleId;
  value: CharacterConfig['rig'];
  mpfb2: Mpfb2Params;
  mhpacks: MhPacksParams;
  onPatch: (patch: Partial<CharacterConfig['rig']>) => void;
  onPatchMpfb2: (patch: Partial<Mpfb2Params>) => void;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
  onPatchJoint: (joint: keyof CustomJointOverrides, axis: 'x' | 'y' | 'z', value: number) => void;
  animationCheck: AnimationCheckState;
  onChangeAnimationCheck: (next: AnimationCheckState) => void;
  ikTelemetry: RigIkTelemetry | null;
  boneWeightDebug: BoneWeightDebugState;
  onChangeBoneWeightDebug: (next: BoneWeightDebugState) => void;
  boneWeightStats: BoneWeightGroupStats | null;
}

export interface ExportSectionProps {
  onQuickExportFormat: (format: QuickExportFormat) => void;
  onOpenExportModal: () => void;
  onOpenCredits?: () => void;
}
