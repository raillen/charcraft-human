import React from 'react';
import { ArrowsInSimple, ArrowsOutSimple } from '@phosphor-icons/react';
import { ColorPalette } from '../../core/catalog';
import { adaptCharacterToGender } from '../../core/prng';
import {
  ArtStyleId,
  CharacterConfig,
  CharacterPreset,
  LockableSection,
  LocksMap,
  ShaderId,
  ViewportSettings,
} from '../../types/character';
import { AccordionSection } from '../InspectorControls';
import { AccordionId, getSectionMeta, isEverySectionOpen } from './sectionMeta';
import { useSectionPatches } from './useSectionPatches';
import { QuickExportFormat } from './types';
import { AssetTypeSection } from './sections/AssetTypeSection';
import { ArtStyleSection } from './sections/ArtStyleSection';
import { PresetsSection } from './sections/PresetsSection';
import { BodySection } from './sections/BodySection';
import { HeadSection } from './sections/HeadSection';
import { FaceSection } from './sections/FaceSection';
import { EyesSection } from './sections/EyesSection';
import { HairSection } from './sections/HairSection';
import { TopSection } from './sections/TopSection';
import { BottomSection } from './sections/BottomSection';
import { FootwearSection } from './sections/FootwearSection';
import { AccessoriesSection } from './sections/AccessoriesSection';
import { MaterialsSection } from './sections/MaterialsSection';
import { ShaderSection } from './sections/ShaderSection';
import { RigSection } from './sections/RigSection';
import { ExportSection } from './sections/ExportSection';

export interface InspectorPanelProps {
  config: CharacterConfig;
  viewport: ViewportSettings;
  locks: LocksMap;
  openAccordions: string[];
  customPresets: CharacterPreset[];
  onToggleAccordion: (id: AccordionId) => void;
  onExpandCollapseAll: (expand: boolean) => void;
  onToggleLock: (key: string) => void;
  onUpdateConfig: (updater: (prev: CharacterConfig) => CharacterConfig) => void;
  onSelectArtStyle: (style: ArtStyleId) => void;
  onRandomizeSection: (section: LockableSection) => void;
  onApplySeed: (seed: string) => void;
  onApplyPreset: (preset: CharacterPreset) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportJson: (jsonText: string) => void;
  onApplyPalette: (palette: ColorPalette) => void;
  onUpdateViewport: (patch: Partial<ViewportSettings>) => void;
  onChangeShader: (shader: ShaderId) => void;
  onOpenExportModal: () => void;
  onQuickExportFormat: (format: QuickExportFormat) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  config,
  viewport,
  locks,
  openAccordions,
  customPresets,
  onToggleAccordion,
  onExpandCollapseAll,
  onToggleLock,
  onUpdateConfig,
  onSelectArtStyle,
  onRandomizeSection,
  onApplySeed,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onImportJson,
  onApplyPalette,
  onUpdateViewport,
  onChangeShader,
  onOpenExportModal,
  onQuickExportFormat,
}) => {
  const { patch, patchJoint, patchExpression } = useSectionPatches(onUpdateConfig);
  const allExpanded = isEverySectionOpen(openAccordions);
  const isOpen = (id: AccordionId) => openAccordions.includes(id);

  const section = (id: AccordionId, content: React.ReactNode) => {
    const meta = getSectionMeta(id);
    const lockKey = meta.lockKey;

    return (
      <AccordionSection
        key={id}
        id={id}
        index={meta.index}
        title={meta.title}
        isOpen={isOpen(id)}
        onToggle={() => onToggleAccordion(id)}
        locked={lockKey ? Boolean(locks[lockKey]) : undefined}
        onToggleLock={lockKey ? () => onToggleLock(lockKey) : undefined}
        onRandomize={meta.randomizable && lockKey ? () => onRandomizeSection(lockKey) : undefined}
      >
        {content}
      </AccordionSection>
    );
  };

  return (
    <aside
      aria-label="Painel de personalização"
      className="h-full flex flex-col bg-white dark:bg-[#14171C] border-l border-[#E2E5EA] dark:border-[#262B35] select-none"
    >
      <div className="h-9 shrink-0 flex items-center justify-between px-3 border-b border-[#E2E5EA] dark:border-[#262B35] bg-[#F8F9FB] dark:bg-[#171A21]">
        <span className="text-[11.5px] font-semibold text-[#475569] dark:text-[#CBD5E1]">
          Propriedades do Asset
        </span>
        <button
          type="button"
          onClick={() => onExpandCollapseAll(!allExpanded)}
          title={allExpanded ? 'Recolher todos os grupos' : 'Expandir todos os grupos'}
          aria-label={allExpanded ? 'Recolher todos os grupos' : 'Expandir todos os grupos'}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-medium text-[#64748B] hover:text-[#181A1F] dark:hover:text-white rounded hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
        >
          {allExpanded ? <ArrowsInSimple size={12} /> : <ArrowsOutSimple size={12} />}
          <span>{allExpanded ? 'Recolher' : 'Expandir'}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll" tabIndex={0} aria-label="Seções de personalização">
        {section(
          'assetType',
          <AssetTypeSection
            value={config.assetCategory}
            onChange={(assetCategory) => onUpdateConfig((prev) => ({ ...prev, assetCategory }))}
          />
        )}
        {section('artStyle', <ArtStyleSection value={config.artStyle} onChange={onSelectArtStyle} />)}
        {section(
          'presets',
          <PresetsSection
            config={config}
            customPresets={customPresets}
            onApplySeed={onApplySeed}
            onApplyPreset={onApplyPreset}
            onSaveCustomPreset={onSaveCustomPreset}
            onDeleteCustomPreset={onDeleteCustomPreset}
            onImportJson={onImportJson}
            onApplyPalette={onApplyPalette}
          />
        )}
        {section(
          'body',
          <BodySection
            value={config.body}
            onPatch={(patchValues) => patch('body', patchValues)}
            onGenderChange={(gender) => onUpdateConfig((prev) => adaptCharacterToGender(prev, gender))}
            locks={locks}
            onToggleLock={onToggleLock}
          />
        )}
        {section('head', <HeadSection value={config.head} onPatch={(values) => patch('head', values)} />)}
        {section('face', <FaceSection value={config.face} onPatch={(values) => patch('face', values)} />)}
        {section(
          'eyes',
          <EyesSection
            value={config.eyes}
            onPatch={(values) => patch('eyes', values)}
            onExpressionChange={(expression) => patchExpression(expression, config.eyes.eyebrowStyle)}
          />
        )}
        {section('hair', <HairSection value={config.hair} onPatch={(values) => patch('hair', values)} />)}
        {section(
          'top',
          <TopSection
            value={config.top}
            onPatch={(values) => patch('top', values)}
            locks={locks}
            onToggleLock={onToggleLock}
          />
        )}
        {section('bottom', <BottomSection value={config.bottom} onPatch={(values) => patch('bottom', values)} />)}
        {section('footwear', <FootwearSection value={config.footwear} onPatch={(values) => patch('footwear', values)} />)}
        {section('accessories', <AccessoriesSection value={config.accessories} onPatch={(values) => patch('accessories', values)} />)}
        {section(
          'materials',
          <MaterialsSection
            value={config.materials}
            onPatch={(values) => patch('materials', values)}
            viewport={viewport}
            onUpdateViewport={onUpdateViewport}
          />
        )}
        {section(
          'shader',
          <ShaderSection
            value={config.shader}
            onPatch={(values) => patch('shader', values)}
            onChangeShader={onChangeShader}
          />
        )}
        {section(
          'rig',
          <RigSection
            value={config.rig}
            onPatch={(values) => patch('rig', values)}
            onPatchJoint={patchJoint}
          />
        )}
        {section(
          'export',
          <ExportSection
            onQuickExportFormat={onQuickExportFormat}
            onOpenExportModal={onOpenExportModal}
          />
        )}
      </div>
    </aside>
  );
};
