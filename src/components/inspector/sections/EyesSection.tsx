import React from 'react';
import { EYEBROW_OPTIONS, EYE_OPTIONS, MOUTH_OPTIONS } from '../../../core/catalog';
import { EyesAndExpressionParams, FaceExpression } from '../../../types/character';
import { ColorField, SelectField, SliderField, ThumbnailGridField } from '../../InspectorControls';
import { SliceSectionProps } from '../types';

export interface EyesSectionProps extends SliceSectionProps<EyesAndExpressionParams> {
  onExpressionChange: (expression: FaceExpression) => void;
}

export const EyesSection: React.FC<EyesSectionProps> = ({
  value,
  onPatch,
  onExpressionChange,
}) => (
  <>
    <SelectField
      label="Expressão facial"
      value={value.expression}
      options={[
        { id: 'happy', label: 'Feliz' },
        { id: 'neutral', label: 'Neutra' },
        { id: 'confident', label: 'Confiante' },
        { id: 'playful', label: 'Divertida' },
        { id: 'surprised', label: 'Surpresa' },
        { id: 'angry', label: 'Irritada' },
        { id: 'sad', label: 'Triste' },
      ]}
      onChange={onExpressionChange}
    />
    <ThumbnailGridField
      label="Estilo dos olhos"
      kind="eye"
      columns={4}
      accent={value.eyeColor}
      value={value.eyeStyle}
      options={EYE_OPTIONS}
      onChange={(eyeStyle) => onPatch({ eyeStyle })}
    />
    <ColorField label="Cor da íris" value={value.eyeColor} onChange={(eyeColor) => onPatch({ eyeColor })} />
    <SliderField label="Escala dos olhos" value={value.eyeScale} min={0.65} max={1.4} defaultValue={1.05} onChange={(eyeScale) => onPatch({ eyeScale })} />
    <SliderField label="Espaçamento" value={value.eyeSpacing} min={0.75} max={1.3} defaultValue={1} onChange={(eyeSpacing) => onPatch({ eyeSpacing })} />
    <SliderField label="Altura dos olhos" value={value.eyeHeight} min={-0.15} max={0.15} defaultValue={0} onChange={(eyeHeight) => onPatch({ eyeHeight })} />
    <SliderField label="Rotação dos olhos" value={value.eyeRotation} min={-20} max={20} step={1} unit="°" defaultValue={0} onChange={(eyeRotation) => onPatch({ eyeRotation })} />
    <SliderField label="Tamanho da íris" value={value.irisSize} min={0.6} max={1.4} defaultValue={1} onChange={(irisSize) => onPatch({ irisSize })} />
    <SliderField label="Tamanho da pupila" value={value.pupilSize} min={0.6} max={1.3} defaultValue={1} onChange={(pupilSize) => onPatch({ pupilSize })} />
    <SliderField label="Arredondamento dos olhos" value={value.eyeRoundness} min={0.7} max={1.3} defaultValue={1} onChange={(eyeRoundness) => onPatch({ eyeRoundness })} />
    <SliderField label="Cílios" value={value.lashLength} min={0} max={1} defaultValue={0.45} onChange={(lashLength) => onPatch({ lashLength })} />
    <SliderField label="Velocidade do piscar" value={value.blinkSpeed} min={0.5} max={2} defaultValue={1} onChange={(blinkSpeed) => onPatch({ blinkSpeed })} />
    <SliderField label="Intensidade do piscar" value={value.blinkAmount} min={0} max={1} defaultValue={0.9} onChange={(blinkAmount) => onPatch({ blinkAmount })} />

    <ThumbnailGridField
      label="Sobrancelhas"
      kind="eyebrow"
      columns={4}
      value={value.eyebrowStyle}
      options={EYEBROW_OPTIONS}
      onChange={(eyebrowStyle) => onPatch({ eyebrowStyle })}
    />
    <ColorField label="Cor das sobrancelhas" value={value.eyebrowColor} onChange={(eyebrowColor) => onPatch({ eyebrowColor })} />
    <SliderField label="Espessura sobrancelha" value={value.eyebrowThickness} min={0.6} max={1.5} defaultValue={1} onChange={(eyebrowThickness) => onPatch({ eyebrowThickness })} />
    <SliderField label="Arco da sobrancelha" value={value.eyebrowArch} min={0} max={1} defaultValue={0.45} onChange={(eyebrowArch) => onPatch({ eyebrowArch })} />
    <SliderField label="Comprimento da sobrancelha" value={value.eyebrowLength} min={0.8} max={1.2} defaultValue={1} onChange={(eyebrowLength) => onPatch({ eyebrowLength })} />

    <ThumbnailGridField
      label="Boca"
      kind="mouth"
      columns={3}
      accent={value.lipColor}
      value={value.mouthStyle}
      options={MOUTH_OPTIONS}
      onChange={(mouthStyle) => onPatch({ mouthStyle })}
    />
    <SliderField label="Escala da boca" value={value.mouthScale} min={0.65} max={1.4} defaultValue={1} onChange={(mouthScale) => onPatch({ mouthScale })} />
    <SliderField label="Largura da boca" value={value.mouthWidth} min={0.8} max={1.2} defaultValue={1} onChange={(mouthWidth) => onPatch({ mouthWidth })} />
    <SliderField label="Altura da boca" value={value.mouthHeight} min={-0.15} max={0.15} defaultValue={0} onChange={(mouthHeight) => onPatch({ mouthHeight })} />
    <SliderField label="Volume dos lábios" value={value.lipFullness} min={0} max={1} defaultValue={0.45} onChange={(lipFullness) => onPatch({ lipFullness })} />
    <ColorField label="Cor dos lábios" value={value.lipColor} onChange={(lipColor) => onPatch({ lipColor })} />
  </>
);
