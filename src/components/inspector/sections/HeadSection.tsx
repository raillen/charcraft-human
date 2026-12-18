import React from 'react';
import { CREATURE_EAR_OPTIONS, CREATURE_HORN_OPTIONS } from '../../../core/catalog';
import { ArtStyleId, CreatureParams, HeadParams, MhPacksParams, Mpfb2Params } from '../../../types/character';
import { ColorField, SelectField, SliderField } from '../../InspectorControls';
import { MhPackTargetGroup } from '../../controls/MhPackTargetGroup';
import { SliceSectionProps } from '../types';

interface HeadSectionProps extends SliceSectionProps<HeadParams> {
  artStyle: ArtStyleId;
  mpfb2: Mpfb2Params;
  mhpacks: MhPacksParams;
  creature: CreatureParams;
  onPatchMpfb2: (patch: Partial<Mpfb2Params>) => void;
  onPatchCreature: (patch: Partial<CreatureParams>) => void;
  onPatchMhTarget: (targetId: string, weight: number) => void;
  onResetMhTargets: () => void;
}

const GroupHeader: React.FC<{ title: string }> = ({ title }) => (
  <div className="pt-2.5 pb-1 mt-1 border-t border-[#E2E5EA] dark:border-[#262B35] text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
    {title}
  </div>
);

export const HeadSection: React.FC<HeadSectionProps> = ({
  artStyle,
  value,
  mpfb2,
  mhpacks,
  creature,
  onPatch,
  onPatchMpfb2,
  onPatchCreature,
  onPatchMhTarget,
  onResetMhTargets,
}) => (
  <>
    <GroupHeader title="Crânio & Proporções Faciais" />
    {artStyle === 'mpfb2' && (
      <>
        <SelectField
          label="Formato craniano (MPFB2)"
          value={value.headShape}
          options={[
            { id: 'oval', label: 'Oval' },
            { id: 'round', label: 'Redondo' },
            { id: 'square', label: 'Quadrado' },
            { id: 'diamond', label: 'Diamante' },
            { id: 'heart', label: 'Triangular invertido' },
            { id: 'rectangle', label: 'Retangular' },
            { id: 'triangle', label: 'Triangular' },
          ]}
          onChange={(headShape) => onPatch({ headShape })}
        />
        <SliderField label="Assimetria facial natural" value={mpfb2.asymmetry} min={0} max={1} defaultValue={0.15} onChange={(asymmetry) => onPatchMpfb2({ asymmetry })} />
      </>
    )}
    <SliderField label="Altura da cabeça" value={value.faceHeight} min={0.86} max={1.16} defaultValue={1} onChange={(faceHeight) => onPatch({ faceHeight })} />
    <SliderField label="Largura do rosto" value={value.faceWidth} min={0.8} max={1.2} defaultValue={1} onChange={(faceWidth) => onPatch({ faceWidth })} />
    <SliderField label="Profundidade facial" value={value.faceDepth} min={0.85} max={1.15} defaultValue={1} onChange={(faceDepth) => onPatch({ faceDepth })} />
    <SliderField label="Largura da testa" value={value.foreheadWidth} min={0.82} max={1.2} defaultValue={1} onChange={(foreheadWidth) => onPatch({ foreheadWidth })} />

    <GroupHeader title="Mandíbula & Queixo" />
    <SliderField label="Largura da mandíbula" value={value.jawWidth} min={0.7} max={1.25} defaultValue={0.92} onChange={(jawWidth) => onPatch({ jawWidth })} />
    <SliderField label="Definição da mandíbula" value={value.jawAngle} min={0} max={1} defaultValue={0.5} onChange={(jawAngle) => onPatch({ jawAngle })} />
    <SliderField label="Largura do queixo" value={value.chinWidth} min={0.72} max={1.26} defaultValue={1} onChange={(chinWidth) => onPatch({ chinWidth })} />
    <SliderField label="Comprimento do queixo" value={value.chinLength} min={0.75} max={1.25} defaultValue={0.98} onChange={(chinLength) => onPatch({ chinLength })} />
    <SliderField label="Projeção do queixo" value={value.chinProjection} min={0} max={1} defaultValue={0.5} onChange={(chinProjection) => onPatch({ chinProjection })} />

    <GroupHeader title="Maçãs do Rosto & Órbitas" />
    <SliderField label="Maçãs do rosto" value={value.cheekbone} min={0} max={1} defaultValue={0.45} onChange={(cheekbone) => onPatch({ cheekbone })} />
    <SliderField label="Volume das bochechas" value={value.cheekFullness} min={0} max={1} defaultValue={0.45} onChange={(cheekFullness) => onPatch({ cheekFullness })} />
    <SliderField label="Relevo das sobrancelhas" value={value.browProminence} min={0} max={1} defaultValue={0.45} onChange={(browProminence) => onPatch({ browProminence })} />
    <SliderField label="Profundidade das órbitas" value={value.eyeSocketDepth} min={0} max={1} defaultValue={0.5} onChange={(eyeSocketDepth) => onPatch({ eyeSocketDepth })} />

    <GroupHeader title="Nariz" />
    <SliderField label="Tamanho do nariz" value={value.noseSize} min={0.6} max={1.4} defaultValue={1} onChange={(noseSize) => onPatch({ noseSize })} />
    <SliderField label="Largura do nariz" value={value.noseWidth} min={0.72} max={1.34} defaultValue={1} onChange={(noseWidth) => onPatch({ noseWidth })} />
    <SliderField label="Projeção do nariz" value={value.noseProjection} min={0.6} max={1.45} defaultValue={1} onChange={(noseProjection) => onPatch({ noseProjection })} />
    <SliderField label="Relevo da ponte nasal" value={value.noseBridge} min={0} max={1} defaultValue={0.5} onChange={(noseBridge) => onPatch({ noseBridge })} />

    <GroupHeader title="Orelhas" />
    <SliderField label="Tamanho das orelhas" value={value.earSize} min={0.6} max={1.4} defaultValue={1} onChange={(earSize) => onPatch({ earSize })} />
    <SliderField label="Inclinação das orelhas" value={value.earTilt} min={-15} max={15} step={1} unit="°" defaultValue={0} onChange={(earTilt) => onPatch({ earTilt })} />
    <SliderField label="Projeção das orelhas" value={value.earForward} min={-1} max={1} defaultValue={0} onChange={(earForward) => onPatch({ earForward })} />

    <GroupHeader title="Focinho, Chifres & Orelhas Bestiais" />
    <SliderField
      label="Focinho"
      value={creature.snoutLength}
      min={0}
      max={1}
      defaultValue={0}
      onChange={(snoutLength) => onPatchCreature({ snoutLength })}
    />
    <SliderField
      label="Largura do focinho"
      value={creature.snoutWidth}
      min={0.7}
      max={1.35}
      defaultValue={1}
      onChange={(snoutWidth) => onPatchCreature({ snoutWidth })}
    />
    <SliderField
      label="Presas"
      value={creature.fangSize}
      min={0}
      max={1}
      defaultValue={0}
      onChange={(fangSize) => onPatchCreature({ fangSize })}
    />
    <SelectField
      label="Chifres"
      value={creature.hornStyle}
      options={CREATURE_HORN_OPTIONS}
      onChange={(hornStyle) => onPatchCreature({ hornStyle })}
    />
    {creature.hornStyle !== 'none' && (
      <>
        <SliderField
          label="Tamanho dos chifres"
          value={creature.hornSize}
          min={0.5}
          max={1.6}
          defaultValue={1}
          onChange={(hornSize) => onPatchCreature({ hornSize })}
        />
        <ColorField
          label="Cor dos chifres"
          value={creature.hornColor}
          onChange={(hornColor) => onPatchCreature({ hornColor })}
        />
      </>
    )}
    <SelectField
      label="Orelhas bestiais"
      value={creature.beastEarStyle}
      options={CREATURE_EAR_OPTIONS}
      onChange={(beastEarStyle) => onPatchCreature({ beastEarStyle })}
    />

    <MhPackTargetGroup
      title="Morphs Faciais & Criatura (MakeHuman)"
      morphTargets={mhpacks.morphTargets}
      allowedSubdirs={['animal', 'ears', 'nose', 'cheek', 'faceunits', 'visemes']}
      defaultSubdir="animal"
      onPatchTarget={onPatchMhTarget}
      onResetAll={onResetMhTargets}
    />
  </>
);
