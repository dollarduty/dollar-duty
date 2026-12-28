// YNAB 4's flag, in a column of its own as new YNAB draws it: each row's flag a 16px pennant in its colour, and a row
// with none its faint outline, so a flag reads at a glance and the place to set one is always in view. It opens a menu
// of No flag and the six flags, each with its number key (0 to 6), as new YNAB's. The colours are the phone's
// (ui/flags.ts).
import { type KeyboardEvent, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { FLAGS, flagLabel, type FlagNames, flagWords } from '../../engine/budget/model';
import { useView, useViewPart } from '../data/context';
import { FLAG_COLORS } from '../ui/flags';
import { Icon, Menu, Popover } from '../kit';
import { FlagNamesForm } from './FlagNamesForm';

const NONE = '__none__';
const EDIT = '__edit__';

/** Each flag's pennant in its colour, for the menus. */
const ICONS = Object.fromEntries(
  FLAGS.map((f) => [
    f,
    <Icon key={f} name="flag" size={16} className="dd-pennant" style={{ color: FLAG_COLORS[f] }} />,
  ]),
);

/**
 * The flags to pick from: No flag, then the six by name, then Edit flags…, as new YNAB's. A digit picks as the item's
 * key shows: 0 No flag, 1 to 6 the flags in order.
 */
export function FlagChoices({
  names,
  onPick,
  onEdit,
}: {
  names: FlagNames;
  onPick: (flag: string | null) => void;
  onEdit: () => void;
}) {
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
          ...FLAGS.map((f, i) => ({ name: f, text: flagLabel(f, names), icon: ICONS[f], key: String(i + 1) })),
          Menu.line,
          { name: EDIT, text: 'Edit flags…' },
        ]}
        onMenuSelect={(name) => (name === EDIT ? onEdit() : onPick(name === NONE ? null : name))}
      />
    </div>
  );
}

/** What a flag popover holds, for a row's flag and for the selected rows' (SelectionPopups.tsx): the flags, or their names to edit. */
export function FlagPicker({ onPick, onClose }: { onPick: (flag: string | null) => void; onClose: () => void }) {
  const { flagNames } = useView();
  const [editing, setEditing] = useState(false);
  return editing ? (
    <FlagNamesForm onClose={onClose} />
  ) : (
    <FlagChoices names={flagNames} onPick={onPick} onEdit={() => setEditing(true)} />
  );
}

const button = css({
  all: 'unset',
  cursor: 'pointer',
  display: 'inline-flex',
  padding: '3px 5px',
  borderRadius: 4,
  verticalAlign: 'middle',
  // A row with no flag: the outline in a tool's ink; a flag set has its own colour.
  '&[data-none]': { color: 'var(--d-tool)' },
  '&:hover': { backgroundColor: 'var(--d-hover)' },
  '&:focus-visible': { outline: '2px solid var(--d-focus)', outlineOffset: -1 },
});

export function FlagMenu({ flag, onFlag }: { flag: string | null; onFlag: (flag: string | null) => void }) {
  const { words } = useViewPart((view) => ({ words: flagWords(flag, view.flagNames) }));
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const color = flag ? FLAG_COLORS[flag] : undefined;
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
        <FlagPicker
          onClose={() => setOpen(false)}
          onPick={(f) => {
            setOpen(false);
            onFlag(f);
          }}
        />
      </Popover>
    </>
  );
}
