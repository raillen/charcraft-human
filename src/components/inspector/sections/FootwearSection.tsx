import React, { useMemo, useState } from 'react';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { FootwearParams, MhPacksParams } from '../../../types/character';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { SliceSectionProps } from '../types';
import {
  EquippedClothingBar,
  getCombinedClothingSelection,
  toggleCombinedClothingItem,
  updateCombinedClothingMaterial,
} from './EquippedClothingBar';

interface FootwearSectionProps extends SliceSectionProps<FootwearParams> {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
  multiLayer?: boolean;
  onToggleMultiLayer?: () => void;
}

export const FootwearSection: React.FC<FootwearSectionProps> = ({
  mhpacks,
  onPatchMhPacks,
  multiLayer: controlledMultiLayer,
  onToggleMultiLayer,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const [localMultiLayer, setLocalMultiLayer] = useState(true);
  const multiLayer = controlledMultiLayer ?? localMultiLayer;
  const toggleMultiLayer = onToggleMultiLayer ?? (() => setLocalMultiLayer((v) => !v));

  const items = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === 'footwear') : []),
    [catalog]
  );

  const { selectedIds, materialsById } = useMemo(
    () => getCombinedClothingSelection(mhpacks, 'footwear', items),
    [mhpacks, items]
  );

  return (
    <div className="space-y-2.5">
      <EquippedClothingBar
        catalog={catalog}
        mhpacks={mhpacks}
        multiLayer={multiLayer}
        onToggleMultiLayer={toggleMultiLayer}
        onPatchMhPacks={onPatchMhPacks}
      />

      {multiLayer ? (
        <MhPackAssetPicker
          label="Calçados (camadas livres)"
          items={items}
          selectedId={null}
          multiSelectedIds={selectedIds}
          multiMaterials={materialsById}
          loading={loading}
          onSelect={() => {}}
          onToggleMulti={(item) =>
            onPatchMhPacks(toggleCombinedClothingItem(mhpacks, 'footwear', items, item))
          }
          onSelectMultiMaterial={(id, matId) =>
            onPatchMhPacks(updateCombinedClothingMaterial(mhpacks, 'footwear', id, matId))
          }
        />
      ) : (
        <MhPackAssetPicker
          label="Calçados MakeHuman"
          items={items}
          selectedId={mhpacks.footwearId}
          selectedMaterialId={mhpacks.footwearMaterialId}
          nullable
          nullLabel="Descalço"
          loading={loading}
          onSelect={(footwearId, defaultMat) =>
            onPatchMhPacks({ footwearId, footwearMaterialId: defaultMat ?? null })
          }
          onSelectMaterial={(footwearMaterialId) => onPatchMhPacks({ footwearMaterialId })}
        />
      )}
    </div>
  );
};
