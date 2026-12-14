import React, { useMemo, useState } from 'react';
import { ArrowSquareOut, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useMhPackCatalog } from '../hooks/useMhPackCatalog';

interface CreditsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({ isOpen, onClose }) => {
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen);
  const { catalog } = useMhPackCatalog();
  const [filter, setFilter] = useState<'all' | 'CC-BY-4.0' | 'CC0'>('all');
  const [query, setQuery] = useState('');

  const packs = useMemo(() => {
    const list = catalog?.packs ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((p) => {
      if (filter !== 'all' && p.license !== filter) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);
    });
  }, [catalog, filter, query]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#171c26] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/90 dark:border-white/10">
          <div>
            <h2 id="credits-modal-title" className="text-[14px] font-bold text-slate-900 dark:text-slate-100">
              Créditos &amp; Licenças de Assets
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              MPFB2 (CC0) · Cinevva 359 Animações (CC0) · CMU Mocap · MakeHuman Community (65 Packs)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar créditos"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/10 space-y-2.5 bg-slate-50/70 dark:bg-[#131720]">
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            Os pacotes marcados como <strong>CC-BY 4.0</strong> pertencem aos respectivos autores da comunidade
            MakeHuman. Ao distribuir personagens utilizando esses assets, preserve a atribuição do autor conforme a
            licença Creative Commons Atribuição 4.0 (consulte também{' '}
            <code className="font-mono-num text-[10.5px]">CREDITS.md</code>).
          </p>
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            Animações <strong>CMU Mocap</strong>: os dados foram obtidos de mocap.cs.cmu.edu; o banco foi criado
            com financiamento da NSF EIA-0196217. Os clipes de teste <strong>Bandai Namco</strong> (CC BY-NC 4.0) e{' '}
            <strong>Mixamo</strong> não fazem parte do projeto: são baixados na hora e servem só para teste não comercial.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-white/5 p-0.5 rounded-lg">
              {(
                [
                  ['all', `Todos (${catalog?.packs.length ?? 65})`],
                  ['CC-BY-4.0', 'CC-BY 4.0 (27)'],
                  ['CC0', 'CC0 (38)'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    filter === id
                      ? 'bg-white dark:bg-[#191f2b] text-[#0f6858] dark:text-teal-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-44 max-w-xs">
              <MagnifyingGlass
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrar pacote..."
                className="w-full pl-7 pr-2.5 py-1 text-[11.5px] bg-white dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0f6858]"
              />
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-slate-100 dark:divide-white/5 px-4">
          {packs.map((pack) => (
            <div key={pack.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {pack.title}
                  </span>
                  <span
                    className={`px-1.5 py-px rounded text-[9.5px] font-semibold ${
                      pack.license === 'CC-BY-4.0'
                        ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-[#e6f4f0] text-[#0f6858] dark:bg-teal-950/60 dark:text-teal-300'
                    }`}
                  >
                    {pack.license}
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-400 font-mono-num">
                  {pack.id} · {pack.itemCount} {pack.itemCount === 1 ? 'item' : 'itens'}
                </p>
              </div>
              {pack.pageUrl && (
                <a
                  href={pack.pageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200/90 dark:border-white/10 text-[10.5px] font-medium text-slate-600 dark:text-slate-300 hover:border-[#0f6858] hover:text-[#0f6858] dark:hover:text-teal-300 shrink-0"
                >
                  Origem
                  <ArrowSquareOut size={12} />
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
