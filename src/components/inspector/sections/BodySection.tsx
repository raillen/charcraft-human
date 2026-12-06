import React from 'react';
import { DEFAULT_CHARACTER_CONFIG, SKIN_TONES } from '../../../core/catalog';
import { BodyParams, GenderPresentation } from '../../../types/character';
import { ColorField, SegmentedField, SelectField, SliderField } from '../../InspectorControls';
import { LockProps, SliceSectionProps } from '../types';

interface BodySectionProps extends SliceSectionProps<BodyParams>, LockProps {
  onGenderChange: (gender: GenderPresentation) => void;
}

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
      label="Faixa etária estilizada"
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
      label="Formato do tronco"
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
    <SliderField label="Altura" value={value.height} min={0.72} max={1.25} defaultValue={DEFAULT_CHARACTER_CONFIG.body.height} onChange={(height) => onPatch({ height })} />
    <SliderField label="Peso" value={value.weight} min={0.7} max={1.35} defaultValue={DEFAULT_CHARACTER_CONFIG.body.weight} onChange={(weight) => onPatch({ weight })} />
    <SliderField label="Musculatura" value={value.musculature} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.body.musculature} onChange={(musculature) => onPatch({ musculature })} />
    <SliderField label="Comprimento do pescoço" value={value.neckLength} min={0.75} max={1.4} defaultValue={1} onChange={(neckLength) => onPatch({ neckLength })} />
    <SliderField label="Largura do pescoço" value={value.neckWidth} min={0.75} max={1.3} defaultValue={1} onChange={(neckWidth) => onPatch({ neckWidth })} />
    <SliderField label="Definição do pescoço" value={value.neckDefinition} min={0} max={1} defaultValue={0.5} onChange={(neckDefinition) => onPatch({ neckDefinition })} />
    <SliderField label="Comprimento dos dedos" value={value.fingerLength} min={0.78} max={1.28} defaultValue={1} onChange={(fingerLength) => onPatch({ fingerLength })} />
    <SliderField label="Gordura corporal" value={value.bodyFat} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.body.bodyFat} onChange={(bodyFat) => onPatch({ bodyFat })} />
    <SliderField label="Porte físico" value={value.build} min={0} max={1} defaultValue={DEFAULT_CHARACTER_CONFIG.body.build} onChange={(build) => onPatch({ build })} />
    <SliderField label="Proporção da cabeça" value={value.headRatio} min={0.75} max={1.45} defaultValue={DEFAULT_CHARACTER_CONFIG.body.headRatio} onChange={(headRatio) => onPatch({ headRatio })} />
    <SliderField label="Largura dos ombros" value={value.shoulderWidth} min={0.75} max={1.35} defaultValue={DEFAULT_CHARACTER_CONFIG.body.shoulderWidth} onChange={(shoulderWidth) => onPatch({ shoulderWidth })} />
    <SliderField label="Largura do quadril" value={value.hipWidth} min={0.75} max={1.35} defaultValue={DEFAULT_CHARACTER_CONFIG.body.hipWidth} onChange={(hipWidth) => onPatch({ hipWidth })} />
    <SliderField label="Comprimento dos braços" value={value.armLength} min={0.8} max={1.2} defaultValue={DEFAULT_CHARACTER_CONFIG.body.armLength} onChange={(armLength) => onPatch({ armLength })} />
    <SliderField label="Comprimento das pernas" value={value.legLength} min={0.8} max={1.25} defaultValue={DEFAULT_CHARACTER_CONFIG.body.legLength} onChange={(legLength) => onPatch({ legLength })} />
    <SliderField label="Largura da palma" value={value.palmWidth} min={0.82} max={1.23} defaultValue={1} onChange={(palmWidth) => onPatch({ palmWidth })} />
    <SliderField label="Espessura dos dedos" value={value.fingerThickness} min={0.76} max={1.24} defaultValue={1} onChange={(fingerThickness) => onPatch({ fingerThickness })} />
    <SliderField label="Tamanho das mãos" value={value.handSize} min={0.75} max={1.35} defaultValue={DEFAULT_CHARACTER_CONFIG.body.handSize} onChange={(handSize) => onPatch({ handSize })} />
    <SliderField label="Tamanho dos pés" value={value.footSize} min={0.8} max={1.3} defaultValue={DEFAULT_CHARACTER_CONFIG.body.footSize} onChange={(footSize) => onPatch({ footSize })} />
  </>
);
