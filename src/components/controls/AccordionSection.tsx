import React from 'react';
import { CaretDown, CaretRight, DiceFive, Lock, LockOpen } from '@phosphor-icons/react';

interface AccordionSectionProps {
  id: string;
  index: number;
  title: string;
  isOpen: boolean;
  onToggle: (id: string) => void;
  locked?: boolean;
  onToggleLock?: () => void;
  onRandomize?: () => void;
  children: React.ReactNode;
}

export const AccordionSection: React.FC<AccordionSectionProps> = ({
  id,
  index,
  title,
  isOpen,
  onToggle,
  locked,
  onToggleLock,
  onRandomize,
  children,
}) => {
  return (
    <section className="border-b border-[#E2E5EA] dark:border-[#262B35]">
      <div className="flex items-center justify-between gap-1 px-3 py-2 bg-[#F8F9FB] dark:bg-[#191C22] hover:bg-[#F0F2F6] dark:hover:bg-[#1F232B] transition-colors">
        <button
          type="button"
          onClick={() => onToggle(id)}
          aria-expanded={isOpen}
          className="flex items-center gap-2 flex-1 min-w-0 text-left py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
        >
          {isOpen ? (
            <CaretDown size={13} weight="bold" className="text-[#64748B] shrink-0" />
          ) : (
            <CaretRight size={13} weight="bold" className="text-[#64748B] shrink-0" />
          )}
          <span className="font-mono-num text-[11px] text-[#8A94A6] shrink-0">
            {String(index).padStart(2, '0')}.
          </span>
          <span className="text-[12.5px] font-semibold text-[#181A1F] dark:text-[#F1F3F5] truncate">
            {title}
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {onRandomize && (
            <button
              type="button"
              onClick={onRandomize}
              title={`Randomizar ${title}`}
              aria-label={`Randomizar ${title}`}
              className="p-1.5 rounded text-[#64748B] hover:text-[#2563EB] dark:hover:text-[#60A5FA] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <DiceFive size={14} />
            </button>
          )}
          {onToggleLock && (
            <button
              type="button"
              onClick={onToggleLock}
              title={locked ? `Desbloquear ${title}` : `Bloquear ${title} na randomização`}
              aria-label={locked ? `Desbloquear ${title}` : `Bloquear ${title}`}
              className={`p-1.5 rounded transition-colors ${
                locked
                  ? 'text-[#D97706] bg-[#FEF3C7] dark:bg-[#78350F]/40'
                  : 'text-[#8A94A6] hover:text-[#181A1F] dark:hover:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {locked ? <Lock size={13} weight="fill" /> : <LockOpen size={13} />}
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="px-3.5 py-3 space-y-3 bg-white dark:bg-[#14171C]">
          {children}
        </div>
      )}
    </section>
  );
};
