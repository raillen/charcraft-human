import React, { useState } from 'react';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  Cube,
  DiceFive,
  DownloadSimple,
  Keyboard,
  Moon,
  SidebarSimple,
  Sun,
} from '@phosphor-icons/react';

interface TopToolbarProps {
  seed: string;
  onApplySeed: (seed: string) => void;
  onRandomizeAll: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenShortcuts: () => void;
  onOpenExport: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  seed,
  onApplySeed,
  onRandomizeAll,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  theme,
  onToggleTheme,
  inspectorOpen,
  onToggleInspector,
  onOpenShortcuts,
  onOpenExport,
}) => {
  const [draftSeed, setDraftSeed] = useState(seed);

  React.useEffect(() => {
    setDraftSeed(seed);
  }, [seed]);

  const handleSeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftSeed.trim();
    if (cleaned) onApplySeed(cleaned);
  };

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-4 px-4 bg-white dark:bg-[#161920] border-b border-[#E2E5EA] dark:border-[#262B35] select-none z-20">
      {/* Zone 1: Clean single-line brand wordmark */}
      <div className="flex items-center gap-2 shrink-0">
        <Cube size={19} weight="duotone" className="text-[#2563EB] dark:text-[#3B82F6]" />
        <span className="text-[14px] font-bold tracking-tight text-[#181A1F] dark:text-[#F1F3F5] whitespace-nowrap">
          PolyForge Studio
        </span>
      </div>

      {/* Zone 2: Seed, Randomize & History Workspace Actions */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center border border-[#E2E5EA] dark:border-[#2B313E] rounded bg-[#F8F9FB] dark:bg-[#1C2028]">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Desfazer (Ctrl+Z)"
            aria-label="Desfazer"
            className="p-1.5 text-[#475569] dark:text-[#CBD5E1] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <ArrowCounterClockwise size={15} />
          </button>
          <div className="w-px h-4 bg-[#E2E5EA] dark:bg-[#2B313E]" />
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Refazer (Ctrl+Shift+Z)"
            aria-label="Refazer"
            className="p-1.5 text-[#475569] dark:text-[#CBD5E1] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <ArrowClockwise size={15} />
          </button>
        </div>

        <form onSubmit={handleSeedSubmit} className="hidden sm:flex items-center gap-1">
          <label htmlFor="top-seed-input" className="sr-only">
            Seed do personagem
          </label>
          <input
            id="top-seed-input"
            type="text"
            value={draftSeed}
            onChange={(e) => setDraftSeed(e.target.value)}
            onBlur={() => {
              if (draftSeed.trim() && draftSeed.trim() !== seed) {
                onApplySeed(draftSeed.trim());
              }
            }}
            placeholder="Seed..."
            className="w-36 px-2.5 py-1 font-mono-num text-[11.5px] bg-[#F4F5F7] dark:bg-[#1C2028] border border-[#E2E5EA] dark:border-[#2B313E] rounded text-[#181A1F] dark:text-[#F1F3F5] focus:outline-none focus:border-[#2563EB]"
          />
        </form>

        <button
          type="button"
          onClick={onRandomizeAll}
          title="Gerar personagem aleatório (R)"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium rounded border border-[#D4D9E2] dark:border-[#313846] bg-[#F8F9FB] dark:bg-[#1E222B] text-[#181A1F] dark:text-[#F1F3F5] hover:bg-[#ECEFF4] dark:hover:bg-[#272D38] transition-colors whitespace-nowrap shrink-0"
        >
          <DiceFive size={15} weight="duotone" />
          <span>Randomizar</span>
        </button>
      </div>

      {/* Zone 3: Theme, Shortcuts, Panel toggle & Primary Export CTA */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Atalhos de teclado"
          aria-label="Atalhos de teclado"
          className="p-1.5 rounded text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F0F2F6] dark:hover:bg-[#232833] transition-colors"
        >
          <Keyboard size={17} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          aria-label={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          className="p-1.5 rounded text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F0F2F6] dark:hover:bg-[#232833] transition-colors"
        >
          {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
        </button>

        <button
          type="button"
          onClick={onToggleInspector}
          aria-pressed={inspectorOpen}
          title="Ocultar ou exibir painel de propriedades"
          aria-label={inspectorOpen ? 'Recolher painel direito' : 'Expandir painel direito'}
          className={`p-1.5 rounded transition-colors ${
            inspectorOpen
              ? 'text-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/30 dark:text-[#60A5FA]'
              : 'text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F0F2F6] dark:hover:bg-[#232833]'
          }`}
        >
          <SidebarSimple size={17} />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          title="Exportar asset 3D (Ctrl+E)"
          className="ml-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-semibold rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors whitespace-nowrap shrink-0"
        >
          <DownloadSimple size={15} weight="bold" />
          <span>Exportar</span>
        </button>
      </div>
    </header>
  );
};
