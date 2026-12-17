import React from 'react';
import {
  ANIMATION_CHECK_REGIONS,
  hasAnyCheckedRegion,
} from '../../../engine/animation/procedural';
import type {
  AnimationCheckRegion,
  AnimationCheckState,
  ArmTorsoValidationSide,
  CollisionValidationStatus,
  RigIkTelemetry,
  TorsoZoneId,
  UpperLimbSegmentId,
} from '../../../types/character';
import { SegmentedField, SwitchField } from '../../InspectorControls';

export interface AnimationCheckPanelProps {
  value: AnimationCheckState;
  onChange: (next: AnimationCheckState) => void;
  telemetry: RigIkTelemetry | null;
}

const ALL_TRUE: Record<AnimationCheckRegion, boolean> = {
  headNeck: true,
  torso: true,
  arms: true,
  hands: true,
  legs: true,
  feet: true,
};

const ALL_FALSE: Record<AnimationCheckRegion, boolean> = {
  headNeck: false,
  torso: false,
  arms: false,
  hands: false,
  legs: false,
  feet: false,
};

const SEGMENT_LABELS: Record<UpperLimbSegmentId, string> = {
  upperArm: 'Braço',
  forearm: 'Antebraço',
  hand: 'Mão',
};

const TORSO_ZONE_LABELS: Record<TorsoZoneId, string> = {
  chest: 'Tórax',
  waist: 'Cintura',
  pelvis: 'Pelve',
};

const STATUS_STYLE: Record<
  CollisionValidationStatus,
  { label: string; dot: string; badge: string; bar: string }
> = {
  clear: {
    label: 'Livre',
    dot: 'bg-emerald-500',
    badge:
      'bg-emerald-50 text-emerald-700 border-emerald-200/90 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    bar: 'bg-emerald-500',
  },
  proximity: {
    label: 'Proximidade',
    dot: 'bg-amber-500',
    badge:
      'bg-amber-50 text-amber-700 border-amber-200/90 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    bar: 'bg-amber-500',
  },
  contact: {
    label: 'Contato',
    dot: 'bg-rose-500',
    badge:
      'bg-rose-50 text-rose-700 border-rose-200/90 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    bar: 'bg-rose-500',
  },
};

const ArmCollisionSideCard: React.FC<{ title: string; side: ArmTorsoValidationSide }> = ({
  title,
  side,
}) => {
  const st = STATUS_STYLE[side.status];
  const pct = Math.max(0, Math.min(100, (side.clearanceMm / 50) * 100));
  return (
    <div className="rounded-md bg-white dark:bg-[#191f2b] border border-slate-200/80 dark:border-white/10 p-1.5 space-y-1">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[9.5px] font-semibold text-slate-700 dark:text-slate-200">
          {title}
        </span>
        <span className="inline-flex items-center gap-1 text-[8.5px] font-medium text-slate-500 dark:text-slate-400">
          <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
          {st.label}
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[11px] font-mono-num font-semibold text-slate-800 dark:text-slate-100">
          {side.clearanceMm > 0 ? `+${side.clearanceMm.toFixed(1)}` : side.clearanceMm.toFixed(1)} mm
        </span>
        <span className="text-[8.5px] text-slate-400 dark:text-slate-400 truncate">
          {SEGMENT_LABELS[side.closestSegment]} × {TORSO_ZONE_LABELS[side.closestTorsoZone]}
        </span>
      </div>
      <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-150 ${st.bar}`}
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>
    </div>
  );
};

export const AnimationCheckPanel: React.FC<AnimationCheckPanelProps> = ({
  value,
  onChange,
  telemetry,
}) => {
  const activeCount = ANIMATION_CHECK_REGIONS.filter((r) => value.regions[r.id]).length;
  const anySelected = hasAnyCheckedRegion(value.regions);
  const collision = telemetry?.torsoArmCollision;

  const toggleRegion = (regionId: AnimationCheckRegion) => {
    onChange({
      ...value,
      regions: {
        ...value.regions,
        [regionId]: !value.regions[regionId],
      },
    });
  };

  const selectOnly = (regions: Partial<Record<AnimationCheckRegion, boolean>>) => {
    onChange({
      ...value,
      enabled: true,
      regions: { ...ALL_FALSE, ...regions },
    });
  };

  return (
    <div
      data-focus-label="Checagem de Animação & IK"
      className="pt-2.5 mt-1 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#0f6858] dark:text-teal-300">
          Checagem de Animação &amp; IK
        </span>
        {value.enabled && (
          <span className="text-[9.5px] font-mono-num text-slate-500 dark:text-slate-400">
            {activeCount}/{ANIMATION_CHECK_REGIONS.length} ativas
          </span>
        )}
      </div>

      <SwitchField
        label="Ativar checagem por parte do corpo"
        checked={value.enabled}
        onChange={(enabled) => {
          onChange({
            ...value,
            enabled,
            regions: enabled && !anySelected ? { ...ALL_FALSE, arms: true, legs: true } : value.regions,
          });
        }}
      />

      {value.enabled && (
        <div className="space-y-2.5 rounded-lg border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-2.5">
          <SegmentedField
            label="Modo de inspeção"
            value={value.mode}
            options={[
              { id: 'calibrate', label: 'Teste de amplitude IK' },
              { id: 'isolate', label: 'Isolar clipe ativo' },
            ]}
            onChange={(mode) => onChange({ ...value, mode })}
          />

          <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
            {value.mode === 'calibrate'
              ? 'Executa um ciclo dedicado de teste IK somente nas regiões marcadas (as demais ficam em repouso).'
              : 'Mantém a animação atual ativa somente nas regiões marcadas e trava o restante em repouso.'}
          </p>

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => onChange({ ...value, regions: { ...ALL_TRUE } })}
              className="px-2 py-0.5 rounded-md text-[9.5px] font-medium border border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 hover:border-[#0f6858]"
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...value, regions: { ...ALL_FALSE } })}
              className="px-2 py-0.5 rounded-md text-[9.5px] font-medium border border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 hover:border-slate-400"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => selectOnly({ arms: true, hands: true })}
              className="px-2 py-0.5 rounded-md text-[9.5px] font-medium border border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 hover:border-[#0f6858]"
            >
              Braços + Mãos
            </button>
            <button
              type="button"
              onClick={() => selectOnly({ legs: true, feet: true })}
              className="px-2 py-0.5 rounded-md text-[9.5px] font-medium border border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 hover:border-[#0f6858]"
            >
              Pernas + Pés
            </button>
          </div>

          <div
            className="grid grid-cols-2 gap-1.5"
            role="group"
            aria-label="Partes do corpo para checagem de IK"
          >
            {ANIMATION_CHECK_REGIONS.map((region) => {
              const checked = value.regions[region.id];
              return (
                <button
                  key={region.id}
                  type="button"
                  aria-pressed={checked}
                  title={region.description}
                  onClick={() => toggleRegion(region.id)}
                  className={`px-2 py-1.5 rounded-md border text-left transition-colors ${
                    checked
                      ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0b5546] dark:text-teal-200'
                      : 'border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.02] text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] font-medium leading-tight truncate">
                      {region.shortLabel}
                    </span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        checked ? 'bg-[#0f6858] dark:bg-teal-400' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </div>
                  <div className="text-[9px] text-slate-400 dark:text-slate-400 truncate mt-0.5">
                    {region.label}
                  </div>
                </button>
              );
            })}
          </div>

          {!anySelected && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400">
              Nenhuma parte marcada — personagem travado em pose neutra de repouso.
            </p>
          )}

          {telemetry && (
            <div className="pt-2 border-t border-slate-200/80 dark:border-white/10 space-y-2.5">
              <div>
                <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
                  Leitura de ângulos IK (ao vivo)
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  {[
                    { label: 'Joelho E', val: `${telemetry.kneeLeftDeg.toFixed(1)}°` },
                    { label: 'Joelho D', val: `${telemetry.kneeRightDeg.toFixed(1)}°` },
                    { label: 'Coluna', val: `${telemetry.spineTiltDeg.toFixed(1)}°` },
                    { label: 'Cotovelo E', val: `${telemetry.elbowLeftDeg.toFixed(1)}°` },
                    { label: 'Cotovelo D', val: `${telemetry.elbowRightDeg.toFixed(1)}°` },
                    { label: 'Cabeça', val: `${telemetry.headYawDeg.toFixed(1)}°` },
                  ].map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-md bg-white dark:bg-[#191f2b] border border-slate-200/80 dark:border-white/10 px-1.5 py-1"
                    >
                      <div className="text-[8.5px] text-slate-400 dark:text-slate-500 truncate">
                        {metric.label}
                      </div>
                      <div className="text-[11px] font-mono-num font-semibold text-slate-800 dark:text-slate-100">
                        {metric.val}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {collision && (
                <div
                  data-testid="torso-arm-collision-validator"
                  className="pt-2 border-t border-slate-200/80 dark:border-white/10 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Colisão Tronco × Braços
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-semibold ${
                        STATUS_STYLE[collision.overallStatus].badge
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          STATUS_STYLE[collision.overallStatus].dot
                        }`}
                      />
                      {STATUS_STYLE[collision.overallStatus].label}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[9.5px] text-slate-500 dark:text-slate-400">
                    <span>
                      Folga mín:{' '}
                      <strong className="font-mono-num text-slate-700 dark:text-slate-200">
                        {collision.minClearanceMm > 0
                          ? `+${collision.minClearanceMm.toFixed(1)}`
                          : collision.minClearanceMm.toFixed(1)}{' '}
                        mm
                      </strong>
                    </span>
                    <span>
                      Correções XPBD:{' '}
                      <strong className="font-mono-num text-slate-700 dark:text-slate-200">
                        {collision.activeCorrections}
                      </strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <ArmCollisionSideCard title="Braço E" side={collision.left} />
                    <ArmCollisionSideCard title="Braço D" side={collision.right} />
                  </div>

                  <SwitchField
                    label="Overlay 3D de colisão (Tronco × Braços)"
                    checked={Boolean(value.showCollisionOverlay)}
                    onChange={(showCollisionOverlay) =>
                      onChange({ ...value, showCollisionOverlay })
                    }
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
