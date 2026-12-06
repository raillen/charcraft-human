import React from 'react';
import { Pause, Play } from '@phosphor-icons/react';
import { DEFAULT_CUSTOM_JOINTS } from '../../../core/catalog';
import { CustomJointOverrides } from '../../../types/character';
import { SelectField, SliderField, SwitchField } from '../../InspectorControls';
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

export const RigSection: React.FC<RigSectionProps> = ({ value, onPatch, onPatchJoint }) => (
  <>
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
      onChange={(pose) => onPatch({ pose, isPlaying: false })}
    />

    <div className="flex items-center gap-2 pt-1">
      <div className="flex-1">
        <SelectField
          label="Animação"
          value={value.animation}
          options={[
            { id: 'idle', label: 'Idle (Respiração)' },
            { id: 'walk', label: 'Caminhada' },
            { id: 'run', label: 'Corrida' },
            { id: 'wave', label: 'Saudação' },
            { id: 'jump', label: 'Salto' },
            { id: 'none', label: 'Nenhuma' },
          ]}
          onChange={(animation) => onPatch({ animation, isPlaying: animation !== 'none' })}
        />
      </div>
    </div>

    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() =>
          onPatch({
            isPlaying: !value.isPlaying,
            animation: value.animation === 'none' ? 'idle' : value.animation,
          })
        }
        aria-pressed={value.isPlaying}
        className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium rounded border transition-colors ${
          value.isPlaying
            ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 text-[#1D4ED8] dark:text-[#93C5FD]'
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
              customJoints: structuredClone(DEFAULT_CUSTOM_JOINTS),
            })
          }
          className="text-[10.5px] text-[#2563EB] hover:underline"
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
