import React from 'react';
import { HAIR_OPTIONS, HAIR_STYLE_TEXTURE_PRESETS, HAIR_TEXTURE_CONTROLS } from '../../../core/catalog';
import { HairParams, HairTextureType } from '../../../types/character';
import { ColorField, SegmentedField, SelectField, SliderField, ThumbnailGridField } from '../../InspectorControls';
import { SliceSectionProps } from '../types';

export const HairSection: React.FC<SliceSectionProps<HairParams>> = ({ value, onPatch }) => (
  <>
    <ThumbnailGridField
      label="Penteado 3D"
      kind="hair"
      columns={3}
      value={value.style}
      options={HAIR_OPTIONS}
      onChange={(style) => onPatch({ style, ...HAIR_STYLE_TEXTURE_PRESETS[style] })}
    />
    <SegmentedField
      label="Textura base"
      value={value.texture}
      options={[
        { id: 'straight', label: 'Liso' },
        { id: 'wavy', label: 'Ondulado' },
        { id: 'curly', label: 'Cacheado' },
        { id: 'coily', label: 'Crespo' },
      ]}
      onChange={(texture) => onPatch({ texture, ...HAIR_TEXTURE_CONTROLS[texture as HairTextureType] })}
    />
    <SelectField
      label="Franja"
      value={value.bangs}
      options={[
        { id: 'none', label: 'Sem franja' },
        { id: 'straight', label: 'Reta' },
        { id: 'side_swept', label: 'Lateral' },
        { id: 'curtain', label: 'Cortina' },
        { id: 'spiky', label: 'Repicada' },
        { id: 'blunt', label: 'Reta Reta' },
        { id: 'micro', label: 'Microfranja' },
        { id: 'parted', label: 'Dividida' },
        { id: 'wispy', label: 'Leve / Wispy' },
      ]}
      onChange={(bangs) => onPatch({ bangs })}
    />

    <div className="pt-1 space-y-2">
      <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">Estrutura das fibras</span>
      <SliderField label="Ondulação" value={value.waveAmount} min={0} max={1} defaultValue={0.62} onChange={(waveAmount) => onPatch({ waveAmount })} />
      <SliderField label="Encaracolamento" value={value.curlAmount} min={0} max={1} defaultValue={0.04} onChange={(curlAmount) => onPatch({ curlAmount })} />
      <SliderField label="Espessura dos fios" value={value.strandThickness} min={0.6} max={1.5} defaultValue={1} onChange={(strandThickness) => onPatch({ strandThickness })} />
      <SliderField label="Densidade de mechas" value={value.strandDensity} min={0.6} max={1.5} defaultValue={1} onChange={(strandDensity) => onPatch({ strandDensity })} />
    </div>

    <div className="pt-1 space-y-2">
      <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">Franja e acabamento</span>
      <SliderField label="Comprimento da franja" value={value.bangsLength} min={0} max={1} defaultValue={0.62} onChange={(bangsLength) => onPatch({ bangsLength })} />
      <SliderField label="Direção da franja" value={value.bangsSweep} min={-1} max={1} defaultValue={0.35} onChange={(bangsSweep) => onPatch({ bangsSweep })} />
      <SliderField label="Fios soltos" value={value.flyaways} min={0} max={1} defaultValue={0.25} onChange={(flyaways) => onPatch({ flyaways })} />
    </div>

    <SliderField label="Comprimento" value={value.length} min={0.6} max={1.4} defaultValue={1} onChange={(length) => onPatch({ length })} />
    <SliderField label="Volume" value={value.volume} min={0.7} max={1.4} defaultValue={1.05} onChange={(volume) => onPatch({ volume })} />
    <SliderField label="Divisão lateral" value={value.sidePart} min={-1} max={1} defaultValue={0.35} onChange={(sidePart) => onPatch({ sidePart })} />
    <ColorField label="Cor primária" value={value.primaryColor} onChange={(primaryColor) => onPatch({ primaryColor })} />
    <ColorField label="Cor das mechas" value={value.secondaryColor} onChange={(secondaryColor) => onPatch({ secondaryColor })} />
    <SliderField label="Intensidade das mechas" value={value.highlights} min={0} max={1} defaultValue={0.35} onChange={(highlights) => onPatch({ highlights })} />
    <SliderField label="Degradê raiz→ponta" value={value.gradient} min={0} max={1} defaultValue={0.35} onChange={(gradient) => onPatch({ gradient })} />
    <ColorField label="Cor do reflexo (mechas)" value={value.streakColor} onChange={(streakColor) => onPatch({ streakColor })} />
    <SliderField label="Quantidade de reflexo" value={value.streakAmount} min={0} max={1} defaultValue={0} onChange={(streakAmount) => onPatch({ streakAmount })} />
  </>
);
