// YNAB 4's flag, in a column of its own as new YNAB draws it: each row's flag a 16px pennant in its colour, and a row
// with none its faint outline, so a flag reads at a glance and the place to set one is always in view. It opens a menu
// of No flag and the six flags, each with its number key (0 to 6), as new YNAB's. The colours are the phone's
// (ui/flags.ts).
import { type KeyboardEvent, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { FLAGS } from '../../engine/budget/model';
import { FLAG_COLORS } from '../ui/flags';
import { Icon, Menu, Popover } from '../kit';

const NONE = '__none__';

/** Each flag's pennant in its colour, for the menus. */
const ICONS = Object.fromEntries(
  FLAGS.map((f) => [
    f,
    <Icon key={f} name="flag" size={16} className="dd-pennant" style={{ color: FLAG_COLORS[f] }} />,
  ]),
);

/**
 * The flags to pick from, for a row's flag and for the selected rows' (SelectionMenu.tsx): No flag, then the six. A
 * digit picks as the item's key shows: 0 No flag, 1 to 6 the flags in order.
 */
export function FlagChoices({ onPick }: { onPick: (flag: string | null) => void }) {
  const digits = (e: KeyboardEvent) => {
    const n = e.metaKey || e.ctrlKey || e.altKey ? -1 : '0123456'.indexOf(e.key);
    if (n < 0 || e.key.length !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    onPick(n === 0 ? null : FLAGS[n - 1]);
  };
  return (
    <div onKeyDownCapture={digits}>
      <Menu
        label="Flag"
        items={[
          {
            name: NONE,
            text: 'No flag',
            icon: <Icon name="flag-outline" size={16} className="dd-pennant" style={{ color: 'var(--d-muted)' }} />,
            key: '0',
          },
          Menu.line,
          ...FLAGS.map((f, i) => ({ name: f, text: f, icon: ICONS[f], key: String(i + 1) })),
        ]}
        onMenuSelect={(name) => onPick(name === NONE ? null : name)}
      />
    </div>
  );
}

const button = css({
  all: 'unset',
  cursor: 'pointer',
  display: 'inline-flex',
  padding: '3px 5px',
  borderRadius: 4,
  verticalAlign: 'middle',
  // A row with no flag: the outline in the accent, as every command is; a flag set has its own colour.
  '&[data-none]': { color: 'var(--d-accent)' },
  '&:hover': { backgroundColor: 'var(--d-hover)' },
  '&:focus-visible': { outline: '2px solid var(--d-focus)', outlineOffset: -1 },
});

export function FlagMenu({ flag, onFlag }: { flag: string | null; onFlag: (flag: string | null) => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const color = flag ? FLAG_COLORS[flag] : undefined;
  const words = flag ? `${flag} flag` : 'No flag';
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={words}
        title={words}
        aria-haspopup="menu"
        aria-expanded={open}
        data-none={color ? undefined : ''}
        onClick={() => setOpen(true)}
        className={button}
        style={color ? { color } : undefined}
      >
        <Icon name={color ? 'flag' : 'flag-outline'} size={16} className="dd-pennant" />
      </button>
      <Popover triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom start">
        <FlagChoices
          onPick={(f) => {
            setOpen(false);
            onFlag(f);
          }}
        />
      </Popover>
    </>
  );
}
