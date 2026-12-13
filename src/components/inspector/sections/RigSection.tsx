import React, { useMemo, useState } from 'react';
import { MagnifyingGlass, Pause, Play, X } from '@phosphor-icons/react';
import { DEFAULT_CUSTOM_JOINTS } from '../../../core/catalog';
import { type CinevvaClipGroup } from '../../../engine/animation/cinevva';
import { useCinevvaCatalog } from '../../../hooks/useCinevvaCatalog';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { CustomJointOverrides } from '../../../types/character';
import { SegmentedField, SelectField, SliderField, SwitchField } from '../../InspectorControls';
import { RigSectionProps } from '../types';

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
  { id: 'poses', label: 'Poses' },
  { id: 'other', label: 'Outros' },
];

export const RigSection: React.FC<RigSectionProps> = ({
  artStyle,
  value,
  mpfb2,
  mhpacks,
  onPatch,
  onPatchMpfb2,
  onPatchMhPacks,
  onPatchJoint,
}) => {
  const { clips: allCineClips, loading: cinevvaLoading } = useCinevvaCatalog();
  const { catalog: mhCatalog } = useMhPackCatalog();
  const [cineGroup, setCineGroup] = useState<'all' | CinevvaClipGroup>('all');
  const [cineQuery, setCineQuery] = useState('');
  const [bvhQuery, setBvhQuery] = useState('');

  const cineClips = useMemo(() => {
    const q = cineQuery.trim().toLowerCase();
    return allCineClips.filter((c) => {
      if (cineGroup !== 'all' && c.group !== cineGroup) return false;
      if (!q) return true;
      return c.label.toLowerCase().includes(q) || c.source.toLowerCase().includes(q);
    });
  }, [allCineClips, cineGroup, cineQuery]);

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

      <SelectField
        label="Animação"
        value={value.externalClipId ? 'none' : value.animation}
        options={[
          { id: 'idle', label: 'Idle (Respiração)' },
          { id: 'walk', label: 'Caminhada' },
          { id: 'run', label: 'Corrida' },
          { id: 'wave', label: 'Saudação' },
          { id: 'jump', label: 'Salto' },
          { id: 'none', label: 'Nenhuma' },
        ]}
        onChange={(animation) => {
          onPatch({
            animation,
            isPlaying: animation !== 'none',
            externalClipId: null,
          });
          if (mhpacks.poseId) onPatchMhPacks({ poseId: null });
        }}
      />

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
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium rounded border transition-colors ${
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

      {/* Cinevva 359 CC0 Motion & Pose Library */}
      <div
        data-focus-label="Biblioteca Cinevva CC0 (359)"
        className="pt-2.5 mt-1 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            Biblioteca Cinevva CC0 ({allCineClips.length || 359})
          </span>
          {value.externalClipId && (
            <button
              type="button"
              onClick={() => onPatch({ externalClipId: null, animation: 'idle', isPlaying: true })}
              className="text-[10px] text-rose-500 hover:underline"
            >
              Desativar clipe
            </button>
          )}
        </div>

        {activeCineInfo && (
          <div className="rounded-lg border border-[#0f6858]/40 bg-[#e6f4f0]/60 dark:bg-teal-950/40 px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#0f6858] dark:text-teal-300 truncate">
                Ativo: {activeCineInfo.label}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num">
                {activeCineInfo.group} · {activeCineInfo.kind === 'pose' ? 'Pose' : `${activeCineInfo.duration.toFixed(2)}s`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onPatch({ externalClipId: null, animation: 'idle', isPlaying: true })}
              aria-label="Limpar clipe Cinevva"
              className="p-1 text-slate-400 hover:text-rose-500"
            >
              <X size={12} />
            </button>
          </div>
        )}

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

        <div className="relative">
          <MagnifyingGlass
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="search"
            value={cineQuery}
            onChange={(e) => setCineQuery(e.target.value)}
            placeholder="Buscar clipe (walk, sword, sit, crouch...)"
            aria-label="Buscar animação Cinevva"
            className="w-full pl-7 pr-7 py-1 text-[11.5px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0f6858]"
          />
          {cineQuery && (
            <button
              type="button"
              onClick={() => setCineQuery('')}
              aria-label="Limpar busca Cinevva"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {cinevvaLoading && allCineClips.length === 0 ? (
          <p className="text-[11px] text-slate-400 py-2 text-center">Carregando 359 clipes Cinevva...</p>
        ) : (
          <div className="max-h-48 overflow-y-auto studio-scroll border border-slate-200/80 dark:border-white/10 rounded-lg divide-y divide-slate-100 dark:divide-white/5">
            {cineClips.map((clip) => {
              const selected = value.externalClipId === clip.id;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => {
                    onPatch({
                      externalClipId: clip.id,
                      animation: 'none',
                      isPlaying: clip.kind !== 'pose',
                    });
                    if (mhpacks.poseId) onPatchMhPacks({ poseId: null });
                  }}
                  aria-pressed={selected}
                  className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left text-[11px] transition-colors ${
                    selected
                      ? 'bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0f6858] dark:text-teal-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="truncate">{clip.label}</span>
                  <span className="font-mono-num text-[9.5px] text-slate-400 shrink-0">
                    {clip.kind === 'pose' ? 'Pose' : `${clip.duration.toFixed(1)}s`}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <SegmentedField
          label="Root Motion (Cinevva)"
          value={value.externalRootMotion}
          options={[
            { id: 'in-place', label: 'No lugar (estúdio)' },
            { id: 'full', label: 'Deslocamento real' },
          ]}
          onChange={(externalRootMotion) => onPatch({ externalRootMotion })}
        />
      </div>

      {/* MakeHuman BVH Poses (41) */}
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

      <SwitchField
        label="Exibir esqueleto (Rig)"
        checked={value.showSkeleton}
        onChange={(showSkeleton) => onPatch({ showSkeleton })}
      />

      <SwitchField label="Exibir malha-base" checked={value.showBaseMesh} onChange={(showBaseMesh) => onPatch({ showBaseMesh })} />
      <SwitchField label="Evitar interseção dos membros" checked={value.preventIntersections} onChange={(preventIntersections) => onPatch({ preventIntersections })} />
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
