import React from 'react';
import { SHADER_CATALOG } from '../../../core/catalog';
import { ColorField, SelectField, SliderField, SwitchField } from '../../InspectorControls';
import { ShaderSectionProps } from '../types';

export const ShaderSection: React.FC<ShaderSectionProps> = ({ value, onPatch, onChangeShader }) => {
  const activeShaderMeta = SHADER_CATALOG.find((shader) => shader.id === value.activeShader);

  return (
    <>
      <SelectField
        label="Shader ativo"
        value={value.activeShader}
        options={SHADER_CATALOG.map((shader) => ({ id: shader.id, label: shader.label }))}
        onChange={onChangeShader}
      />
      {activeShaderMeta && (
        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] leading-snug">
          {activeShaderMeta.description}
        </p>
      )}
      <SliderField label="Intensidade de luz" value={value.lightIntensity} min={0.3} max={2.2} defaultValue={1.15} onChange={(lightIntensity) => onPatch({ lightIntensity })} />
      <SliderField label="Níveis de sombra" value={value.shadowSteps} min={2} max={6} step={1} defaultValue={3} onChange={(shadowSteps) => onPatch({ shadowSteps })} />
      <SwitchField label="Contorno (Outline)" checked={value.outlineEnabled} onChange={(outlineEnabled) => onPatch({ outlineEnabled })} />
      {value.outlineEnabled && (
        <>
          <SliderField label="Espessura contorno" value={value.outlineThickness} min={0.005} max={0.04} step={0.001} defaultValue={0.014} onChange={(outlineThickness) => onPatch({ outlineThickness })} />
          <ColorField label="Cor do contorno" value={value.outlineColor} onChange={(outlineColor) => onPatch({ outlineColor })} />
        </>
      )}
      <SliderField label="Saturação" value={value.saturation} min={0} max={2} defaultValue={1.08} onChange={(saturation) => onPatch({ saturation })} />
      <SliderField label="Contraste" value={value.contrast} min={0.5} max={1.8} defaultValue={1.04} onChange={(contrast) => onPatch({ contrast })} />
      <SliderField label="Dithering" value={value.dithering} min={0} max={1} defaultValue={0} onChange={(dithering) => onPatch({ dithering })} />
      <SliderField label="Granulação" value={value.grain} min={0} max={1} defaultValue={0.06} onChange={(grain) => onPatch({ grain })} />
      <SliderField label="Posterização" value={value.posterize} min={0} max={16} step={1} defaultValue={0} onChange={(posterize) => onPatch({ posterize })} />
      <SliderField label="Reflexo especular" value={value.specularStrength} min={0} max={1} defaultValue={0.25} onChange={(specularStrength) => onPatch({ specularStrength })} />
      <SliderField label="Ambient Occlusion" value={value.aoStrength} min={0} max={1} defaultValue={0.35} onChange={(aoStrength) => onPatch({ aoStrength })} />
      {value.activeShader === 'pixelart' && (
        <SliderField label="Resolução virtual" value={value.virtualResolution} min={48} max={320} step={8} defaultValue={256} onChange={(virtualResolution) => onPatch({ virtualResolution })} />
      )}
      {value.activeShader === 'retro_ps1' && (
        <div className="pt-2 border-t border-[#ECEEF2] dark:border-[#222730] space-y-2.5">
          <span className="block text-[11px] font-semibold text-[#64748B]">Simulação PS1 / N64</span>
          <SliderField label="Vertex Snapping" value={value.ps1VertexSnap} min={0} max={1} defaultValue={0.5} onChange={(ps1VertexSnap) => onPatch({ ps1VertexSnap })} />
          <SliderField label="Affine UV Mapping" value={value.ps1AffineWarp} min={0} max={1} defaultValue={0.35} onChange={(ps1AffineWarp) => onPatch({ ps1AffineWarp })} />
          <SliderField label="Instabilidade geométrica" value={value.ps1Jitter} min={0} max={1} defaultValue={0} onChange={(ps1Jitter) => onPatch({ ps1Jitter })} />
        </div>
      )}
    </>
  );
};
