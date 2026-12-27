// YNAB 4's actions on the selected transactions (Register's transaction actions menu), on the toolbar once rows are
// checked: Approve and Reject, Mark as Cleared or Uncleared, Categorize As, a flag, Rename payee, Move to account,
// Make recurring, Move to scheduled transactions, and Delete. The common ones are buttons in view (Approve, Categorize,
// Flag, and Delete set apart at the end); More holds the rest, with the web register's Match, Duplicate, Memo… and Export N Transactions, each with its key. Each popup opens beside the button that asked for it. A row's right-click menu (openRowMenu, TransactionRow.tsx) is the same actions in the same order, More's in place, its popups opening where it did. Each change to several rows is one change, undone at once (record.ts
// `selection`); Delete and Reject go a row at a time, as they always have.
import { useEffect, useRef, useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import type { Transaction } from '../../engine/budget/model';
import { Button, Icon, Menu, Popover, Text } from '../kit';
import type { RegisterCommand } from '../model/register-keys';
import { registerKeys } from './register-keys';
import { type Popup, SelectionPopups } from './SelectionPopups';
import { useSelectionActions } from './use-selection-actions';

// A right-click on a row asks for the menu here: the bar is not there yet when nothing was selected, so the ask waits.
let asked: HTMLElement | null = null;
let hear: (() => void) | null = null;
let mark: HTMLElement | null = null;

/** Opens the selected rows' menu at a point on `row`. The mark there is what it hangs from, inside the register so a scroll closes it. */
export function openRowMenu(row: HTMLElement, x: number, y: number) {
  mark?.remove();
  mark = document.createElement('span');
  mark.style.cssText = `position:fixed;left:${x}px;top:${y}px`;
  row.firstElementChild?.append(mark);
  asked = mark;
  hear?.();
}

export function SelectionMenu({
  chosen,
  accountId,
  keep,
  onClear,
}: {
  chosen: Transaction[];
  accountId: string;
  keep: (c: Change) => boolean;
  onClear: () => void;
}) {
  const does = useSelectionActions(chosen, accountId, keep, onClear);
  const moreRef = useRef<HTMLButtonElement>(null);
  const categorizeRef = useRef<HTMLButtonElement>(null);
  const flagRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const [popup, setPopup] = useState<Popup>(null);

  // Where the right-click menu was asked for; null when the popups hang from the bar's buttons.
  const point = useRef<HTMLElement | null>(null);
  const from = (button: React.RefObject<HTMLButtonElement | null>) => (point.current ? point : button);
  const openFromBar = (next: Popup) => {
    point.current = null;
    setPopup(next);
  };
  useEffect(() => {
    const look = () => {
      if (!asked) return;
      point.current = asked;
      asked = null;
      setPopup('context');
    };
    look();
    hear = look;
    return () => {
      hear = null;
    };
  }, []);

  const close = () => setPopup(null);
  /** A menu's choice opens the next popup once the menu has closed. */
  const then = (next: Popup) => setTimeout(() => setPopup(next), 0);

  const buttonRefs: Record<string, React.RefObject<HTMLButtonElement | null>> = {
    categorize: categorizeRef,
    flag: flagRef,
  };

  const pick = (n: string) => {
    close();
    const asks = does.pick(n);
    if (asks) then(asks);
  };

  const onKey = useRef<(c: RegisterCommand) => boolean>(() => false);
  onKey.current = (c) => does.onKey(c, () => openFromBar('delete'));
  useEffect(() => registerKeys((c) => onKey.current(c)), []);

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of toolbar buttons, not form fields */}
      <div className="dd-selection" role="group" aria-label={`Actions for ${chosen.length} selected`}>
        <Text className="dd-selection-count">{chosen.length} selected</Text>
        {does.actions.map((a) => (
          <Button
            key={a.name}
            ref={buttonRefs[a.name]}
            variant="bare"
            className="dd-tool"
            isDisabled={'disabled' in a && a.disabled}
            onPress={() => (a.name === 'approve' ? does.pick('approve') : openFromBar(a.name as Popup))}
          >
            {a.text}
          </Button>
        ))}
        <Button
          ref={moreRef}
          variant="bare"
          className="dd-tool"
          onPress={() => openFromBar('menu')}
          aria-label="More actions"
        >
          More <Icon name="caret" size={8} />
        </Button>
        <Button
          ref={deleteRef}
          variant="bare"
          className="dd-tool dd-selection-delete"
          onPress={() => openFromBar('delete')}
        >
          <Icon name="trash" size={16} /> {does.deletion.text}
        </Button>
      </div>
      <Popover
        triggerRef={point}
        isOpen={popup === 'context'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        <Menu
          label={`Actions for ${chosen.length} selected`}
          items={[...does.actions, Menu.line, ...does.items, Menu.line, does.deletion]}
          onMenuSelect={pick}
        />
      </Popover>
      <Popover
        triggerRef={from(moreRef)}
        isOpen={popup === 'menu'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        <Menu label="More actions" items={does.items} onMenuSelect={pick} />
      </Popover>
      <SelectionPopups
        popup={popup}
        close={close}
        then={then}
        chosen={chosen}
        does={does}
        keep={keep}
        anchors={{ categorize: from(categorizeRef), flag: from(flagRef), remove: from(deleteRef), more: from(moreRef) }}
      />
    </>
  );
}
