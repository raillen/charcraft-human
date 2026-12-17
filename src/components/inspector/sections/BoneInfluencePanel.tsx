import React, { useMemo } from 'react';
import { DEFAULT_BONE_WEIGHT_ADJUSTMENT } from '../../../core/catalog';
import { BONE_WEIGHT_GROUPS } from '../../../engine/anatomy/boneWeightTools';
import type {
  BoneWeightAdjustment,
  BoneWeightDebugState,
  BoneWeightGroupId,
  BoneWeightGroupStats,
  BoneWeightOverrides,
} from '../../../types/character';
import { SegmentedField, SelectField, SliderField, SwitchField } from '../../InspectorControls';

export interface BoneInfluencePanelProps {
  debug: BoneWeightDebugState;
  onChangeDebug: (next: BoneWeightDebugState) => void;
  overrides: BoneWeightOverrides;
  onChangeOverrides: (next: BoneWeightOverrides) => void;
  stats: BoneWeightGroupStats | null;
}

function isDefaultAdjustment(adj: BoneWeightAdjustment | undefined): boolean {
  if (!adj) return true;
  return (
    Math.abs(adj.gain - DEFAULT_BONE_WEIGHT_ADJUSTMENT.gain) < 0.005 &&
    adj.smooth === DEFAULT_BONE_WEIGHT_ADJUSTMENT.smooth &&
    Math.abs(adj.contrast - DEFAULT_BONE_WEIGHT_ADJUSTMENT.contrast) < 0.005
  );
}

export const BoneInfluencePanel: React.FC<BoneInfluencePanelProps> = ({
  debug,
  onChangeDebug,
  overrides,
  onChangeOverrides,
  stats,
}) => {
  const groupMeta = useMemo(
    () => BONE_WEIGHT_GROUPS.find((g) => g.id === debug.selectedGroup) ?? BONE_WEIGHT_GROUPS[0],
    [debug.selectedGroup]
  );

  const currentAdjustment: BoneWeightAdjustment =
    overrides[debug.selectedGroup] ?? DEFAULT_BONE_WEIGHT_ADJUSTMENT;

  const modifiedGroupCount = useMemo(
    () =>
      (Object.keys(overrides) as BoneWeightGroupId[]).filter(
        (key) => !isDefaultAdjustment(overrides[key])
      ).length,
    [overrides]
  );

  const hasCurrentOverride = !isDefaultAdjustment(overrides[debug.selectedGroup]);

  const patchGroupAdjustment = (patch: Partial<BoneWeightAdjustment>) => {
    const merged: BoneWeightAdjustment = {
      ...DEFAULT_BONE_WEIGHT_ADJUSTMENT,
      ...overrides[debug.selectedGroup],
      ...patch,
    };
    const next: BoneWeightOverrides = { ...overrides };
    if (isDefaultAdjustment(merged)) {
      delete next[debug.selectedGroup];
    } else {
      next[debug.selectedGroup] = merged;
    }
    onChangeOverrides(next);
  };

  const resetCurrentGroup = () => {
    if (!overrides[debug.selectedGroup]) return;
    const next: BoneWeightOverrides = { ...overrides };
    delete next[debug.selectedGroup];
    onChangeOverrides(next);
  };

  const resetAllGroups = () => {
    if (modifiedGroupCount === 0) return;
    onChangeOverrides({});
  };

  const coveragePct =
    stats && stats.totalVertices > 0
      ? Math.round((stats.affectedVertices / stats.totalVertices) * 100)
      : 0;

  return (
    <div
      data-focus-label="Influência dos Bones (Skinning)"
      className="pt-2.5 mt-1 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0f6858] dark:text-teal-300">
          Influência dos Bones (Skinning)
        </span>
        {modifiedGroupCount > 0 && (
          <button
            type="button"
            onClick={resetAllGroups}
            className="text-[10px] text-rose-500 hover:underline"
          >
            Resetar tudo ({modifiedGroupCount})
          </button>
        )}
      </div>

      <SwitchField
        label="Visualizar mapa de calor (Pesos)"
        checked={debug.enabled}
        onChange={(enabled) => onChangeDebug({ ...debug, enabled })}
      />

      <SelectField
        label="Conjunto de bones"
        value={debug.selectedGroup}
        options={BONE_WEIGHT_GROUPS.map((g) => ({
          id: g.id,
          label: !isDefaultAdjustment(overrides[g.id]) ? `${g.label} (editado)` : g.label,
        }))}
        onChange={(selectedGroup) => onChangeDebug({ ...debug, selectedGroup })}
      />

      {groupMeta.bilateral && (
        <SegmentedField
          label="Lado inspecionado"
          value={debug.side}
          options={[
            { id: 'both', label: 'Ambos' },
            { id: 'L', label: 'Esquerdo' },
            { id: 'R', label: 'Direito' },
          ]}
          onChange={(side) => onChangeDebug({ ...debug, side })}
        />
      )}

      <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
        {groupMeta.description}
      </p>

      {debug.enabled && (
        <div className="rounded-lg border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.02] p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[9.5px] font-mono-num text-slate-500 dark:text-slate-400">
            <span>0% (Sem peso)</span>
            <span>50%</span>
            <span>100% (Máx.)</span>
          </div>
          <div
            aria-label="Escala de cores do mapa de calor de skinning"
            className="h-2 w-full rounded-full"
            style={{
              background:
                'linear-gradient(90deg, #101f4d 0%, #0d94b8 25%, #24c25e 50%, #f5cc1b 75%, #e6261f 100%)',
            }}
          />
          {stats && (
            <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-slate-600 dark:text-slate-300 font-mono-num">
              <span>
                {stats.affectedVertices.toLocaleString('pt-BR')} verts ({coveragePct}%)
              </span>
              <span>
                Média {(stats.avgWeight * 100).toFixed(0)}% · Máx {(stats.maxWeight * 100).toFixed(0)}%
              </span>
            </div>
          )}
          {stats && stats.matchedBoneNames.length > 0 && (
            <div
              className="text-[9.5px] text-slate-400 dark:text-slate-500 truncate"
              title={stats.matchedBoneNames.join(', ')}
            >
              Ossos ({stats.matchedBoneNames.length}): {stats.matchedBoneNames.slice(0, 4).join(', ')}
              {stats.matchedBoneNames.length > 4 ? ` +${stats.matchedBoneNames.length - 4}` : ''}
            </div>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-slate-200/80 dark:border-white/10 bg-white dark:bg-white/[0.02] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-semibold text-slate-700 dark:text-slate-200">
            Correção de influência · {groupMeta.label}
          </span>
          {hasCurrentOverride && (
            <button
              type="button"
              onClick={resetCurrentGroup}
              className="text-[10px] text-[#0f6858] dark:text-teal-300 hover:underline"
            >
              Resetar grupo
            </button>
          )}
        </div>

        <SliderField
          label="Força da influência (Ganho)"
          value={currentAdjustment.gain}
          min={0.2}
          max={2.5}
          step={0.05}
          defaultValue={1}
          unit="x"
          onChange={(gain) => patchGroupAdjustment({ gain })}
        />

        <SliderField
          label="Suavização de malha"
          value={currentAdjustment.smooth}
          min={0}
          max={6}
          step={1}
          defaultValue={0}
          unit="x"
          onChange={(smooth) => patchGroupAdjustment({ smooth: Math.round(smooth) })}
        />

        <SliderField
          label="Nitidez / Falloff"
          value={currentAdjustment.contrast}
          min={0.4}
          max={2.2}
          step={0.05}
          defaultValue={1}
          onChange={(contrast) => patchGroupAdjustment({ contrast })}
        />
      </div>
    </div>
  );
};
