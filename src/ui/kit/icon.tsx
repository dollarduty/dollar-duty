// The app's field and tab icons, drawn as SF Symbols-like glyphs.
const ICONS: Record<string, string> = {
  payee:
    'M12 2a10 10 0 100 20 10 10 0 000-20zm-3.6 5.6h6.3l-1.5-1.5 1.1-1.1 3.4 3.4-3.4 3.4-1.1-1.1 1.5-1.5H8.4V7.6zm7.2 8.8H9.3l1.5 1.5-1.1 1.1-3.4-3.4 3.4-3.4 1.1 1.1-1.5 1.5h6.3v1.6z',
  category: 'M4 9h16v11H4zM6 6h12v1.6H6zM8 3h8v1.6H8zm1.5 9.5v2h5v-2z',
  account: 'M12 2L2 7v2h20V7L12 2zM4 11v7h3v-7H4zm6.5 0v7h3v-7h-3zm6.5 0v7h3v-7h-3zM2 20v2h20v-2H2z',
  date: 'M7 2h2v2h6V2h2v2h2a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2h2V2zM5 9v11h14V9H5zm6 4h4v4h-4v-4z',
  cleared:
    'M12 2a10 10 0 100 20 10 10 0 000-20zm0 2a8 8 0 110 16 8 8 0 010-16zm.2 3.5c-2.7 0-4.5 1.9-4.5 4.5s1.8 4.5 4.5 4.5c1.9 0 3.3-1 3.9-2.6l-1.7-.6c-.4 1-1.2 1.5-2.2 1.5-1.6 0-2.6-1.2-2.6-2.8s1-2.8 2.6-2.8c1 0 1.8.5 2.2 1.5l1.7-.6c-.6-1.6-2-2.6-3.9-2.6z',
  flag: 'M3 5h18l-4 5 4 5H3z',
  budget: 'M4 4h16a1 1 0 011 1v3H3V5a1 1 0 011-1zm-1 6h8v10H4a1 1 0 01-1-1v-9zm10 0h8v9a1 1 0 01-1 1h-7V10z',
  reports: 'M4 3h2v16h14v2H4V3zm5 8h3v6H9v-6zm5-5h3v11h-3V6z',
  transfer: 'M4 8h13.2l-3.6-3.6L15 3l6 6-6 6-1.4-1.4L17.2 10H4V8zm16 8H6.8l3.6 3.6L9 21l-6-6 6-6 1.4 1.4L6.8 14H20v2z',
  activity: 'M4 5h2v2H4V5zm4 0h12v2H8V5zm-4 6h2v2H4v-2zm4 0h12v2H8v-2zm-4 6h2v2H4v-2zm4 0h12v2H8v-2z',
  add: 'M12 2a10 10 0 100 20 10 10 0 000-20zm1 5v4h4v2h-4v4h-2v-4H7v-2h4V7h2z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z',
  memo: 'M4 3h16a1 1 0 011 1v11l-6 6H4a1 1 0 01-1-1V4a1 1 0 011-1zm10 12v5l5-5h-5z',
  check:
    'M9 3h2l-.5 5h4L15 3h2l-.5 5H20v2h-3.7l-.4 4H19v2h-3.3l-.5 5h-2l.5-5h-4l-.5 5h-2l.5-5H4v-2h3.9l.4-4H5V8h3.5L9 3zm1.3 7l-.4 4h4l.4-4h-4z',
};

/** A padlock: a reconciled transaction, in a register's cleared column, as the desktop draws it. */
export function LockGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path
        d="M6 10h12a1.5 1.5 0 011.5 1.5v8A1.5 1.5 0 0118 21H6a1.5 1.5 0 01-1.5-1.5v-8A1.5 1.5 0 016 10zM7.5 10V7a4.5 4.5 0 019 0v3h-2.2V7a2.3 2.3 0 00-4.6 0v3H7.5z"
        fill="currentColor"
      />
    </svg>
  );
}

export function Icon({ name, color }: { name: string; color?: string }) {
  const muted = name === 'cleared' || (name === 'flag' && !color);
  return (
    <svg
      className={`field-icon ${muted ? 'muted-icon' : ''}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={color ? { color } : undefined}
    >
      <path d={ICONS[name]} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
