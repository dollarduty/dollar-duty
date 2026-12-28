// What the selected transactions' actions ask: which category, flag, account, memo or name, and whether to delete.
import { type RefObject, useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import type { Transaction } from '../../engine/budget/model';
import { RECONCILED_MOVE } from '../../engine/words/receipt';
import { useView } from '../data/context';
import { Confirm, Menu, type MenuItemData, Popover, Text } from '../kit';
import { FlagPicker } from './FlagMenu';
import { MemoForm, RenameForm } from './SelectionForms';
import type { Asks, SelectionActions } from './use-selection-actions';

const NONE = '__none__';

export type Popup = Asks | 'context' | 'menu' | 'combine' | 'reconciled' | null;
type Anchor = RefObject<HTMLElement | null>;

interface PopupsProps {
  popup: Popup;
  close: () => void;
  /** Opens the next popup once this one has closed. */
  then: (next: Popup) => void;
  chosen: Transaction[];
  does: SelectionActions;
  keep: (change: Change) => boolean;
  /** What each hangs from: the button that asked for it, or the spot right-clicked. */
  anchors: { categorize: Anchor; flag: Anchor; remove: Anchor; more: Anchor };
}

export function SelectionPopups({ popup, close, then, chosen, does, keep, anchors }: PopupsProps) {
  const view = useView();
  const { payee, categorizable, kept, targets, moveTo, rejects } = does;
  const [combine, setCombine] = useState<{ change: Change; name: string } | null>(null);
  /** The account a reconciled transaction is to move to, while that is asked about. */
  const [target, setTarget] = useState<string | null>(null);
  const categories: MenuItemData<string>[] = [];
  let group = '';
  for (const c of view.categories) {
    if (c.group !== group) categories.push({ type: Menu.label, name: `group:${c.group}`, text: c.group });
    group = c.group;
    categories.push({ name: c.id, text: c.name });
  }
  categories.push(Menu.line, { name: NONE, text: 'No category' });

  const remove = (list: Transaction[]) => {
    does.remove(list);
    close();
  };
  return (
    <>
      <Popover
        triggerRef={anchors.categorize}
        isOpen={popup === 'categorize'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        {kept > 0 && (
          <Text
            style={{
              display: 'block',
              padding: '8px 12px 0',
              maxWidth: 260,
              color: 'var(--d-text-2)',
              fontSize: 'var(--fs-caption)',
            }}
          >
            {kept === 1
              ? '1 split or transfer keeps its category.'
              : `${kept} splits or transfers keep their categories.`}
          </Text>
        )}
        <Menu
          label="Categorize As"
          items={categories}
          onMenuSelect={(n) => {
            close();
            keep({ selection: categorizable.map((t) => t.id), set: { categoryId: n === NONE ? null : n } });
          }}
        />
      </Popover>
      <Popover
        triggerRef={anchors.flag}
        isOpen={popup === 'flag'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        <FlagPicker
          onClose={close}
          onPick={(f) => {
            close();
            does.mark({ flag: f });
          }}
        />
      </Popover>
      <Popover
        triggerRef={anchors.more}
        isOpen={popup === 'account'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        <Menu
          label="Move to account"
          items={targets}
          onMenuSelect={(n) => {
            close();
            // One reconciled one is asked about first; more than one, the budget refuses.
            if (chosen.filter((t) => t.reconciled).length === 1) {
              setTarget(n);
              then('reconciled');
            } else moveTo(n);
          }}
        />
      </Popover>
      {popup === 'reconciled' && target && (
        <Confirm
          triggerRef={anchors.more}
          message={RECONCILED_MOVE}
          okText="Move it"
          onConfirm={() => {
            close();
            moveTo(target);
          }}
          onCancel={close}
        />
      )}
      <Popover
        modal
        triggerRef={anchors.more}
        isOpen={popup === 'memo'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        <MemoForm
          chosen={chosen}
          onSave={(memo) => {
            does.mark({ memo });
            close();
          }}
          onClose={close}
        />
      </Popover>
      <Popover
        modal
        triggerRef={anchors.more}
        isOpen={popup === 'rename'}
        onOpenChange={(o) => !o && close()}
        placement="bottom start"
      >
        {payee && (
          <RenameForm
            payee={payee}
            allPayees={does.allPayees}
            onRename={(change) => {
              keep(change);
              close();
            }}
            onCombine={(change, name) => {
              setCombine({ change, name });
              then('combine');
              close();
            }}
            onClose={close}
          />
        )}
      </Popover>
      {popup === 'combine' && combine && payee && (
        <Confirm
          triggerRef={anchors.more}
          message={`Combine “${payee.name}” into “${combine.name}”? Its transactions, entered and scheduled, move to “${combine.name}”, and “${payee.name}” is removed. This can’t be undone.`}
          okText="Combine"
          onConfirm={() => {
            keep(combine.change);
            setCombine(null);
            close();
          }}
          onCancel={() => {
            setCombine(null);
            close();
          }}
        />
      )}
      {popup === 'delete' && (
        <Confirm
          triggerRef={anchors.remove}
          message={`Delete ${chosen.length} transaction${chosen.length === 1 ? '' : 's'}?`}
          onConfirm={() => remove(chosen)}
          onCancel={close}
        />
      )}
      {popup === 'reject' && (
        <Confirm
          triggerRef={anchors.more}
          message={`Reject ${rejects.length} transaction${rejects.length === 1 ? '' : 's'}? Rejecting deletes them.`}
          okText="Reject"
          onConfirm={() => remove(rejects)}
          onCancel={close}
        />
      )}
    </>
  );
}
