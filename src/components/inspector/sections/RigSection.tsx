import React, { useEffect, useMemo, useState } from 'react';
import { CaretDown, CaretRight, MagnifyingGlass, Pause, Play, X } from '@phosphor-icons/react';
import { DEFAULT_CUSTOM_JOINTS } from '../../../core/catalog';
import {
  isBandaiPack,
  isCmuPack,
  isMixamoSamplePack,
  type CinevvaClipGroup,
} from '../../../engine/animation/cinevva';
import {
  PROCEDURAL_ANIMATION_CATALOG,
  PROCEDURAL_CATEGORIES,
  getProceduralClipMeta,
  type ProceduralAnimCategory,
} from '../../../engine/animation/procedural';
import { useCinevvaCatalog } from '../../../hooks/useCinevvaCatalog';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { CustomJointOverrides } from '../../../types/character';
import { useClipThumbnails } from '../../../hooks/useClipThumbnails';
import { SegmentedField, SelectField, SliderField, SwitchField } from '../../InspectorControls';
import { ClipCard } from '../ClipCard';
import { RigSectionProps } from '../types';
import { AnimationCheckPanel } from './AnimationCheckPanel';
import { BoneInfluencePanel } from './BoneInfluencePanel';

interface JointDescriptor {
  joint: keyof CustomJointOverrides;
  axis: 'x' | 'y' | 'z';
  label: string;
  min: number;
  max: number;
}

const JOINT_CONTROLS: readonly JointDescriptor[] = [
  { joint: 'head', axis: 'y', label: 'Cabeça (Yaw)', min: -45, max: 45 },
  { joint: 'spine', axis: 'x', label: 'Coluna (Inclinação)', min: -35, max: 35 },
  { joint: 'upperArmL', axis: 'z', label: 'Braço Esq. (Abrir)', min: -20, max: 150 },
  { joint: 'upperArmR', axis: 'z', label: 'Braço Dir. (Abrir)', min: -150, max: 20 },
  { joint: 'forearmL', axis: 'x', label: 'Antebraço Esq.', min: -130, max: 10 },
  { joint: 'forearmR', axis: 'x', label: 'Antebraço Dir.', min: -130, max: 10 },
  { joint: 'thighL', axis: 'x', label: 'Perna Esq.', min: -70, max: 60 },
  { joint: 'thighR', axis: 'x', label: 'Perna Dir.', min: -70, max: 60 },
  { joint: 'thighL', axis: 'z', label: 'Abertura da perna esquerda', min: -30, max: 55 },
  { joint: 'thighR', axis: 'z', label: 'Abertura da perna direita', min: -55, max: 30 },
  { joint: 'shinL', axis: 'x', label: 'Flexão do joelho esquerdo', min: 0, max: 135 },
  { joint: 'shinR', axis: 'x', label: 'Flexão do joelho direito', min: 0, max: 135 },
];

const CINEVVA_GROUPS: Array<{ id: 'all' | CinevvaClipGroup; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'locomotion', label: 'Locom.' },
  { id: 'combat', label: 'Combate' },
  { id: 'interaction', label: 'Inter.' },
  { id: 'traversal', label: 'Trav.' },
  { id: 'emote', label: 'Emotes' },
  { id: 'zombie', label: 'Zumbi' },
  { id: 'other', label: 'Outros' },
  { id: 'mixamo', label: 'Mixamo (estudo)' },
  { id: 'cmu', label: 'CMU (mocap)' },
  { id: 'bandai', label: 'Bandai Namco (estudo)' },
];

const GROUP_LABELS: Record<string, string> = {
  locomotion: 'Locomoção',
  combat: 'Combate',
  interaction: 'Interação',
  traversal: 'Travessia',
  emote: 'Emote',
  zombie: 'Zumbi',
  poses: 'Pose',
  other: 'Outros',
  mixamo: 'Mixamo',
  cmu: 'CMU',
  bandai: 'Bandai',
};

/** Header name of the library a group belongs to. */
const LIBRARY_LABELS: Record<string, string> = {
  mixamo: 'Mixamo',
  cmu: 'CMU Mocap',
  bandai: 'Bandai Namco (CC BY-NC)',
};

/** Card placeholder for clips without a pre-rendered thumbnail. */
function clipPlaceholder(pack: string): string | undefined {
  if (isMixamoSamplePack(pack)) return 'Mixamo';
  if (isCmuPack(pack)) return 'CMU';
  if (isBandaiPack(pack)) return 'Bandai';
  return undefined;
}
const groupLabel = (group: string) => GROUP_LABELS[group] ?? group;

/** Cards rendered per page; the grid grows with "Mostrar mais". */
const PAGE_SIZE = 36;

export const RigSection: React.FC<RigSectionProps> = ({
  artStyle,
  value,
  mpfb2,
  mhpacks,
  onPatch,
  onPatchMpfb2,
  onPatchMhPacks,
  onPatchJoint,
  animationCheck,
  onChangeAnimationCheck,
  ikTelemetry,
  boneWeightDebug,
  onChangeBoneWeightDebug,
  boneWeightStats,
}) => {
  const { clips: allCineClips, loading: cinevvaLoading } = useCinevvaCatalog();
  const { catalog: mhCatalog } = useMhPackCatalog();
  const [procCategory, setProcCategory] = useState<'all' | ProceduralAnimCategory>('all');
  const [showStudyLibs, setShowStudyLibs] = useState<boolean>(() => Boolean(value.externalClipId));
  const [cineGroup, setCineGroup] = useState<'all' | CinevvaClipGroup>('all');
  const [cineQuery, setCineQuery] = useState('');
  const [bvhQuery, setBvhQuery] = useState('');
  const thumbnails = useClipThumbnails();
  const [libraryTab, setLibraryTabState] = useState<'motion' | 'pose'>(() =>
    allCineClips.find((c) => c.id === value.externalClipId)?.kind === 'pose' || mhpacks.poseId ? 'pose' : 'motion'
  );
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const setLibraryTab = (tab: 'motion' | 'pose') => {
    setLibraryTabState(tab);
    setVisibleCount(PAGE_SIZE);
  };
  useEffect(() => setVisibleCount(PAGE_SIZE), [cineQuery, cineGroup]);
  useEffect(() => {
    if (value.externalClipId) setShowStudyLibs(true);
  }, [value.externalClipId]);

  const motionCount = useMemo(() => allCineClips.filter((c) => c.kind !== 'pose').length, [allCineClips]);
  const poseCount = allCineClips.length - motionCount;

  const filteredProcedural = useMemo(
    () =>
      procCategory === 'all'
        ? PROCEDURAL_ANIMATION_CATALOG
        : PROCEDURAL_ANIMATION_CATALOG.filter((clip) => clip.category === procCategory),
    [procCategory]
  );

  const activeProceduralMeta = useMemo(
    () => (!value.externalClipId ? getProceduralClipMeta(value.animation) : undefined),
    [value.animation, value.externalClipId]
  );

  const cineClips = useMemo(() => {
    const q = cineQuery.trim().toLowerCase();
    return allCineClips.filter((c) => {
      if ((c.kind === 'pose') !== (libraryTab === 'pose')) return false;
      if (libraryTab === 'motion' && cineGroup !== 'all' && c.group !== cineGroup) return false;
      if (!q) return true;
      return c.label.toLowerCase().includes(q) || c.source.toLowerCase().includes(q);
    });
  }, [allCineClips, cineGroup, cineQuery, libraryTab]);

  const activeCineInfo = useMemo(
    () => (value.externalClipId ? allCineClips.find((c) => c.id === value.externalClipId) : null),
    [allCineClips, value.externalClipId]
  );

  const bvhPoses = useMemo(() => {
    const all = mhCatalog?.poses ?? [];
    const q = bvhQuery.trim().toLowerCase();
    return q
      ? all.filter((p) => p.name.toLowerCase().includes(q) || p.author.toLowerCase().includes(q))
      : all;
  }, [mhCatalog, bvhQuery]);

  const externalLibraryOpen = libraryTab === 'pose' || showStudyLibs;

  return (
    <>
      {artStyle === 'mpfb2' && (
        <SelectField
          label="Esqueleto base (MPFB2)"
          value={mpfb2.rigPreset}
          options={[
            { id: 'default', label: 'MPFB2 Default (163 ossos)' },
            { id: 'game_engine', label: 'Game Engine (53 ossos)' },
            { id: 'game_engine_with_breast', label: 'Game Engine + Bust (55 ossos)' },
            { id: 'mixamo', label: 'Mixamo (52 ossos)' },
          ]}
          onChange={(rigPreset) => onPatchMpfb2({ rigPreset })}
        />
      )}

      <div
        role="tablist"
        aria-label="Animações ou poses"
        className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-white/5"
      >
        {([
          { id: 'motion', label: `Animações IK (${PROCEDURAL_ANIMATION_CATALOG.length})` },
          { id: 'pose', label: `Poses (${poseCount || 99})` },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={libraryTab === t.id}
            onClick={() => setLibraryTab(t.id)}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
              libraryTab === t.id
                ? 'bg-white dark:bg-[#1E222A] text-[#0f6858] dark:text-teal-300 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {libraryTab === 'pose' ? (
        <SelectField
          label="Pose estática"
          value={value.pose}
          options={[
            { id: 'neutral', label: 'Pose Neutra' },
            { id: 'tpose', label: 'T-Pose' },
            { id: 'apose', label: 'A-Pose' },
            { id: 'heroic', label: 'Heroica' },
            { id: 'relaxed', label: 'Relaxada' },
            { id: 'wave', label: 'Acenando' },
            { id: 'custom', label: 'Personalizada' },
          ]}
          onChange={(pose) => {
            onPatch({ pose, isPlaying: false, externalClipId: null });
            if (mhpacks.poseId) onPatchMhPacks({ poseId: null });
          }}
        />
      ) : (
        <div className="space-y-2.5" data-focus-label="Motor Procedural IK & Bendy Bones">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0f6858] dark:text-teal-300">
              Animações Procedurais (IK + Bendy)
            </span>
            {!value.externalClipId && value.animation !== 'none' && (
              <button
                type="button"
                onClick={() => onPatch({ animation: 'none', isPlaying: false })}
                className="text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                Parar
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Categorias procedurais">
            {PROCEDURAL_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setProcCategory(cat.id)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                  procCategory === cat.id
                    ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300'
                    : 'border-slate-200/90 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-700'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto studio-scroll pr-0.5">
            {filteredProcedural.map((clip) => {
              const selected = !value.externalClipId && value.animation === clip.id;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => {
                    onPatch({
                      animation: clip.id,
                      isPlaying: true,
                      externalClipId: null,
                    });
                    if (mhpacks.poseId) onPatchMhPacks({ poseId: null });
                  }}
                  aria-pressed={selected}
                  className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                    selected
                      ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0b5546] dark:text-teal-200 shadow-xs'
                      : 'border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.02] text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-white/20'
                  }`}
                >
                  <div className="text-[11px] font-medium leading-tight truncate">{clip.label}</div>
                  <div className="text-[9.5px] font-mono-num text-slate-400 dark:text-slate-400 mt-0.5">
                    {clip.duration.toFixed(2)}s
                  </div>
                </button>
              );
            })}
          </div>

          {activeProceduralMeta && (
            <p className="text-[10.5px] leading-snug text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 rounded-lg px-2.5 py-1.5">
              {activeProceduralMeta.description}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onPatch({
                  isPlaying: !value.isPlaying,
                  animation:
                    !value.externalClipId && value.animation === 'none' ? 'idle' : value.animation,
                })
              }
              aria-pressed={value.isPlaying}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium rounded-lg border transition-colors ${
                value.isPlaying
                  ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0b5546] dark:text-[#5eead4]'
                  : 'border-[#E2E5EA] dark:border-[#2C323F] text-[#181A1F] dark:text-[#F1F3F5] hover:bg-[#F4F5F7] dark:hover:bg-[#1E222A]'
              }`}
            >
              {value.isPlaying ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
              <span>{value.isPlaying ? 'Pausar loop' : 'Reproduzir loop'}</span>
            </button>
          </div>

          <SliderField
            label="Velocidade animação"
            value={value.animationSpeed}
            min={0.25}
            max={2.5}
            defaultValue={1}
            unit="x"
            onChange={(animationSpeed) => onPatch({ animationSpeed })}
          />

          <div className="pt-2 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
              Solucionador IK &amp; Bendy Bones (Ribbon)
            </span>
            <SwitchField
              label="Inverse Kinematics (2-Bone IK)"
              checked={value.ikEnabled}
              onChange={(ikEnabled) => onPatch({ ikEnabled })}
            />
            <SwitchField
              label="Fixar pés no chão (Foot Lock)"
              checked={value.footLocking}
              onChange={(footLocking) => onPatch({ footLocking })}
            />
            <SliderField
              label="Bendy Bones / Ribbon"
              value={value.bendyStrength}
              min={0}
              max={1}
              defaultValue={0.65}
              onChange={(bendyStrength) => onPatch({ bendyStrength })}
            />
            <SliderField
              label="Estabilizar olhar (Look-At)"
              value={value.lookAtStrength}
              min={0}
              max={1}
              defaultValue={0.6}
              onChange={(lookAtStrength) => onPatch({ lookAtStrength })}
            />
          </div>
        </div>
      )}

      <AnimationCheckPanel
        value={animationCheck}
        onChange={onChangeAnimationCheck}
        telemetry={ikTelemetry}
      />

      <BoneInfluencePanel
        debug={boneWeightDebug}
        onChangeDebug={onChangeBoneWeightDebug}
        overrides={value.boneWeightOverrides ?? {}}
        onChangeOverrides={(boneWeightOverrides) => onPatch({ boneWeightOverrides })}
        stats={boneWeightStats}
      />

      {/* External mocap study/reference libraries (collapsible in motion tab so Procedural IK stays primary). */}
      <div
        data-focus-label="Bibliotecas externas (estudo / referência)"
        className="pt-2.5 mt-1 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          {libraryTab === 'motion' ? (
            <button
              type="button"
              onClick={() => setShowStudyLibs((v) => !v)}
              aria-expanded={showStudyLibs}
              className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] hover:text-slate-800 dark:hover:text-slate-200"
            >
              {showStudyLibs ? <CaretDown size={11} /> : <CaretRight size={11} />}
              <span>
                Bibliotecas externas (estudo · {motionCount || 260})
              </span>
            </button>
          ) : (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
              Poses Cinevva CC0 ({cineClips.length})
            </span>
          )}
          {value.externalClipId && (
            <button
              type="button"
              onClick={() => onPatch({ externalClipId: null, animation: 'idle', isPlaying: true })}
              className="text-[10px] text-rose-500 hover:underline"
            >
              Voltar ao IK
            </button>
          )}
        </div>

        {activeCineInfo && (
          <div className="rounded-lg border border-[#0f6858]/40 bg-[#e6f4f0]/60 dark:bg-teal-950/40 px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#0f6858] dark:text-teal-300 truncate">
                Referência ativa: {activeCineInfo.label}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num">
                {activeCineInfo.kind === 'pose' ? 'Pose estática' : `${groupLabel(activeCineInfo.group)} · ${activeCineInfo.duration.toFixed(2)}s`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onPatch({ externalClipId: null, animation: 'idle', isPlaying: true })}
              aria-label="Limpar clipe externo"
              className="p-1 text-slate-400 hover:text-rose-500"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {externalLibraryOpen && (
          <>
            {libraryTab === 'motion' && (
              <>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-snug">
                  Clipes externos mantidos como base de estudo/comparação para o motor procedural IK ({(LIBRARY_LABELS[cineGroup]) || 'Cinevva / Mixamo / CMU / Bandai'}).
                </p>
                <div className="flex flex-wrap gap-1">
                  {CINEVVA_GROUPS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setCineGroup(g.id)}
                      className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-medium border transition-colors ${
                        cineGroup === g.id
                          ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300'
                          : 'border-slate-200/90 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="relative">
              <MagnifyingGlass
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="search"
                value={cineQuery}
                onChange={(e) => setCineQuery(e.target.value)}
                placeholder={libraryTab === 'pose' ? 'Buscar pose (sit, yoga, fight...)' : 'Buscar referência externa (walk, sword, crouch...)'}
                aria-label="Buscar na biblioteca externa"
                className="w-full pl-7 pr-7 py-1 text-[11.5px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0f6858]"
              />
              {cineQuery && (
                <button
                  type="button"
                  onClick={() => setCineQuery('')}
                  aria-label="Limpar busca externa"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {cinevvaLoading && allCineClips.length === 0 ? (
              <p className="text-[11px] text-slate-400 py-2 text-center">Carregando biblioteca externa...</p>
            ) : cineClips.length === 0 ? (
              <p className="text-[11px] text-slate-400 py-2 text-center">Nenhum clipe encontrado.</p>
            ) : (
              <div className="max-h-[20rem] overflow-y-auto studio-scroll pr-0.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {cineClips.slice(0, visibleCount).map((clip) => (
                    <ClipCard
                      key={clip.id}
                      label={clip.label}
                      meta={clip.kind === 'pose' ? 'Pose' : `${groupLabel(clip.group)} · ${clip.duration.toFixed(1)}s`}
                      thumbnail={thumbnails?.clips[clip.id]}
                      placeholder={clipPlaceholder(clip.pack)}
                      selected={value.externalClipId === clip.id}
                      onSelect={() => {
                        onPatch({
                          externalClipId: clip.id,
                          animation: 'none',
                          isPlaying: clip.kind !== 'pose',
                        });
                        if (mhpacks.poseId) onPatchMhPacks({ poseId: null });
                      }}
                    />
                  ))}
                </div>
                {cineClips.length > visibleCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                    className="mt-1.5 w-full py-1 text-[10.5px] text-[#0f6858] dark:text-teal-300 border border-dashed border-[#0f6858]/40 rounded-md hover:bg-[#e6f4f0]/60"
                  >
                    Mostrar mais ({cineClips.length - visibleCount})
                  </button>
                )}
              </div>
            )}

            {libraryTab === 'motion' && (
              <SegmentedField
                label="Root Motion (externo)"
                value={value.externalRootMotion}
                options={[
                  { id: 'in-place', label: 'No lugar (estúdio)' },
                  { id: 'full', label: 'Deslocamento real' },
                ]}
                onChange={(externalRootMotion) => onPatch({ externalRootMotion })}
              />
            )}
          </>
        )}
      </div>

      {libraryTab === 'pose' && (
      <div
        data-focus-label="Poses BVH MakeHuman (41)"
        className="pt-2.5 mt-1 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            Poses BVH MakeHuman ({mhCatalog?.poses.length ?? 41})
          </span>
          {mhpacks.poseId && (
            <button
              type="button"
              onClick={() => onPatchMhPacks({ poseId: null })}
              className="text-[10px] text-rose-500 hover:underline"
            >
              Limpar pose BVH
            </button>
          )}
        </div>
        <div className="relative">
          <MagnifyingGlass
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="search"
            value={bvhQuery}
            onChange={(e) => setBvhQuery(e.target.value)}
            placeholder="Filtrar pose BVH..."
            aria-label="Filtrar poses BVH MakeHuman"
            className="w-full pl-7 pr-2.5 py-1 text-[11px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0f6858]"
          />
        </div>
        <div className="max-h-36 overflow-y-auto studio-scroll border border-slate-200/80 dark:border-white/10 rounded-lg divide-y divide-slate-100 dark:divide-white/5">
          {bvhPoses.map((pose) => {
            const active = mhpacks.poseId === pose.id && !value.externalClipId;
            return (
              <button
                key={pose.id}
                type="button"
                onClick={() => {
                  onPatchMhPacks({ poseId: pose.id });
                  onPatch({ externalClipId: null, animation: 'none', pose: 'neutral', isPlaying: false });
                }}
                aria-pressed={active}
                className={`w-full px-2.5 py-1 flex items-center justify-between gap-2 text-left text-[11px] transition-colors ${
                  active
                    ? 'bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0f6858] dark:text-teal-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                }`}
              >
                <span className="truncate">{pose.name}</span>
                <span className="text-[9.5px] text-slate-400 shrink-0">{pose.author}</span>
              </button>
            );
          })}
        </div>
      </div>
      )}
      <div className="pt-2 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
          Física de colisão corporal
        </span>
        <SwitchField
          label="Colisão entre partes do corpo"
          checked={value.preventIntersections}
          onChange={(preventIntersections) => onPatch({ preventIntersections })}
        />
        {value.preventIntersections && (
          <SliderField
            label="Margem de separação"
            value={value.collisionMargin}
            min={0}
            max={0.04}
            step={0.002}
            defaultValue={0.012}
            unit="m"
            onChange={(collisionMargin) => onPatch({ collisionMargin })}
          />
        )}
      </div>

      <SwitchField
        label="Exibir esqueleto (Rig)"
        checked={value.showSkeleton}
        onChange={(showSkeleton) => onPatch({ showSkeleton })}
      />

      <SwitchField label="Exibir malha-base" checked={value.showBaseMesh} onChange={(showBaseMesh) => onPatch({ showBaseMesh })} />
      <SliderField label="Fechar mão esquerda" value={value.gripLeft} min={0} max={1} defaultValue={0} onChange={(gripLeft) => onPatch({ gripLeft })} />
      <SliderField label="Fechar mão direita" value={value.gripRight} min={0} max={1} defaultValue={0} onChange={(gripRight) => onPatch({ gripRight })} />

      <div className="pt-2 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#64748B]">Controle de articulações</span>
          <button
            type="button"
            onClick={() =>
              onPatch({
                pose: 'custom',
                isPlaying: false,
                externalClipId: null,
                customJoints: structuredClone(DEFAULT_CUSTOM_JOINTS),
              })
            }
            className="text-[10.5px] text-[#0f6858] hover:underline"
          >
            Resetar juntas
          </button>
        </div>
        {JOINT_CONTROLS.map(({ joint, axis, label, min, max }) => (
          <SliderField
            key={`${joint}-${axis}`}
            label={label}
            value={value.customJoints[joint][axis]}
            min={min}
            max={max}
            step={1}
            unit="°"
            onChange={(nextValue) => onPatchJoint(joint, axis, nextValue)}
          />
        ))}
      </div>
    </>
  );
};
