import React from 'react';
import { BOTTOM_OPTIONS, PATTERN_OPTIONS } from '../../../core/catalog';
import { BottomClothingParams } from '../../../types/character';
import { ColorField, SliderField, SwitchField, ThumbnailGridField } from '../../InspectorControls';
import { SliceSectionProps } from '../types';

export const BottomSection: React.FC<SliceSectionProps<BottomClothingParams>> = ({ value, onPatch }) => (
  <>
    <ThumbnailGridField
      label="Peça inferior"
      kind="bottom"
      columns={3}
      accent={value.primaryColor}
      value={value.style}
      options={BOTTOM_OPTIONS}
      onChange={(style) => onPatch({ style })}
    />
    <ThumbnailGridField
      label="Padrão do tecido"
      kind="pattern"
      columns={4}
      accent={value.primaryColor}
      value={value.pattern}
      options={PATTERN_OPTIONS}
      onChange={(pattern) => onPatch({ pattern })}
    />
    <ColorField label="Cor principal" value={value.primaryColor} onChange={(primaryColor) => onPatch({ primaryColor })} />
    <ColorField label="Cor de barra / bolso" value={value.secondaryColor} onChange={(secondaryColor) => onPatch({ secondaryColor })} />
    <SliderField label="Comprimento" value={value.length} min={0.3} max={1} defaultValue={0.96} onChange={(length) => onPatch({ length })} />
    <SliderField label="Volume" value={value.volume} min={0.8} max={1.35} defaultValue={1} onChange={(volume) => onPatch({ volume })} />
    <SwitchField label="Detalhe de barra / punho" checked={value.cuffDetail} onChange={(cuffDetail) => onPatch({ cuffDetail })} />
  </>
);
