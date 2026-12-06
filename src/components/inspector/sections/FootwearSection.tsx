import React from 'react';
import { SHOE_OPTIONS } from '../../../core/catalog';
import { FootwearParams } from '../../../types/character';
import { ColorField, SliderField, SwitchField, ThumbnailGridField } from '../../InspectorControls';
import { SliceSectionProps } from '../types';

export const FootwearSection: React.FC<SliceSectionProps<FootwearParams>> = ({ value, onPatch }) => (
  <>
    <ThumbnailGridField
      label="Modelo de calçado"
      kind="shoe"
      columns={3}
      accent={value.primaryColor}
      value={value.style}
      options={SHOE_OPTIONS}
      onChange={(style) => onPatch({ style })}
    />
    <ColorField label="Cor principal" value={value.primaryColor} onChange={(primaryColor) => onPatch({ primaryColor })} />
    <ColorField label="Cor de detalhe" value={value.secondaryColor} onChange={(secondaryColor) => onPatch({ secondaryColor })} />
    <ColorField label="Cor do solado" value={value.soleColor} onChange={(soleColor) => onPatch({ soleColor })} />
    <SliderField label="Altura do solado" value={value.soleHeight} min={0.7} max={1.4} defaultValue={1.05} onChange={(soleHeight) => onPatch({ soleHeight })} />
    <SwitchField label="Cadarços" checked={value.laces} onChange={(laces) => onPatch({ laces })} />
  </>
);
