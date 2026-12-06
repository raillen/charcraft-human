import React from 'react';
import { PATTERN_OPTIONS, TOP_OPTIONS } from '../../../core/catalog';
import { TopClothingParams } from '../../../types/character';
import { ColorField, SliderField, SwitchField, ThumbnailGridField } from '../../InspectorControls';
import { LockProps, SliceSectionProps } from '../types';

interface TopSectionProps extends SliceSectionProps<TopClothingParams>, LockProps {}

export const TopSection: React.FC<TopSectionProps> = ({ value, onPatch, locks, onToggleLock }) => (
  <>
    <ThumbnailGridField
      label="Peça superior"
      kind="top"
      columns={3}
      accent={value.primaryColor}
      value={value.style}
      options={TOP_OPTIONS}
      onChange={(style) => onPatch({ style })}
    />
    <ThumbnailGridField
      label="Tecido / Estampa"
      kind="pattern"
      columns={4}
      accent={value.primaryColor}
      value={value.pattern}
      options={PATTERN_OPTIONS}
      onChange={(pattern) => onPatch({ pattern })}
    />
    <ColorField
      label="Cor principal"
      value={value.primaryColor}
      locked={Boolean(locks['top.primaryColor'])}
      onToggleLock={() => onToggleLock('top.primaryColor')}
      onChange={(primaryColor) => onPatch({ primaryColor })}
    />
    <ColorField label="Cor secundária" value={value.secondaryColor} onChange={(secondaryColor) => onPatch({ secondaryColor })} />
    <ColorField label="Cor de detalhe" value={value.accentColor} onChange={(accentColor) => onPatch({ accentColor })} />
    <SliderField label="Comprimento manga" value={value.sleeveLength} min={0} max={1} defaultValue={0.92} onChange={(sleeveLength) => onPatch({ sleeveLength })} />
    <SliderField label="Caimento / Volume" value={value.fit} min={0} max={1} defaultValue={0.45} onChange={(fit) => onPatch({ fit })} />
    <SliderField label="Rugosidade tecido" value={value.materialRoughness} min={0.1} max={1} defaultValue={0.72} onChange={(materialRoughness) => onPatch({ materialRoughness })} />
    <SliderField label="Metálico" value={value.materialMetalness} min={0} max={1} defaultValue={0.05} onChange={(materialMetalness) => onPatch({ materialMetalness })} />
    <SwitchField label="Detalhe de gola" checked={value.collarDetail} onChange={(collarDetail) => onPatch({ collarDetail })} />
    <SwitchField label="Bolso frontal" checked={value.pocketDetail} onChange={(pocketDetail) => onPatch({ pocketDetail })} />
  </>
);
