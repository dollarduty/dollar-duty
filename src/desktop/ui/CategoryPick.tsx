// The Move and Cover forms' category choice, as YNAB's dropdown draws it: a button showing the choice, and under it a
// list of the categories by group, each with what it holds this month on the right, green above zero, red below, faded at
// zero. Arrow keys move, typing a name's first letters jumps to it, Enter or a click picks (react-aria's Select).
// The list opens under its field, as tall as the room there allows, and as wide as the field, so it stays over the card
// it was opened from: flipped above, it covered the card's own amount (and the Ready to Assign sums), and at 300px it
// ran over the inspector.
import { useRef, useState } from 'react';
import {
  Button,
  Header,
  Label,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Select,
  SelectValue,
} from 'react-aria-components';
import { balanceKind } from '../../engine/budget/model';
import { useView } from '../data/context';
import { Icon } from '../kit/icons';
import { Popover } from '../kit/Popover';

/** The list's tallest. */
export const LIST_MOST = 420;
/** Below this much room under the field (a few rows), the list opens above it instead. */
export const LIST_LEAST = 200;

/** Whether the list may flip above its field: only when the room under it can't show a few rows. */
export const listFlips = (roomBelow: number) => roomBelow < LIST_LEAST;

export type PickChoice = { id: string; name: string; group?: string; amount?: number; disabled?: boolean };

/** A choice's name, then its amount, isolated so a right-to-left page keeps the minus sign beside the figure. */
function Row({ name, amount }: { name: string; amount?: number }) {
  const { currency } = useView();
  const tone = amount === undefined ? 'zero' : balanceKind(currency, amount);
  return (
    <>
      <span className="dd-catpick-name">{name}</span>
      {amount !== undefined && (
        <bdi className="dd-catpick-amount" data-tone={tone}>
          {currency.format(tone === 'zero' ? 0 : amount)}
        </bdi>
      )}
    </>
  );
}

export function CategoryPick({
  label,
  value,
  onChange,
  choices,
  placeholder = 'Choose a category',
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  /** In list order; a choice with no group comes before the groups (Available to Budget). */
  choices: PickChoice[];
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const loose = choices.filter((c) => c.group === undefined);
  const groups = [...new Set(choices.flatMap((c) => (c.group === undefined ? [] : [c.group])))];
  const chosen = choices.find((c) => c.id === value);
  const button = useRef<HTMLButtonElement>(null);
  const [flips, setFlips] = useState(false);
  const item = (c: PickChoice) => (
    <ListBoxItem
      key={c.id}
      id={c.id}
      textValue={c.name}
      isDisabled={c.disabled}
      className="k-menu-item dd-catpick-item"
    >
      <Row name={c.name} amount={c.amount} />
    </ListBoxItem>
  );
  return (
    <Select
      selectedKey={value === '' ? null : value}
      onSelectionChange={(k) => k !== null && onChange(String(k))}
      onOpenChange={(open) => {
        const box = button.current?.getBoundingClientRect();
        if (open && box) setFlips(listFlips(window.innerHeight - box.bottom));
      }}
      disabledKeys={choices.filter((c) => c.disabled).map((c) => c.id)}
      placeholder={placeholder}
      autoFocus={autoFocus}
      className="k-select dd-catpick"
      style={{ display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--d-text-2)' }}
    >
      <Label>{label}</Label>
      <Button ref={button} className="k-field dd-catpick-button">
        <SelectValue className="dd-catpick-value">
          {() =>
            chosen ? (
              <Row name={chosen.name} amount={chosen.amount} />
            ) : (
              <span className="dd-catpick-name dd-catpick-placeholder">{placeholder}</span>
            )
          }
        </SelectValue>
        <Icon name="caret" size={10} />
      </Button>
      <Popover className="dd-catpick-popover" placement="bottom start" shouldFlip={flips} maxHeight={LIST_MOST}>
        <ListBox className="k-menu" aria-label={label}>
          {loose.map(item)}
          {groups.map((g) => (
            <ListBoxSection key={g} id={`group:${g}`} className="dd-catpick-section">
              <Header className="k-menu-heading dd-catpick-heading">{g}</Header>
              {choices.filter((c) => c.group === g).map(item)}
            </ListBoxSection>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
}
