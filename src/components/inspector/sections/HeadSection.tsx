import React from 'react';
import { HEAD_SHAPES } from '../../../core/headProfiles';
import { HeadParams } from '../../../types/character';
import { SelectField, SliderField } from '../../InspectorControls';
import { SliceSectionProps } from '../types';

export const HeadSection: React.FC<SliceSectionProps<HeadParams>> = ({ value, onPatch }) => (
  <>
    <SelectField
      label="Formato da cabeça"
      value={value.headShape}
      options={HEAD_SHAPES}
      onChange={(headShape) => onPatch({ headShape })}
    />
    <SliderField label="Altura da cabeça" value={value.faceHeight} min={0.86} max={1.16} defaultValue={1} onChange={(faceHeight) => onPatch({ faceHeight })} />
    <SliderField label="Largura da testa" value={value.foreheadWidth} min={0.82} max={1.2} defaultValue={1} onChange={(foreheadWidth) => onPatch({ foreheadWidth })} />
    <SliderField label="Largura do rosto" value={value.faceWidth} min={0.8} max={1.2} defaultValue={1} onChange={(faceWidth) => onPatch({ faceWidth })} />
    <SliderField label="Largura da mandíbula" value={value.jawWidth} min={0.7} max={1.25} defaultValue={0.92} onChange={(jawWidth) => onPatch({ jawWidth })} />
    <SliderField label="Definição da mandíbula" value={value.jawAngle} min={0} max={1} defaultValue={0.5} onChange={(jawAngle) => onPatch({ jawAngle })} />
    <SliderField label="Largura do queixo" value={value.chinWidth} min={0.72} max={1.26} defaultValue={1} onChange={(chinWidth) => onPatch({ chinWidth })} />
    <SliderField label="Projeção do queixo" value={value.chinProjection} min={0} max={1} defaultValue={0.5} onChange={(chinProjection) => onPatch({ chinProjection })} />
    <SliderField label="Comprimento do queixo" value={value.chinLength} min={0.75} max={1.25} defaultValue={0.98} onChange={(chinLength) => onPatch({ chinLength })} />
    <SliderField label="Bochechas" value={value.cheekFullness} min={0} max={1} defaultValue={0.45} onChange={(cheekFullness) => onPatch({ cheekFullness })} />
    <SliderField label="Maçãs do rosto" value={value.cheekbone} min={0} max={1} defaultValue={0.45} onChange={(cheekbone) => onPatch({ cheekbone })} />
    <SliderField label="Profundidade facial" value={value.faceDepth} min={0.85} max={1.15} defaultValue={1} onChange={(faceDepth) => onPatch({ faceDepth })} />
    <SliderField label="Relevo das sobrancelhas" value={value.browProminence} min={0} max={1} defaultValue={0.45} onChange={(browProminence) => onPatch({ browProminence })} />
    <SliderField label="Profundidade das órbitas" value={value.eyeSocketDepth} min={0} max={1} defaultValue={0.5} onChange={(eyeSocketDepth) => onPatch({ eyeSocketDepth })} />
    <SliderField label="Filtro labial" value={value.philtrum} min={0} max={1} defaultValue={0.45} onChange={(philtrum) => onPatch({ philtrum })} />
    <SelectField
      label="Estilo do nariz"
      value={value.noseStyle}
      options={[
        { id: 'button', label: 'Botão' },
        { id: 'straight', label: 'Reto' },
        { id: 'pointed', label: 'Pontiagudo' },
        { id: 'wide', label: 'Largo' },
        { id: 'flat', label: 'Plano / Bloco' },
        { id: 'none', label: 'Sem nariz 3D' },
      ]}
      onChange={(noseStyle) => onPatch({ noseStyle })}
    />
    <SliderField label="Relevo da ponte nasal" value={value.noseBridge} min={0} max={1} defaultValue={0.5} onChange={(noseBridge) => onPatch({ noseBridge })} />
    <SliderField label="Largura do nariz" value={value.noseWidth} min={0.72} max={1.34} defaultValue={1} onChange={(noseWidth) => onPatch({ noseWidth })} />
    <SliderField label="Projeção do nariz" value={value.noseProjection} min={0.6} max={1.45} defaultValue={1} onChange={(noseProjection) => onPatch({ noseProjection })} />
    <SliderField label="Tamanho do nariz" value={value.noseSize} min={0.6} max={1.4} defaultValue={1} onChange={(noseSize) => onPatch({ noseSize })} />
    <SelectField
      label="Orelhas"
      value={value.earStyle}
      options={[
        { id: 'normal', label: 'Clássica' },
        { id: 'round', label: 'Arredondada' },
        { id: 'pointed', label: 'Pontiaguda (Elfo)' },
        { id: 'large', label: 'Grande Cartoon' },
        { id: 'minimal', label: 'Discreta' },
      ]}
      onChange={(earStyle) => onPatch({ earStyle })}
    />
    <SliderField label="Tamanho das orelhas" value={value.earSize} min={0.6} max={1.4} defaultValue={1} onChange={(earSize) => onPatch({ earSize })} />
    <SliderField label="Inclinação das orelhas" value={value.earTilt} min={-15} max={15} step={1} unit="°" defaultValue={0} onChange={(earTilt) => onPatch({ earTilt })} />
    <SliderField label="Projeção das orelhas" value={value.earForward} min={-1} max={1} defaultValue={0} onChange={(earForward) => onPatch({ earForward })} />
  </>
);
