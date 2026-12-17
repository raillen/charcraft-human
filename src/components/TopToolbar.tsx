import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  Copyright,
  Cube,
  DownloadSimple,
  MagnifyingGlass,
  Moon,
  Question,
  SidebarSimple,
  Sun,
} from '@phosphor-icons/react';
import { ModelStats } from '../types/character';
import { SearchTarget, searchTargets } from './inspector/searchIndex';

interface TopToolbarProps {
  /** Legacy props kept for compatibility; seed/history live in the viewport chrome now. */
  seed?: string;
  onApplySeed?: (seed: string) => void;
  onRandomizeAll?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenShortcuts: () => void;
  onOpenCredits?: () => void;
  onOpenExport: () => void;
  /** Live mesh telemetry shown inline (VehicleCraft blueprint). */
  stats?: ModelStats;
  artStyleLabel?: string;
  /** Restaurar = voltar ao personagem padrão. */
  onRestore?: () => void;
  /** Global search destination: App switches tab, opens the section and focuses the control. */
  onSearchNavigate?: (target: SearchTarget) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
  );
}

export const TopToolbar: React.FC<TopToolbarProps> = React.memo(({
  theme,
  onToggleTheme,
  inspectorOpen,
  onToggleInspector,
  onOpenShortcuts,
  onOpenCredits,
  onOpenExport,
  stats,
  artStyleLabel,
  onRestore,
  onSearchNavigate,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const results = open && query.trim() ? searchTargets(query) : [];

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      if (event.key === '/' && !isEditableTarget(event.target)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => setHighlighted(0), [query]);

  const choose = (target: SearchTarget) => {
    onSearchNavigate?.(target);
    setOpen(false);
    setQuery('');
  };

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-3 px-3 bg-white dark:bg-[#151a24] border-b border-slate-200/90 dark:border-white/10 select-none z-20">
      {/* Left: brand badge + live mesh stats */}
      <div className="flex items-center gap-2.5 shrink-0 min-w-0">
        <span className="w-7 h-7 rounded-lg bg-[#0f6858] inline-flex items-center justify-center shrink-0">
          <Cube size={16} weight="fill" className="text-white" />
        </span>
        <span className="leading-tight">
          <span className="block text-[13px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            PolyForge Studio
          </span>
          <span className="block text-[9.5px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
            {artStyleLabel ?? 'MPFB2 / LowPolyRes'}
          </span>
        </span>
        {stats && (
          <>
            <span aria-hidden="true" className="w-px h-5 bg-slate-200 dark:bg-white/10 mx-1" />
            <span
              data-testid="model-stats"
              className="hidden lg:flex items-center gap-2.5 font-mono-num text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              <span>{stats.triangles.toLocaleString('pt-BR')} tris</span>
              <span>{stats.vertices.toLocaleString('pt-BR')} verts</span>
              <span>
                {stats.meshes} meshes · {stats.drawCalls} calls
              </span>
            </span>
          </>
        )}
      </div>

      {/* Right: global search, restore, help, theme, panel, export */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="relative hidden md:block">
          <MagnifyingGlass
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls="studio-search-listbox"
            aria-activedescendant={results[highlighted] ? `search-result-${highlighted}` : undefined}
            aria-label="Pesquisar presets e parâmetros"
            placeholder="Pesquisar presets e parâmetros..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlighted((v) => Math.min(v + 1, results.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlighted((v) => Math.max(v - 1, 0));
              } else if (e.key === 'Enter' && results[highlighted]) {
                e.preventDefault();
                choose(results[highlighted]);
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            className="w-60 lg:w-72 pl-8 pr-14 py-1.5 text-[12px] bg-slate-50 dark:bg-white/5 border border-slate-200/90 dark:border-white/10 rounded-lg text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0f6858] focus:ring-1 focus:ring-[#0f6858]/30"
          />
          <kbd className="absolute right-2 top-1/2 -translate-y-1/2 hidden xl:block font-mono-num text-[9px] text-slate-400 border border-slate-200 dark:border-white/10 rounded px-1 py-px bg-white dark:bg-white/5 pointer-events-none">
            Ctrl K
          </kbd>
          {open && query.trim() && (
            <ul
              id="studio-search-listbox"
              role="listbox"
              aria-label="Resultados da pesquisa"
              className="absolute right-0 top-full mt-1.5 w-72 max-h-72 overflow-y-auto studio-scroll rounded-xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#151a24] shadow-lg p-1 z-30"
            >
              {results.length === 0 ? (
                <li className="px-2.5 py-2 text-[11.5px] text-slate-400">Nada encontrado para “{query}”.</li>
              ) : (
                results.map((result, index) => (
                  <li key={`${result.section}-${result.label}`} id={`search-result-${index}`} role="option" aria-selected={index === highlighted}>
                    <button
                      type="button"
                      onMouseEnter={() => setHighlighted(index)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        choose(result);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
                        index === highlighted ? 'bg-[#e6f4f0] dark:bg-teal-950/70' : ''
                      }`}
                    >
                      <span className="block text-[12px] font-medium text-slate-800 dark:text-slate-100 truncate">
                        {result.label}
                      </span>
                      <span className="block text-[10px] text-slate-400 capitalize">{result.tab} · {result.section}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>

        {onRestore && (
          <button
            type="button"
            onClick={onRestore}
            title="Restaurar personagem padrão"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-medium rounded-lg border border-slate-200/90 dark:border-white/10 bg-white dark:bg-white/5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <ArrowCounterClockwise size={14} />
            <span className="hidden sm:inline">Restaurar</span>
          </button>
        )}

        {onOpenCredits && (
          <button
            type="button"
            onClick={onOpenCredits}
            title="Créditos e Licenças (CC0 / CC-BY 4.0)"
            aria-label="Créditos e licenças"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <Copyright size={17} />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Atalhos de teclado e ajuda (?)"
          aria-label="Atalhos de teclado e ajuda"
          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
        >
          <Question size={17} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          aria-label={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
        >
          {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
        </button>

        <button
          type="button"
          onClick={onToggleInspector}
          aria-pressed={inspectorOpen}
          title="Ocultar ou exibir painel de propriedades"
          aria-label={inspectorOpen ? 'Recolher painel direito' : 'Expandir painel direito'}
          className={`p-1.5 rounded-lg transition-colors ${
            inspectorOpen
              ? 'text-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 dark:text-teal-300'
              : 'text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
          }`}
        >
          <SidebarSimple size={17} />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          title="Exportar asset 3D (Ctrl+E)"
          className="ml-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <DownloadSimple size={15} weight="bold" />
          <span>Exportar 3D</span>
        </button>
      </div>
    </header>
  );
});
