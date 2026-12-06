import React from 'react';
import { SegmentedField, SliderField, SwitchField } from '../../InspectorControls';
import { MaterialsSectionProps } from '../types';

/**
 * Texture resolution is a numeric enum in the domain. The segmented control
 * works with strings, so the conversion is explicit and validated here instead
 * of round-tripping through unchecked casts at the call site.
 */
const TEXTURE_RESOLUTIONS = ['64', '128', '256', '512'] as const;
type TextureResolutionValue = (typeof TEXTURE_RESOLUTIONS)[number];

function fromResolution(value: 64 | 128 | 256 | 512): TextureResolutionValue {
  switch (value) {
    case 64:
      return '64';
    case 128:
      return '128';
    case 256:
      return '256';
    case 512:
      return '512';
  }
}

function toResolution(value: TextureResolutionValue): 64 | 128 | 256 | 512 {
  switch (value) {
    case '64':
      return 64;
    case '128':
      return 128;
    case '256':
      return 256;
    case '512':
      return 512;
  }
}

export const MaterialsSection: React.FC<MaterialsSectionProps> = ({
  value,
  onPatch,
  viewport,
  onUpdateViewport,
}) => (
  <>
    <SliderField label="Densidade poligonal" value={value.polyDensity} min={0.5} max={1.5} defaultValue={1} onChange={(polyDensity) => onPatch({ polyDensity })} />
    <SegmentedField
      label="Resolução de textura"
      value={fromResolution(value.textureResolution)}
      options={[
        { id: '64', label: '64px' },
        { id: '128', label: '128px' },
        { id: '256', label: '256px' },
        { id: '512', label: '512px' },
      ]}
      onChange={(resolution) => onPatch({ textureResolution: toResolution(resolution) })}
    />
    <SegmentedField
      label="Filtragem de textura"
      value={value.textureFilter}
      options={[
        { id: 'linear', label: 'Suave (Linear)' },
        { id: 'nearest', label: 'Pixel (Nearest)' },
      ]}
      onChange={(textureFilter) => onPatch({ textureFilter })}
    />
    <SliderField label="Rugosidade da pele" value={value.skinRoughness} min={0.2} max={1} defaultValue={0.68} onChange={(skinRoughness) => onPatch({ skinRoughness })} />
    <SliderField label="Relevo de tecido" value={value.clothDetailStrength} min={0} max={1} defaultValue={0.55} onChange={(clothDetailStrength) => onPatch({ clothDetailStrength })} />
    <SliderField label="Sombreamento pintado" value={value.handPaintedShading} min={0} max={1} defaultValue={0.4} onChange={(handPaintedShading) => onPatch({ handPaintedShading })} />
    <SwitchField label="Costuras e bordas" checked={value.seamDetail} onChange={(seamDetail) => onPatch({ seamDetail })} />

    <div className="pt-2 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2.5">
      <span className="block text-[11px] font-semibold text-[#64748B]">Iluminação da cena</span>
      <SliderField label="Luz principal" value={viewport.keyLightIntensity} min={0.2} max={3.0} defaultValue={1.55} onChange={(keyLightIntensity) => onUpdateViewport({ keyLightIntensity })} />
      <SliderField label="Luz ambiente" value={viewport.ambientIntensity} min={0.1} max={1.8} defaultValue={0.72} onChange={(ambientIntensity) => onUpdateViewport({ ambientIntensity })} />
      <SliderField label="Reflexo HDRI" value={viewport.environmentIntensity} min={0} max={1.8} defaultValue={0.65} onChange={(environmentIntensity) => onUpdateViewport({ environmentIntensity })} />
      <SwitchField label="Sombras suaves" checked={viewport.shadowsEnabled} onChange={(shadowsEnabled) => onUpdateViewport({ shadowsEnabled })} />
    </div>
  </>
);
