// A search over the list under it: the kit's field with a magnifier. Escape steps back one thing at a time, as every
// search here does: first what is typed, then the dialog it is in.
import { Icon } from './icons';

export function SearchField({
  label,
  placeholder = label,
  value,
  onChange,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="k-search">
      <Icon name="search" size={14} />
      <input
        type="search"
        className="k-field"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !value) return;
          e.preventDefault();
          e.stopPropagation();
          onChange('');
        }}
      />
    </div>
  );
}
