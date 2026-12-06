import React from 'react';
import { ArrowCounterClockwise, X } from '@phosphor-icons/react';
import { DEFAULT_SHORTCUTS } from '../core/catalog';
import { ShortcutMap } from '../types/character';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  shortcuts: ShortcutMap;
  onUpdateShortcuts: (next: ShortcutMap) => void;
}

const LABELS: Array<{ key: keyof ShortcutMap; label: string; prefix?: string }> = [
  { key: 'frame', label: 'Enquadrar personagem na câmera' },
  { key: 'randomize', label: 'Randomizar personagem' },
  { key: 'wireframe', label: 'Alternar modo Wireframe' },
  { key: 'grid', label: 'Alternar Grid do chão' },
  { key: 'toggleUi', label: 'Ocultar ou exibir interface' },
  { key: 'savePreset', label: 'Salvar preset rápido', prefix: 'Ctrl +' },
  { key: 'exportAsset', label: 'Abrir diálogo de exportação', prefix: 'Ctrl +' },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  isOpen,
  onClose,
  shortcuts,
  onUpdateShortcuts,
}) => {
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen);
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div ref={dialogRef} tabIndex={-1} className="w-full max-w-md rounded border border-[#DCE0E6] dark:border-[#2C323F] bg-white dark:bg-[#171A21] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E5EA] dark:border-[#262B35]">
          <h2 id="shortcuts-modal-title" className="text-[14px] font-bold text-[#181A1F] dark:text-[#F1F3F5]">
            Atalhos de Teclado
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar atalhos"
            className="p-1 rounded text-[#64748B] hover:text-[#181A1F] dark:hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-2.5">
          {LABELS.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3 py-1">
              <span className="text-[12px] text-[#334155] dark:text-[#CBD5E1]">{item.label}</span>
              <div className="flex items-center gap-1.5">
                {item.prefix && (
                  <span className="font-mono-num text-[11px] text-[#64748B]">{item.prefix}</span>
                )}
                <input
                  type="text"
                  maxLength={1}
                  aria-label={`Tecla para ${item.label}`}
                  value={shortcuts[item.key].toUpperCase()}
                  onChange={(e) => {
                    const ch = e.target.value.trim().toLowerCase().slice(0, 1);
                    if (ch) {
                      onUpdateShortcuts({ ...shortcuts, [item.key]: ch });
                    }
                  }}
                  className="w-9 px-1.5 py-1 text-center font-mono-num text-[11.5px] uppercase bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#DCE0E6] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5] focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>
          ))}

          <div className="pt-2 border-t border-[#ECEEF2] dark:border-[#262B35] space-y-1.5 text-[11.5px] text-[#64748B] dark:text-[#94A3B8]">
            <div className="flex justify-between">
              <span>Desfazer alteração</span>
              <span className="font-mono-num">Ctrl + Z</span>
            </div>
            <div className="flex justify-between">
              <span>Refazer alteração</span>
              <span className="font-mono-num">Ctrl + Shift + Z</span>
            </div>
            <div className="flex justify-between">
              <span>Fechar menus e diálogos</span>
              <span className="font-mono-num">Esc</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[#ECEEF2] dark:border-[#262B35]">
            <button
              type="button"
              onClick={() => onUpdateShortcuts({ ...DEFAULT_SHORTCUTS })}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#64748B] hover:text-[#2563EB]"
            >
              <ArrowCounterClockwise size={13} />
              <span>Restaurar padrões</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-[12px] font-semibold rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white"
            >
              Concluir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
