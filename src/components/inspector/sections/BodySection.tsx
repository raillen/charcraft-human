import React from 'react';
import { DEFAULT_CHARACTER_CONFIG, SKIN_TONES } from '../../../core/catalog';
import { BodyParams, GenderPresentation } from '../../../types/character';
import { ColorField, SegmentedField, SelectField, SliderField } from '../../InspectorControls';
import { LockProps, SliceSectionProps } from '../types';

interface BodySectionProps extends SliceSectionProps<BodyParams>, LockProps {
  onGenderChange: (gender: GenderPresentation) => void;
}

const GroupHeader: React.FC<{ title: string }> = ({ title }) => (
  <div className="pt-2.5 pb-1 mt-1 border-t border-[#E2E5EA] dark:border-[#262B35] text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
    {title}
  </div>
);

const D = DEFAULT_CHARACTER_CONFIG.body;

export const BodySection: React.FC<BodySectionProps> = ({
  value,
  onPatch,
  onGenderChange,
  locks,
  onToggleLock,
}) => (
  <>
    <SegmentedField
      label="Apresentação"
      value={value.gender}
      options={[
        { id: 'feminine', label: 'Feminina' },
        { id: 'neutral', label: 'Neutra' },
        { id: 'masculine', label: 'Masculina' },
      ]}
      onChange={onGenderChange}
    />
    <SegmentedField
      label="Faixa etária"
      value={value.age}
      options={[
        { id: 'child', label: 'Criança' },
        { id: 'teen', label: 'Jovem' },
        { id: 'adult', label: 'Adulto' },
        { id: 'elder', label: 'Idoso' },
      ]}
      onChange={(age) => onPatch({ age })}
    />
    <ColorField
      label="Tom de pele"
      value={value.skinColor}
      swatches={SKIN_TONES}
      locked={Boolean(locks['body.skinColor'])}
      onToggleLock={() => onToggleLock('body.skinColor')}
      onChange={(skinColor) => onPatch({ skinColor })}
    />
    <SelectField
      label="Biotipo do tronco"
      value={value.torsoShape}
      options={[
        { id: 'balanced', label: 'Equilibrado' },
        { id: 'athletic', label: 'Atlético (V)' },
        { id: 'broad', label: 'Robusto' },
        { id: 'pear', label: 'Pera' },
        { id: 'compact', label: 'Compacto' },
      ]}
      onChange={(torsoShape) => onPatch({ torsoShape })}
    />
    <SelectField
      label="Postura"
      value={value.posture}
      options={[
        { id: 'upright', label: 'Ereta' },
        { id: 'heroic', label: 'Heroica' },
        { id: 'relaxed', label: 'Relaxada' },
        { id: 'slouched', label: 'Curvada' },
      ]}
      onChange={(posture) => onPatch({ posture })}
    />

    <GroupHeader title="Composição & Proporções Gerais" />
    <SliderField label="Altura" value={value.height} min={0.72} max={1.25} defaultValue={D.height} onChange={(height) => onPatch({ height })} />
    <SliderField label="Peso corporal" value={value.weight} min={0.7} max={1.35} defaultValue={D.weight} onChange={(weight) => onPatch({ weight })} />
    <SliderField label="Estrutura óssea (porte)" value={value.build} min={0} max={1} defaultValue={D.build} onChange={(build) => onPatch({ build })} />
    <SliderField label="Gordura corporal" value={value.bodyFat} min={0} max={1} defaultValue={D.bodyFat} onChange={(bodyFat) => onPatch({ bodyFat })} />
    <SliderField label="Massa muscular" value={value.musculature} min={0} max={1} defaultValue={D.musculature} onChange={(musculature) => onPatch({ musculature })} />
    <SliderField label="Definição muscular" value={value.muscleDefinition} min={0} max={1} defaultValue={D.muscleDefinition} onChange={(muscleDefinition) => onPatch({ muscleDefinition })} />
    <SliderField label="Proporção da cabeça" value={value.headRatio} min={0.75} max={1.45} defaultValue={D.headRatio} onChange={(headRatio) => onPatch({ headRatio })} />

    <GroupHeader title="Tronco, Tórax & Abdômen" />
    <SliderField label="Largura dos ombros" value={value.shoulderWidth} min={0.75} max={1.35} defaultValue={D.shoulderWidth} onChange={(shoulderWidth) => onPatch({ shoulderWidth })} />
    <SliderField label="Inclinação dos ombros" value={value.shoulderSlope} min={0} max={1} defaultValue={D.shoulderSlope} onChange={(shoulderSlope) => onPatch({ shoulderSlope })} />
    <SliderField label="Comprimento do tronco" value={value.torsoLength} min={0.82} max={1.2} defaultValue={D.torsoLength} onChange={(torsoLength) => onPatch({ torsoLength })} />
    <SliderField label="Profundidade do tórax" value={value.chestDepth} min={0.75} max={1.35} defaultValue={D.chestDepth} onChange={(chestDepth) => onPatch({ chestDepth })} />
    <SliderField label="Volume peitoral / busto" value={value.bustVolume} min={0} max={1} defaultValue={D.bustVolume} onChange={(bustVolume) => onPatch({ bustVolume })} />
    <SliderField label="Largura da cintura" value={value.waistWidth} min={0.72} max={1.35} defaultValue={D.waistWidth} onChange={(waistWidth) => onPatch({ waistWidth })} />
    <SliderField label="Volume do abdômen" value={value.abdomenVolume} min={0} max={1} defaultValue={D.abdomenVolume} onChange={(abdomenVolume) => onPatch({ abdomenVolume })} />

    <GroupHeader title="Quadril & Membros Inferiores" />
    <SliderField label="Largura do quadril" value={value.hipWidth} min={0.75} max={1.35} defaultValue={D.hipWidth} onChange={(hipWidth) => onPatch({ hipWidth })} />
    <SliderField label="Volume dos glúteos" value={value.gluteVolume} min={0} max={1} defaultValue={D.gluteVolume} onChange={(gluteVolume) => onPatch({ gluteVolume })} />
    <SliderField label="Comprimento das pernas" value={value.legLength} min={0.8} max={1.25} defaultValue={D.legLength} onChange={(legLength) => onPatch({ legLength })} />
    <SliderField label="Espessura das coxas" value={value.thighThickness} min={0.75} max={1.35} defaultValue={D.thighThickness} onChange={(thighThickness) => onPatch({ thighThickness })} />
    <SliderField label="Espessura das panturrilhas" value={value.calfThickness} min={0.75} max={1.35} defaultValue={D.calfThickness} onChange={(calfThickness) => onPatch({ calfThickness })} />
    <SliderField label="Tamanho dos pés" value={value.footSize} min={0.8} max={1.3} defaultValue={D.footSize} onChange={(footSize) => onPatch({ footSize })} />

    <GroupHeader title="Braços, Mãos & Pescoço" />
    <SliderField label="Comprimento dos braços" value={value.armLength} min={0.8} max={1.2} defaultValue={D.armLength} onChange={(armLength) => onPatch({ armLength })} />
    <SliderField label="Espessura dos braços" value={value.armThickness} min={0.75} max={1.35} defaultValue={D.armThickness} onChange={(armThickness) => onPatch({ armThickness })} />
    <SliderField label="Tamanho das mãos" value={value.handSize} min={0.75} max={1.35} defaultValue={D.handSize} onChange={(handSize) => onPatch({ handSize })} />
    <SliderField label="Largura da palma" value={value.palmWidth} min={0.82} max={1.23} defaultValue={D.palmWidth} onChange={(palmWidth) => onPatch({ palmWidth })} />
    <SliderField label="Comprimento dos dedos" value={value.fingerLength} min={0.78} max={1.28} defaultValue={D.fingerLength} onChange={(fingerLength) => onPatch({ fingerLength })} />
    <SliderField label="Espessura dos dedos" value={value.fingerThickness} min={0.76} max={1.24} defaultValue={D.fingerThickness} onChange={(fingerThickness) => onPatch({ fingerThickness })} />
    <SliderField label="Comprimento do pescoço" value={value.neckLength} min={0.75} max={1.4} defaultValue={D.neckLength} onChange={(neckLength) => onPatch({ neckLength })} />
    <SliderField label="Largura do pescoço" value={value.neckWidth} min={0.75} max={1.3} defaultValue={D.neckWidth} onChange={(neckWidth) => onPatch({ neckWidth })} />
    <SliderField label="Definição do pescoço" value={value.neckDefinition} min={0} max={1} defaultValue={D.neckDefinition} onChange={(neckDefinition) => onPatch({ neckDefinition })} />
  </>
);
