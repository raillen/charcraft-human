import React, { useMemo } from 'react';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { FaceDetailsParams, MhPacksParams } from '../../../types/character';
import { ColorField, SegmentedField, SelectField, SliderField } from '../../InspectorControls';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { SliceSectionProps } from '../types';

interface FaceSectionProps extends SliceSectionProps<FaceDetailsParams> {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
}

export const FaceSection: React.FC<FaceSectionProps> = ({
  value,
  mhpacks,
  onPatch,
  onPatchMhPacks,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const facialHairItems = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === 'facialhair') : []),
    [catalog]
  );

  return (
  <>
    <SegmentedField
      label="Técnica facial"
      value={value.technique}
      options={[
        { id: 'auto', label: 'Auto' },
        { id: 'texture', label: 'Textura' },
        { id: 'hybrid', label: 'Híbrida' },
        { id: 'geometry', label: '3D' },
      ]}
      onChange={(technique) => onPatch({ technique })}
    />
    <SliderField label="Sardas" value={value.freckles} min={0} max={1} defaultValue={0.25} onChange={(freckles) => onPatch({ freckles })} />
    <SliderField label="Densidade das sardas" value={value.freckleDensity} min={0.4} max={1.6} defaultValue={1} onChange={(freckleDensity) => onPatch({ freckleDensity })} />
    <SelectField
      label="Cicatrizes"
      value={value.scar}
      options={[
        { id: 'none', label: 'Nenhuma' },
        { id: 'eye_slash', label: 'Corte no Olho' },
        { id: 'cheek_cross', label: 'Cruz na Bochecha' },
        { id: 'nose_bridge', label: 'Ponte do Nariz' },
        { id: 'chin_nick', label: 'Queixo' },
        { id: 'diagonal', label: 'Diagonal' },
        { id: 'vertical', label: 'Vertical' },
        { id: 'lip_cut', label: 'Corte no Lábio' },
        { id: 'temple', label: 'Têmpora' },
        { id: 'cleft', label: 'Marca de Nascença' },
      ]}
      onChange={(scar) => onPatch({ scar })}
    />
    <SliderField label="Intensidade da cicatriz" value={value.scarIntensity} min={0} max={1} defaultValue={0.7} onChange={(scarIntensity) => onPatch({ scarIntensity })} />
    <SelectField
      label="Maquiagem / Pintura"
      value={value.makeup}
      options={[
        { id: 'none', label: 'Nenhuma' },
        { id: 'blush', label: 'Blush Suave' },
        { id: 'eyeliner', label: 'Delineador' },
        { id: 'lipstick', label: 'Batom' },
        { id: 'warrior_paint', label: 'Pintura Tribal' },
        { id: 'cyber_lines', label: 'Linhas Tech' },
        { id: 'star_cheek', label: 'Marca Bochecha' },
        { id: 'glitter', label: 'Glitter' },
        { id: 'star_eye', label: 'Estrela no Olho' },
        { id: 'half_mask', label: 'Meia Máscara' },
      ]}
      onChange={(makeup) => onPatch({ makeup })}
    />
    <SliderField label="Intensidade da maquiagem" value={value.makeupIntensity} min={0} max={1} defaultValue={0.7} onChange={(makeupIntensity) => onPatch({ makeupIntensity })} />
    <ColorField label="Cor da maquiagem" value={value.makeupColor} onChange={(makeupColor) => onPatch({ makeupColor })} />
    <SelectField
      label="Barba e bigode"
      value={value.facialHair}
      options={[
        { id: 'none', label: 'Nenhum' },
        { id: 'stubble', label: 'Barba por fazer' },
        { id: 'mustache', label: 'Bigode' },
        { id: 'handlebar', label: 'Bigode Curvado' },
        { id: 'soul_patch', label: 'Soul Patch' },
        { id: 'chinstrap', label: 'Chinstrap' },
        { id: 'van_dyke', label: 'Van Dyke' },
        { id: 'sideburns', label: 'Costeletas' },
        { id: 'goatee', label: 'Cavanhaque' },
        { id: 'full_beard', label: 'Barba Cheia' },
        { id: 'long_beard', label: 'Barba Longa' },
      ]}
      onChange={(facialHair) => onPatch({ facialHair })}
    />
    <ColorField label="Cor da barba" value={value.facialHairColor} onChange={(facialHairColor) => onPatch({ facialHairColor })} />
    <MhPackAssetPicker
      label="Barba e Bigode 3D (Pack MakeHuman)"
      items={facialHairItems}
      selectedId={mhpacks.facialhairId}
      selectedMaterialId={mhpacks.facialhairMaterialId}
      nullable
      nullLabel="Sem barba 3D"
      loading={loading}
      onSelect={(facialhairId, defaultMat) =>
        onPatchMhPacks({ facialhairId, facialhairMaterialId: defaultMat ?? null })
      }
      onSelectMaterial={(facialhairMaterialId) => onPatchMhPacks({ facialhairMaterialId })}
    />
  </>
  );
};
