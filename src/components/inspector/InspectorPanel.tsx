import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowsInSimple,
  ArrowsOutSimple,
  Bone,
  Cube,
  DiceFive,
  Person,
  Scissors,
  SidebarSimple,
  Smiley,
  TShirt,
} from '@phosphor-icons/react';
import { CREATURE_MORPHOLOGY_OPTIONS, ColorPalette } from '../../core/catalog';
import { adaptCharacterToGender } from '../../core/prng';
import {
  DEFAULT_CREATURE_PARAMS,
  resolveCreaturePresetPatch,
  shouldSuppressBottomWardrobe,
  shouldSuppressFootwearWardrobe,
} from '../../engine/creature/creatureConfig';
import {
  AnimationCheckState,
  ArtStyleId,
  BoneWeightDebugState,
  BoneWeightGroupStats,
  CharacterConfig,
  CharacterPreset,
  CreatureMorphology,
  LockableSection,
  LocksMap,
  RigIkTelemetry,
  ShaderId,
  ViewportSettings,
} from '../../types/character';
import { AccordionSection } from '../InspectorControls';
import { AccordionId, getSectionMeta, isEverySectionOpen } from './sectionMeta';
import { INSPECTOR_TABS, InspectorTabId, SearchFocusRequest } from './tabs';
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
  /** Optional controlled tab (global search) + header actions. */
  activeTab?: InspectorTabId;
  onTabChange?: (tab: InspectorTabId) => void;
  onRandomizeAll?: () => void;
  onCollapseInspector?: () => void;
  focusRequest?: SearchFocusRequest | null;
  onOpenCredits?: () => void;
  animationCheck: AnimationCheckState;
  onChangeAnimationCheck: (next: AnimationCheckState) => void;
  ikTelemetry: RigIkTelemetry | null;
  boneWeightDebug: BoneWeightDebugState;
  onChangeBoneWeightDebug: (next: BoneWeightDebugState) => void;
  boneWeightStats: BoneWeightGroupStats | null;
}

const TAB_ICONS: Record<InspectorTabId, React.ReactNode> = {
  modelos: <Cube size={16} />,
  corpo: <Person size={16} />,
  rosto: <Smiley size={16} />,
  cabelo: <Scissors size={16} />,
  vestuario: <TShirt size={16} />,
  rig: <Bone size={16} />,
};

const FLASH_MS = 1800;

export const InspectorPanel: React.FC<InspectorPanelProps> = React.memo(({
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
  activeTab,
  onTabChange,
  onRandomizeAll,
  onCollapseInspector,
  focusRequest,
  onOpenCredits,
  animationCheck,
  onChangeAnimationCheck,
  ikTelemetry,
  boneWeightDebug,
  onChangeBoneWeightDebug,
  boneWeightStats,
}) => {
  const { patch, patchJoint, patchExpression, patchMhTarget, resetMhTargets } = useSectionPatches(onUpdateConfig);
  const [internalTab, setInternalTab] = useState<InspectorTabId>('modelos');
  // Free layering is the default: picking a second item in a category stacks it as an
  // extra layer instead of silently replacing the equipped piece. The toggle opts back
  // into strict single-slot replacement.
  const [clothingMultiLayer, setClothingMultiLayer] = useState(true);
  const toggleClothingMultiLayer = () => setClothingMultiLayer((v) => !v);
  const tab = activeTab ?? internalTab;
  const setTab = (next: InspectorTabId) => {
    if (onTabChange) onTabChange(next);
    else setInternalTab(next);
  };
  const allExpanded = isEverySectionOpen(openAccordions);
  const isOpen = (id: AccordionId) => openAccordions.includes(id);
  const asideRef = useRef<HTMLElement | null>(null);

  // Global-search arrival: scroll to the control, flash it and focus its input.
  useEffect(() => {
    if (!focusRequest) return;
    const timer = window.setTimeout(() => {
      const root = asideRef.current;
      if (!root) return;
      const holder = root.querySelector<HTMLElement>(
        `[data-focus-label="${CSS.escape(focusRequest.label)}"]`
      );
      if (!holder) return;
      holder.scrollIntoView({ block: 'center', behavior: 'smooth' });
      holder.classList.add('studio-search-flash');
      const field = holder.querySelector<HTMLElement>('input, select, button, textarea');
      field?.focus({ preventScroll: true });
      window.setTimeout(() => holder.classList.remove('studio-search-flash'), FLASH_MS);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusRequest]);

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

  const renderSection = (id: AccordionId): React.ReactNode => {
    switch (id) {
      case 'assetType':
        return section(
          'assetType',
          <AssetTypeSection
            value={config.assetCategory}
            onChange={(assetCategory) =>
              onUpdateConfig((prev) => {
                if (assetCategory === 'creature' && prev.creature.morphology === 'humanoid') {
                  return {
                    ...prev,
                    assetCategory,
                    creature: {
                      ...DEFAULT_CREATURE_PARAMS,
                      ...prev.creature,
                      ...resolveCreaturePresetPatch('minotaur'),
                    },
                  };
                }
                if (assetCategory === 'human' && prev.creature.morphology !== 'humanoid') {
                  return {
                    ...prev,
                    assetCategory,
                    creature: { ...DEFAULT_CREATURE_PARAMS },
                  };
                }
                return { ...prev, assetCategory };
              })
            }
          />
        );
      case 'artStyle':
        return section('artStyle', <ArtStyleSection value={config.artStyle} onChange={onSelectArtStyle} />);
      case 'presets':
        return section(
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
        );
      case 'body':
        return section(
          'body',
          <BodySection
            artStyle={config.artStyle}
            value={config.body}
            mpfb2={config.mpfb2}
            mhpacks={config.mhpacks}
            creature={config.creature}
            onPatch={(patchValues) => patch('body', patchValues)}
            onPatchMpfb2={(patchValues) => patch('mpfb2', patchValues)}
            onPatchMhPacks={(patchValues) => patch('mhpacks', patchValues)}
            onPatchCreature={(values) => patch('creature', values)}
            onSelectMorphology={(morphology: CreatureMorphology) =>
              onUpdateConfig((prev) => ({
                ...prev,
                assetCategory: morphology === 'humanoid' ? 'human' : 'creature',
                creature: {
                  ...DEFAULT_CREATURE_PARAMS,
                  ...resolveCreaturePresetPatch(morphology),
                },
              }))
            }
            onPatchMhTarget={patchMhTarget}
            onResetMhTargets={resetMhTargets}
            onGenderChange={(gender) => onUpdateConfig((prev) => adaptCharacterToGender(prev, gender))}
            locks={locks}
            onToggleLock={onToggleLock}
          />
        );
      case 'head':
        return section(
          'head',
          <HeadSection
            artStyle={config.artStyle}
            value={config.head}
            mpfb2={config.mpfb2}
            mhpacks={config.mhpacks}
            creature={config.creature}
            onPatch={(values) => patch('head', values)}
            onPatchMpfb2={(values) => patch('mpfb2', values)}
            onPatchCreature={(values) => patch('creature', values)}
            onPatchMhTarget={patchMhTarget}
            onResetMhTargets={resetMhTargets}
          />
        );
      case 'face':
        return section(
          'face',
          <FaceSection
            value={config.face}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('face', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
          />
        );
      case 'eyes':
        return section(
          'eyes',
          <EyesSection
            artStyle={config.artStyle}
            value={config.eyes}
            mpfb2={config.mpfb2}
            mhpacks={config.mhpacks}
            creature={config.creature}
            onPatch={(values) => patch('eyes', values)}
            onPatchMpfb2={(values) => patch('mpfb2', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
            onPatchCreature={(values) => patch('creature', values)}
            onExpressionChange={(expression) => patchExpression(expression, config.eyes.eyebrowStyle)}
          />
        );
      case 'hair':
        return section(
          'hair',
          <HairSection
            value={config.hair}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('hair', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
          />
        );
      case 'top':
        return section(
          'top',
          <TopSection
            value={config.top}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('top', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
            multiLayer={clothingMultiLayer}
            onToggleMultiLayer={toggleClothingMultiLayer}
            locks={locks}
            onToggleLock={onToggleLock}
          />
        );
      case 'bottom': {
        const creatureLabel = CREATURE_MORPHOLOGY_OPTIONS.find(
          (o) => o.id === config.creature.morphology
        )?.label;
        return section(
          'bottom',
          <BottomSection
            value={config.bottom}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('bottom', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
            multiLayer={clothingMultiLayer}
            onToggleMultiLayer={toggleClothingMultiLayer}
            suppressedByCreature={shouldSuppressBottomWardrobe(config.creature)}
            creatureMorphologyLabel={creatureLabel}
          />
        );
      }
      case 'footwear': {
        const creatureLabel = CREATURE_MORPHOLOGY_OPTIONS.find(
          (o) => o.id === config.creature.morphology
        )?.label;
        return section(
          'footwear',
          <FootwearSection
            value={config.footwear}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('footwear', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
            multiLayer={clothingMultiLayer}
            onToggleMultiLayer={toggleClothingMultiLayer}
            suppressedByCreature={shouldSuppressFootwearWardrobe(config.creature)}
            creatureMorphologyLabel={creatureLabel}
          />
        );
      }
      case 'accessories':
        return section(
          'accessories',
          <AccessoriesSection
            value={config.accessories}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('accessories', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
          />
        );
      case 'materials':
        return section(
          'materials',
          <MaterialsSection
            artStyle={config.artStyle}
            value={config.materials}
            mpfb2={config.mpfb2}
            onPatch={(values) => patch('materials', values)}
            onPatchMpfb2={(values) => patch('mpfb2', values)}
            viewport={viewport}
            onUpdateViewport={onUpdateViewport}
          />
        );
      case 'shader':
        return section(
          'shader',
          <ShaderSection value={config.shader} onPatch={(values) => patch('shader', values)} onChangeShader={onChangeShader} />
        );
      case 'rig':
        return section(
          'rig',
          <RigSection
            artStyle={config.artStyle}
            value={config.rig}
            mpfb2={config.mpfb2}
            mhpacks={config.mhpacks}
            onPatch={(values) => patch('rig', values)}
            onPatchMpfb2={(values) => patch('mpfb2', values)}
            onPatchMhPacks={(values) => patch('mhpacks', values)}
            onPatchJoint={patchJoint}
            animationCheck={animationCheck}
            onChangeAnimationCheck={onChangeAnimationCheck}
            ikTelemetry={ikTelemetry}
            boneWeightDebug={boneWeightDebug}
            onChangeBoneWeightDebug={onChangeBoneWeightDebug}
            boneWeightStats={boneWeightStats}
          />
        );
      case 'export':
        return section(
          'export',
          <ExportSection
            onQuickExportFormat={onQuickExportFormat}
            onOpenExportModal={onOpenExportModal}
            onOpenCredits={onOpenCredits}
          />
        );
    }
  };

  const activeTabMeta = INSPECTOR_TABS.find((candidate) => candidate.id === tab) ?? INSPECTOR_TABS[0];

  return (
    <aside
      ref={asideRef}
      aria-label="Painel de personalização"
      className="h-full flex flex-col bg-slate-50 dark:bg-[#151a24] border-l border-slate-200/90 dark:border-white/10 select-none"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-white dark:bg-[#191f2b] border border-slate-200/90 dark:border-white/10 inline-flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0">
            <Person size={16} />
          </span>
          <span className="leading-tight min-w-0">
            <span className="block text-[13px] font-bold text-slate-900 dark:text-slate-100 truncate">
              Personalização
            </span>
            <span className="block text-[10.5px] text-slate-400 dark:text-slate-500 truncate">
              Configuração e personagem · {config.artStyle === 'mpfb2' ? 'MPFB2' : 'LowPolyRes'}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {onRandomizeAll && (
            <button
              type="button"
              onClick={onRandomizeAll}
              title="Randomizar personagem (R)"
              aria-label="Randomizar personagem"
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f6858] dark:hover:text-teal-300 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <DiceFive size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onExpandCollapseAll(!allExpanded)}
            title={allExpanded ? 'Recolher todos os grupos' : 'Expandir todos os grupos'}
            aria-label={allExpanded ? 'Recolher todos os grupos' : 'Expandir todos os grupos'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            {allExpanded ? <ArrowsInSimple size={15} /> : <ArrowsOutSimple size={15} />}
          </button>
          {onCollapseInspector && (
            <button
              type="button"
              onClick={onCollapseInspector}
              title="Recolher painel"
              aria-label="Recolher painel"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <SidebarSimple size={15} />
            </button>
          )}
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Abas de personalização"
        className="shrink-0 grid grid-cols-6 border-b border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#151a24] px-1"
      >
        {INSPECTOR_TABS.map((entry) => {
          const active = entry.id === tab;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`inspector-tab-${entry.id}`}
              aria-selected={active}
              aria-controls={`inspector-panel-${entry.id}`}
              onClick={() => setTab(entry.id)}
              className={`flex flex-col items-center gap-0.5 py-2 -mb-px border-b-2 transition-colors ${
                active
                  ? 'border-[#0f6858] dark:border-teal-400 text-[#0f6858] dark:text-teal-300'
                  : 'border-transparent text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {TAB_ICONS[entry.id]}
              <span className="text-[9.5px] font-semibold leading-none">{entry.label}</span>
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`inspector-panel-${activeTabMeta.id}`}
        aria-labelledby={`inspector-tab-${activeTabMeta.id}`}
        className="flex-1 overflow-y-auto studio-scroll px-3 py-3 space-y-3"
        tabIndex={0}
        aria-label="Seções de personalização"
      >
        {activeTabMeta.sections.map((id) => renderSection(id))}
      </div>
    </aside>
  );
});
