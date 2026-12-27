// The search field at the top of a list: a register's transactions, Edit Payees' payees.
export function SearchBox({
  value,
  label,
  onInput,
  onFocus,
  onBlur,
}: {
  value: string;
  label: string;
  onInput: (v: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a form, so the keyboard's Search key submits it
    <form
      className="ios-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <path d="M15.5 15.5L20 20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        enterKeyHint="search"
        value={value}
        placeholder={label}
        aria-label={label}
        onInput={(e) => onInput(e.currentTarget.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        autoComplete="off"
        autoCorrect="off"
      />
    </form>
  );
}
