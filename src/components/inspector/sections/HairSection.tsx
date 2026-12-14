import React, { useMemo } from 'react';
import { LEGACY_HAIR_TO_MHPACK } from '../../../core/catalog';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { HairParams, MhPacksParams } from '../../../types/character';
import { ColorField } from '../../InspectorControls';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { SliceSectionProps } from '../types';

interface HairSectionProps extends SliceSectionProps<HairParams> {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
}

export const HairSection: React.FC<HairSectionProps> = ({
  value,
  mhpacks,
  onPatch,
  onPatchMhPacks,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const hairItems = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === 'hair') : []),
    [catalog]
  );

  const selectedHairId =
    mhpacks.hairId === 'none'
      ? null
      : mhpacks.hairId || LEGACY_HAIR_TO_MHPACK[value.style] || null;

  return (
    <div className="space-y-2.5">
      <MhPackAssetPicker
        label="Cabelos MakeHuman"
        items={hairItems}
        selectedId={selectedHairId}
        selectedMaterialId={mhpacks.hairMaterialId}
        nullable
        nullLabel="Careca (sem cabelo)"
        loading={loading}
        onSelect={(id, defaultMaterialId) =>
          onPatchMhPacks({
            hairId: id ?? 'none',
            hairMaterialId: defaultMaterialId ?? null,
          })
        }
        onSelectMaterial={(hairMaterialId) => onPatchMhPacks({ hairMaterialId })}
      />
      <ColorField
        label="Cor do cabelo"
        value={value.primaryColor}
        onChange={(primaryColor) => onPatch({ primaryColor })}
      />
    </div>
  );
};
