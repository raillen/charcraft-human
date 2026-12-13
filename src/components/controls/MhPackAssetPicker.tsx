import React, { useMemo, useState } from 'react';
import { Check, Cube, MagnifyingGlass, X } from '@phosphor-icons/react';
import { resolveMhPackPublicUrl, type MhPackMaterial } from '../../engine/mhpacks';

export interface MhPackPickerItem {
  id: string;
  name: string;
  author: string;
  license: 'CC0' | 'CC-BY-4.0';
  packId: string;
  thumb?: string;
  genderHint?: 'feminine' | 'masculine' | 'unisex';
  materials?: MhPackMaterial[];
  defaultMaterialId?: string;
}

interface MhPackAssetPickerProps {
  label: string;
  items: readonly MhPackPickerItem[];
  selectedId: string | null;
  selectedMaterialId?: string | null;
  multiSelectedIds?: readonly string[];
  multiMaterials?: Readonly<Record<string, string | null | undefined>>;
  nullable?: boolean;
  nullLabel?: string;
  loading?: boolean;
  onSelect: (id: string | null, defaultMaterialId?: string | null) => void;
  onSelectMaterial?: (materialId: string | null) => void;
  onToggleMulti?: (item: MhPackPickerItem) => void;
  onSelectMultiMaterial?: (id: string, materialId: string | null) => void;
}

type GenderFilter = 'all' | 'feminine' | 'masculine' | 'unisex';

const GENDER_PILLS: Array<{ id: GenderFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'feminine', label: 'Fem' },
  { id: 'masculine', label: 'Masc' },
  { id: 'unisex', label: 'Uni' },
];

export const MhPackAssetPicker: React.FC<MhPackAssetPickerProps> = ({
  label,
  items,
  selectedId,
  selectedMaterialId,
  multiSelectedIds,
  multiMaterials,
  nullable = true,
  nullLabel = 'Nenhum',
  loading = false,
  onSelect,
  onSelectMaterial,
  onToggleMulti,
  onSelectMultiMaterial,
}) => {
  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [focusedMultiId, setFocusedMultiId] = useState<string | null>(null);

  const isMulti = Boolean(onToggleMulti);
  const showGenderFilters = useMemo(
    () => items.some((i) => i.genderHint === 'feminine' || i.genderHint === 'masculine'),
    [items]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (genderFilter !== 'all' && item.genderHint && item.genderHint !== genderFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.packId.toLowerCase().includes(q)
      );
    });
  }, [items, query, genderFilter]);

  const activeItem = useMemo(() => {
    if (isMulti) {
      const targetId =
        focusedMultiId && multiSelectedIds?.includes(focusedMultiId)
          ? focusedMultiId
          : multiSelectedIds?.[0];
      return targetId ? items.find((i) => i.id === targetId) ?? null : null;
    }
    return selectedId ? items.find((i) => i.id === selectedId) ?? null : null;
  }, [isMulti, focusedMultiId, multiSelectedIds, items, selectedId]);

  const activeMaterials = activeItem?.materials ?? [];
  const currentMaterialId = activeItem
    ? (isMulti
        ? multiMaterials?.[activeItem.id]
        : selectedMaterialId) ?? activeItem.defaultMaterialId
    : null;

  return (
    <div data-focus-label={label} className="space-y-2 py-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-medium text-slate-700 dark:text-slate-200">{label}</span>
        <span className="font-mono-num text-[10px] text-slate-400">
          {filtered.length}/{items.length}
        </span>
      </div>

      {items.length > 6 && (
        <div className="space-y-1.5">
          <div className="relative">
            <MagnifyingGlass
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filtrar ${label.toLowerCase()}...`}
              aria-label={`Filtrar ${label}`}
              className="w-full pl-7 pr-7 py-1 text-[11.5px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0f6858]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar filtro"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {showGenderFilters && (
            <div className="grid grid-cols-4 gap-1 bg-slate-100 dark:bg-white/5 p-0.5 rounded-lg">
              {GENDER_PILLS.map((pill) => {
                const active = genderFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setGenderFilter(pill.id)}
                    className={`py-1 text-[10.5px] font-medium rounded-md transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#191f2b] text-[#0f6858] dark:text-teal-300 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {loading && items.length === 0 ? (
        <p className="text-[11px] text-slate-400 py-3 text-center">Carregando catálogo MakeHuman...</p>
      ) : (
        <div className="max-h-60 overflow-y-auto studio-scroll pr-0.5 grid grid-cols-3 gap-1.5">
          {nullable && !isMulti && (
            <button
              type="button"
              onClick={() => onSelect(null, null)}
              aria-pressed={!selectedId || selectedId === 'none'}
              className={`relative flex flex-col items-center justify-center gap-1 p-1.5 min-h-18 rounded-lg border text-center transition-all ${
                !selectedId || selectedId === 'none'
                  ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/60 text-[#0f6858] dark:text-teal-300'
                  : 'border-slate-200/90 dark:border-white/10 bg-slate-50/70 dark:bg-white/5 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-white/20'
              }`}
            >
              <X size={16} />
              <span className="text-[10px] font-medium leading-tight line-clamp-2">{nullLabel}</span>
            </button>
          )}

          {filtered.map((item) => {
            const isSelected = isMulti
              ? Boolean(multiSelectedIds?.includes(item.id))
              : selectedId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={`${item.name}\nAutor: ${item.author}\nLicença: ${item.license} · Pack: ${item.packId}`}
                onClick={() => {
                  if (onToggleMulti) {
                    setFocusedMultiId(item.id);
                    onToggleMulti(item);
                  } else {
                    onSelect(item.id, item.defaultMaterialId ?? null);
                  }
                }}
                aria-pressed={isSelected}
                className={`group relative flex flex-col items-center p-1 rounded-lg border transition-all text-left overflow-hidden ${
                  isSelected
                    ? 'border-[#0f6858] bg-[#e6f4f0]/60 dark:bg-teal-950/50 ring-1 ring-[#0f6858]/40'
                    : 'border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:border-[#0f6858]/50'
                }`}
              >
                <div className="relative w-full aspect-square rounded bg-slate-100 dark:bg-[#10151f] overflow-hidden flex items-center justify-center">
                  {item.thumb ? (
                    <img
                      src={resolveMhPackPublicUrl(item.thumb)}
                      alt={item.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Cube size={18} className="text-slate-400" />
                  )}
                  {isSelected && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#0f6858] text-white flex items-center justify-center shadow">
                      <Check size={10} weight="bold" />
                    </span>
                  )}
                  {item.license === 'CC-BY-4.0' && (
                    <span className="absolute bottom-0.5 left-0.5 px-1 py-px rounded bg-amber-500/90 text-[8px] font-bold text-slate-950 leading-none">
                      CC-BY
                    </span>
                  )}
                </div>
                <span className="w-full mt-1 px-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200 truncate">
                  {item.name}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeItem && (
        <div className="rounded-lg border border-slate-200/90 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] px-2.5 py-2 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                {activeItem.name}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {activeItem.author} · {activeItem.license} · {activeItem.packId}
              </p>
            </div>
            {!isMulti && nullable && (
              <button
                type="button"
                onClick={() => onSelect(null, null)}
                className="text-[10px] text-slate-400 hover:text-rose-500 shrink-0"
              >
                Remover
              </button>
            )}
          </div>

          {activeMaterials.length > 1 && (
            <div className="space-y-1 pt-1 border-t border-slate-200/70 dark:border-white/10">
              <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                Materiais / Variantes ({activeMaterials.length})
              </span>
              <div className="flex flex-wrap gap-1">
                {activeMaterials.map((mat) => {
                  const matActive = mat.id === currentMaterialId;
                  return (
                    <button
                      key={mat.id}
                      type="button"
                      title={`${mat.name} (${mat.author} · ${mat.license})`}
                      onClick={() => {
                        if (isMulti && onSelectMultiMaterial) {
                          onSelectMultiMaterial(activeItem.id, mat.id);
                        } else {
                          onSelectMaterial?.(mat.id);
                        }
                      }}
                      aria-pressed={matActive}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] transition-colors ${
                        matActive
                          ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300 font-semibold'
                          : 'border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:border-[#0f6858]/50'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: mat.diffuseColor }}
                      />
                      <span className="max-w-24 truncate">{mat.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
