import React from 'react';
import { SegmentedField, SliderField, SwitchField } from '../../InspectorControls';
import { MaterialsSectionProps } from '../types';

/**
 * Texture resolution is a numeric enum in the domain. The segmented control
 * works with strings, so the conversion is explicit and validated here instead
 * of round-tripping through unchecked casts at the call site.
 */
type TextureResolutionValue = '64' | '128' | '256' | '512' | '1024' | '2048';

function fromResolution(value: 64 | 128 | 256 | 512 | 1024 | 2048): TextureResolutionValue {
  switch (value) {
    case 64:
      return '64';
    case 128:
      return '128';
    case 256:
      return '256';
    case 512:
      return '512';
    case 1024:
      return '1024';
    case 2048:
      return '2048';
  }
}

function toResolution(value: TextureResolutionValue): 64 | 128 | 256 | 512 | 1024 | 2048 {
  switch (value) {
    case '64':
      return 64;
    case '128':
      return 128;
    case '256':
      return 256;
    case '512':
      return 512;
    case '1024':
      return 1024;
    case '2048':
      return 2048;
  }
}

export const MaterialsSection: React.FC<MaterialsSectionProps> = ({
  artStyle,
  value,
  mpfb2,
  onPatch,
  onPatchMpfb2,
  viewport,
  onUpdateViewport,
}) => {
  const isMpfb2 = artStyle === 'mpfb2';
  const resolutionOptions: Array<{ id: TextureResolutionValue; label: string }> = isMpfb2
    ? [
        { id: '256', label: '256px' },
        { id: '512', label: '512px' },
        { id: '1024', label: '1024px' },
        { id: '2048', label: '2048px' },
      ]
    : [
        { id: '64', label: '64px' },
        { id: '128', label: '128px' },
        { id: '256', label: '256px' },
        { id: '512', label: '512px' },
      ];

  return (
  <>
    {isMpfb2 && (
      <SwitchField
        label="Subdivisão Catmull-Clark (53k vértices)"
        checked={mpfb2.subdivisionLevel === 1}
        onChange={(checked) => onPatchMpfb2({ subdivisionLevel: checked ? 1 : 0 })}
      />
    )}
    <SliderField label="Densidade poligonal" value={value.polyDensity} min={0.5} max={1.5} defaultValue={1} onChange={(polyDensity) => onPatch({ polyDensity })} />
    <SegmentedField
      label="Resolução de textura"
      value={fromResolution(value.textureResolution)}
      options={resolutionOptions}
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
};
