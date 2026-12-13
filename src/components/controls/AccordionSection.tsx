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

/** Card-group used by every inspector tab (VehicleCraft blueprint):
 *  white/dark card, slate header strip, hairline borders. */
export const AccordionSection: React.FC<AccordionSectionProps> = ({
  id,
  title,
  isOpen,
  onToggle,
  locked,
  onToggleLock,
  onRandomize,
  children,
}) => {
  return (
    <section
      data-section-id={id}
      className="rounded-xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#191f2b] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-1 px-3 py-2 bg-slate-50/80 dark:bg-[#1d2432]">
        <button
          type="button"
          onClick={() => onToggle(id)}
          aria-expanded={isOpen}
          className="flex items-center gap-1.5 flex-1 min-w-0 text-left py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6858] rounded"
        >
          {isOpen ? (
            <CaretDown size={13} weight="bold" className="text-slate-400 shrink-0" />
          ) : (
            <CaretRight size={13} weight="bold" className="text-slate-400 shrink-0" />
          )}
          <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-100 truncate">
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
              className="p-1.5 rounded-md text-slate-400 hover:text-[#0f6858] dark:hover:text-teal-300 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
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
              className={`p-1.5 rounded-md transition-colors ${
                locked
                  ? 'text-amber-600 bg-amber-100 dark:bg-amber-950/60 dark:text-amber-400'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {locked ? <Lock size={13} weight="fill" /> : <LockOpen size={13} />}
            </button>
          )}
        </div>
      </div>

      {isOpen && <div className="px-3 py-2 space-y-1 bg-white dark:bg-[#191f2b]">{children}</div>}
    </section>
  );
};
