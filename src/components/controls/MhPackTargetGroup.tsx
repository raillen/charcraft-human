import React, { useMemo, useState } from 'react';
import { MagnifyingGlass, X } from '@phosphor-icons/react';
import { useMhPackCatalog } from '../../hooks/useMhPackCatalog';
import { SliderField } from './SliderField';

interface MhPackTargetGroupProps {
  title?: string;
  morphTargets: Record<string, number>;
  allowedSubdirs?: readonly string[];
  defaultSubdir?: string;
  onPatchTarget: (targetId: string, weight: number) => void;
  onResetAll: () => void;
}

const SUBDIR_LABELS: Record<string, string> = {
  all: 'Todos',
  animal: 'Animais',
  ears: 'Orelhas',
  nose: 'Nariz',
  cheek: 'Bochecha',
  faceunits: 'Expressões',
  visemes: 'Visemas',
  arms: 'Braços',
  hands: 'Mãos',
};

export const MhPackTargetGroup: React.FC<MhPackTargetGroupProps> = ({
  title = 'Morphs do Pacote MakeHuman',
  morphTargets,
  allowedSubdirs,
  defaultSubdir = 'all',
  onPatchTarget,
  onResetAll,
}) => {
  const { catalog, loading } = useMhPackCatalog();
  const [subdir, setSubdir] = useState<string>(defaultSubdir);
  const [query, setQuery] = useState('');
  const [onlyActive, setOnlyActive] = useState(false);

  const subdirs = useMemo(() => {
    const all = catalog ? Array.from(new Set(catalog.targets.map((t) => t.subdir))) : [];
    const scoped = allowedSubdirs ? all.filter((s) => allowedSubdirs.includes(s)) : all;
    return ['all', ...scoped];
  }, [catalog, allowedSubdirs]);

  const activeCount = useMemo(
    () =>
      Object.entries(morphTargets).filter(([, w]) => Math.abs(w) > 1e-3).length,
    [morphTargets]
  );

  const filtered = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    return catalog.targets.filter((target) => {
      if (allowedSubdirs && !allowedSubdirs.includes(target.subdir)) return false;
      if (subdir !== 'all' && target.subdir !== subdir) return false;
      const weight = morphTargets[target.id] ?? 0;
      if (onlyActive && Math.abs(weight) <= 1e-3) return false;
      if (!q) return true;
      return (
        target.name.toLowerCase().includes(q) ||
        target.subdir.toLowerCase().includes(q) ||
        target.author.toLowerCase().includes(q)
      );
    });
  }, [catalog, allowedSubdirs, subdir, onlyActive, morphTargets, query]);

  return (
    <div data-focus-label={title} className="pt-2.5 mt-1 border-t border-[#E2E5EA] dark:border-[#262B35] space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8] truncate">
            {title}
          </span>
          {activeCount > 0 && (
            <span className="px-1.5 py-px rounded-full bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300 font-mono-num text-[9.5px] font-semibold">
              {activeCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyActive((v) => !v)}
              className={`text-[10px] font-medium ${
                onlyActive ? 'text-[#0f6858] dark:text-teal-300 underline' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              Ativos
            </button>
          )}
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onResetAll}
              className="text-[10px] text-slate-400 hover:text-rose-500"
            >
              Zerar
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        {subdirs.map((sd) => {
          const active = subdir === sd;
          return (
            <button
              key={sd}
              type="button"
              onClick={() => setSubdir(sd)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                active
                  ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300'
                  : 'border-slate-200/90 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {SUBDIR_LABELS[sd] ?? sd}
            </button>
          );
        })}
      </div>

      <div className="relative">
        <MagnifyingGlass
          size={13}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar morph (elf, snout, grin, muscle...)"
          aria-label="Buscar morph MakeHuman"
          className="w-full pl-7 pr-7 py-1 text-[11.5px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0f6858]"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Limpar busca de morphs"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {loading && !catalog ? (
        <p className="text-[11px] text-slate-400 py-2 text-center">Carregando 160 morph targets...</p>
      ) : (
        <div className="max-h-56 overflow-y-auto studio-scroll pr-1 space-y-0.5">
          {filtered.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-2 text-center">Nenhum morph encontrado.</p>
          ) : (
            filtered.map((target) => (
              <SliderField
                key={target.id}
                label={target.name}
                value={morphTargets[target.id] ?? 0}
                min={0}
                max={1}
                step={0.02}
                defaultValue={0}
                onChange={(v) => onPatchTarget(target.id, v)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};
