import {
  ArtStyleId,
  CharacterConfig,
  CharacterPreset,
  CustomJointOverrides,
  ExportFormat,
  LocksMap,
  ViewportSettings,
} from '../../types/character';
import { ColorPalette } from '../../core/catalog';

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
  value: CharacterConfig['materials'];
  onPatch: (patch: Partial<CharacterConfig['materials']>) => void;
  viewport: ViewportSettings;
  onUpdateViewport: (patch: Partial<ViewportSettings>) => void;
}

export interface ShaderSectionProps {
  value: CharacterConfig['shader'];
  onPatch: (patch: Partial<CharacterConfig['shader']>) => void;
  onChangeShader: (shader: CharacterConfig['shader']['activeShader']) => void;
}

export interface RigSectionProps {
  value: CharacterConfig['rig'];
  onPatch: (patch: Partial<CharacterConfig['rig']>) => void;
  onPatchJoint: (joint: keyof CustomJointOverrides, axis: 'x' | 'y' | 'z', value: number) => void;
}

export interface ExportSectionProps {
  onQuickExportFormat: (format: QuickExportFormat) => void;
  onOpenExportModal: () => void;
}
