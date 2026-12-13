import { Check } from '@phosphor-icons/react';
import { CatalogOption } from '../../core/catalog';
import { ThumbnailIcon } from '../ThumbnailIcon';

interface ThumbnailGridFieldProps<T extends string> {
  label: string;
  kind: 'artStyle' | 'hair' | 'eye' | 'eyebrow' | 'mouth' | 'top' | 'bottom' | 'shoe' | 'pattern' | 'accessory';
  value: T;
  options: CatalogOption<T>[];
  columns?: 1 | 2 | 3 | 4;
  accent?: string;
  onChange: (val: T) => void;
}

export function ThumbnailGridField<T extends string>({
  label,
  kind,
  value,
  options,
  columns = 3,
  accent,
  onChange,
}: ThumbnailGridFieldProps<T>) {
  const gridCols = columns === 1 ? 'grid-cols-1' : columns === 2 ? 'grid-cols-2' : columns === 4 ? 'grid-cols-4' : 'grid-cols-3';
  return (
    <div data-focus-label={label} className="space-y-1.5 py-1">
      <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">{label}</span>
      <div role="group" aria-label={label} className={`grid ${gridCols} gap-1.5`}>
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              aria-disabled={opt.disabled || undefined}
              disabled={opt.disabled}
              onClick={() => onChange(opt.id)}
              title={opt.disabled ? `${opt.description || opt.label} — indisponível no momento` : opt.description || opt.label}
              className={`relative flex flex-col items-center justify-center gap-1 p-1.5 rounded-lg border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f6858] ${
                opt.disabled
                  ? 'border-dashed border-[#D7DCE3] dark:border-[#303744] bg-[#F7F8FA] dark:bg-[#151920] text-[#94A3B8] dark:text-[#64748B] cursor-not-allowed opacity-70'
                  : active
                  ? 'border-[#0f6858] bg-[#e6f4f0] dark:bg-teal-950/70 text-[#0b5546] dark:text-[#5eead4]'
                  : 'border-[#E2E5EA] dark:border-[#272D38] bg-[#FAFBFD] dark:bg-[#181C23] text-[#475569] dark:text-[#CBD5E1] hover:border-[#B6C0CE] dark:hover:border-[#3D4657]'
              }`}
            >
              {active && !opt.disabled && (
                <span className="absolute top-1 right-1 inline-flex w-3.5 h-3.5 items-center justify-center rounded-full bg-[#0f6858] text-white">
                  <Check size={9} weight="bold" />
                </span>
              )}
              <ThumbnailIcon kind={kind} id={opt.id} accent={accent} />
              <span className="text-[10.5px] font-medium leading-tight line-clamp-1 w-full">
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
