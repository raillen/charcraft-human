import React, { useMemo, useState } from 'react';
import { useMhPackCatalog } from '../../../hooks/useMhPackCatalog';
import { BottomClothingParams, MhPacksParams } from '../../../types/character';
import { MhPackAssetPicker } from '../../controls/MhPackAssetPicker';
import { SliceSectionProps } from '../types';
import {
  EquippedClothingBar,
  getCombinedClothingSelection,
  toggleCombinedClothingItem,
  updateCombinedClothingMaterial,
} from './EquippedClothingBar';

interface BottomSectionProps extends SliceSectionProps<BottomClothingParams> {
  mhpacks: MhPacksParams;
  onPatchMhPacks: (patch: Partial<MhPacksParams>) => void;
  multiLayer?: boolean;
  onToggleMultiLayer?: () => void;
  suppressedByCreature?: boolean;
  creatureMorphologyLabel?: string;
}

type BottomCategory = 'bottom' | 'underwear';

export const BottomSection: React.FC<BottomSectionProps> = ({
  mhpacks,
  onPatchMhPacks,
  multiLayer: controlledMultiLayer,
  onToggleMultiLayer,
  suppressedByCreature,
  creatureMorphologyLabel,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const [category, setCategory] = useState<BottomCategory>('bottom');
  const [localMultiLayer, setLocalMultiLayer] = useState(true);
  const multiLayer = controlledMultiLayer ?? localMultiLayer;
  const toggleMultiLayer = onToggleMultiLayer ?? (() => setLocalMultiLayer((v) => !v));

  const items = useMemo(
    () => (catalog ? catalog.meshes.filter((m) => m.slot === category) : []),
    [catalog, category]
  );

  const counts = catalog?.counts.slots ?? {};
  const selectedId = category === 'bottom' ? mhpacks.bottomId : mhpacks.underwearId;
  const selectedMaterialId =
    category === 'bottom' ? mhpacks.bottomMaterialId : mhpacks.underwearMaterialId;

  const { selectedIds, materialsById } = useMemo(
    () => getCombinedClothingSelection(mhpacks, category, items),
    [mhpacks, category, items]
  );

  return (
    <div className="space-y-2.5">
      {suppressedByCreature && (
        <div className="p-2.5 rounded border border-[#E2E5EA] dark:border-[#2C323F] bg-[#F4F5F7] dark:bg-[#1E222A] text-[11px] leading-snug text-[#475569] dark:text-[#CBD5E1]">
          Roupas inferiores desativadas enquanto a morfologia{' '}
          <strong>{creatureMorphologyLabel ?? 'de criatura contínua'}</strong> substitui o tronco inferior.
        </div>
      )}
      <EquippedClothingBar
        catalog={catalog}
        mhpacks={mhpacks}
        multiLayer={multiLayer}
        onToggleMultiLayer={toggleMultiLayer}
        onPatchMhPacks={onPatchMhPacks}
      />

      <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-white/5 p-0.5 rounded-lg">
        {(
          [
            ['bottom', `Calças & Saias (${counts.bottom ?? 47})`],
            ['underwear', `Íntimas / Base (${counts.underwear ?? 58})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setCategory(id)}
            className={`py-1 text-[10.5px] font-medium rounded-md transition-colors ${
              category === id
                ? 'bg-white dark:bg-[#191f2b] text-[#0f6858] dark:text-teal-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {multiLayer ? (
        <MhPackAssetPicker
          label={category === 'bottom' ? 'Roupas inferiores (camadas livres)' : 'Roupa íntima (camadas livres)'}
          items={items}
          selectedId={null}
          multiSelectedIds={selectedIds}
          multiMaterials={materialsById}
          loading={loading}
          onSelect={() => {}}
          onToggleMulti={(item) =>
            onPatchMhPacks(toggleCombinedClothingItem(mhpacks, category, items, item))
          }
          onSelectMultiMaterial={(id, matId) =>
            onPatchMhPacks(updateCombinedClothingMaterial(mhpacks, category, id, matId))
          }
        />
      ) : (
        <MhPackAssetPicker
          label={category === 'bottom' ? 'Roupas inferiores' : 'Roupa íntima'}
          items={items}
          selectedId={selectedId}
          selectedMaterialId={selectedMaterialId}
          nullable
          nullLabel="Nenhuma peça"
          loading={loading}
          onSelect={(id, mat) => {
            const nextMat = id ? (mat ?? null) : null;
            if (category === 'bottom') {
              onPatchMhPacks({ bottomId: id, bottomMaterialId: nextMat });
            } else {
              onPatchMhPacks({ underwearId: id, underwearMaterialId: nextMat });
            }
          }}
          onSelectMaterial={(mat) => {
            if (category === 'bottom') onPatchMhPacks({ bottomMaterialId: mat });
            else onPatchMhPacks({ underwearMaterialId: mat });
          }}
        />
      )}
    </div>
  );
};
