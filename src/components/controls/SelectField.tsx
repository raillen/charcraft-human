import { useId } from 'react';

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (val: T) => void;
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: SelectFieldProps<T>) {
  const generatedId = useId();
  const id = `select-${generatedId}`;
  return (
    <div data-focus-label={label} className="flex items-center justify-between gap-2 py-1">
      <label htmlFor={id} className="text-[11.5px] font-medium text-[#475569] dark:text-[#CBD5E1] shrink-0">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-40 px-2 py-1 text-[11.5px] bg-[#F4F5F7] dark:bg-[#1E222A] border border-[#E2E5EA] dark:border-[#2C323F] rounded text-[#181A1F] dark:text-[#F1F3F5] focus:outline-none focus:border-[#0f6858]"
      >
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
