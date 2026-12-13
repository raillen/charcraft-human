
interface SegmentedFieldProps<T extends string> {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (val: T) => void;
}

export function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedFieldProps<T>) {
  return (
    <div data-focus-label={label} className="space-y-1.5 py-1">
      <span className="block text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1]">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="flex p-0.5 rounded bg-[#F1F3F6] dark:bg-[#1C2028] border border-[#E2E5EA] dark:border-[#2A303C]"
      >
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.id)}
              className={`flex-1 px-2 py-1 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap truncate ${
                active
                  ? 'bg-white dark:bg-teal-950/70 text-[#0f6858] dark:text-teal-300 shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                  : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#181A1F] dark:hover:text-[#F1F3F5]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
