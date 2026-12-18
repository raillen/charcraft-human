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
  suppressedByCreature?: boolean;
  creatureMorphologyLabel?: string;
}

export const FootwearSection: React.FC<FootwearSectionProps> = ({
  mhpacks,
  onPatchMhPacks,
  multiLayer: controlledMultiLayer,
  onToggleMultiLayer,
  suppressedByCreature,
  creatureMorphologyLabel,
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
      {suppressedByCreature && (
        <div className="p-2.5 rounded border border-[#E2E5EA] dark:border-[#2C323F] bg-[#F4F5F7] dark:bg-[#1E222A] text-[11px] leading-snug text-[#475569] dark:text-[#CBD5E1]">
          Calçados desativados enquanto os pés/pernas estão substituídos por{' '}
          <strong>{creatureMorphologyLabel ?? 'anatomia bestial'}</strong>.
        </div>
      )}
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
