// The end of the register's toolbar: Reconcile, and the menu with the account's own actions and the register's columns.
import { useRef, useState } from 'react';
import type { Account } from '../../engine/budget/model';
import type { Change } from '../../engine/budget/changes';
import { BANK_WORDS } from '../../engine/bank';
import { reconcileChange, type Statement } from '../../engine/edit';
import { navigate } from '../ui/router';
import { Button, Icon, Menu, Popover } from '../kit';
import { EditAccount } from './AccountDialogs';
import { AdjustBalance, ReconcileMenu } from './Reconcile';
import { CHOOSABLE, type useRegisterColumns } from './columns';
import type { useImport } from './use-import';

interface MenuProps {
  account: Account | null | undefined;
  columns: ReturnType<typeof useRegisterColumns>;
  /** A search lists the reconciled transactions whatever the setting. */
  searching: boolean;
  importing: ReturnType<typeof useImport>;
  keep: (change: Change) => boolean;
  onReconcile: (statement: Statement) => void;
  keepReconcile: (change: Change | null) => void;
}

export function RegisterMenu({
  account,
  columns: [settings, setSettings, everyRegister],
  searching,
  importing,
  keep,
  onReconcile,
  keepReconcile,
}: MenuProps) {
  const all = !account;
  const lock = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [popup, setPopup] = useState<'reconcile' | 'menu' | 'adjust' | 'edit' | null>(null);
  return (
    <>
      {account && !account.hidden && (
        <Button ref={lock} variant="bare" className="dd-tool" onPress={() => setPopup('reconcile')}>
          <Icon name="lock" size={16} /> Reconcile
        </Button>
      )}
      <Button
        ref={more}
        variant="bare"
        className="dd-tool"
        aria-label={account ? 'Account menu' : 'Register menu'}
        style={{ marginRight: 6 }}
        onPress={() => setPopup('menu')}
      >
        <Icon name="more" size={16} />
      </Button>
      <Popover
        triggerRef={more}
        isOpen={popup === 'menu'}
        onOpenChange={(o) => !o && setPopup(null)}
        placement="bottom end"
      >
        <Menu
          items={[
            ...((account && !account.hidden
              ? [{ name: 'reconcile', text: 'Reconcile' }, { name: 'adjust', text: 'Adjust balance' }, Menu.line]
              : []) as Parameters<typeof Menu>[0]['items']),
            ...((account
              ? [
                  { name: 'edit', text: 'Edit account' },
                  { name: 'close', text: account.hidden ? 'Reopen account' : 'Close account' },
                  Menu.line,
                ]
              : []) as Parameters<typeof Menu>[0]['items']),
            // Desktop's columns menu: the columns that can be turned off, then "apply to all".
            ...((!account?.hidden
              ? [
                  { name: 'import', text: 'Import transactions…' },
                  { name: 'bank', text: BANK_WORDS.pullMenu, disabled: importing.pulling },
                  Menu.line,
                ]
              : []) as Parameters<typeof Menu>[0]['items']),
            { type: Menu.label, name: 'columns', text: 'Columns' },
            ...CHOOSABLE.filter((c) => !(all && c.accountOnly)).map((c) => ({
              name: c.key,
              text: `${settings[c.key] ? 'Hide' : 'Show'} ${c.name} column`,
            })),
            { name: 'every', text: 'Use these columns in every account' },
            Menu.line,
            {
              name: 'reconciled',
              text: settings.reconciled ? 'Hide reconciled transactions' : 'Show reconciled transactions',
              disabled: searching,
            },
          ]}
          onMenuSelect={(n) => {
            const column = CHOOSABLE.find((c) => c.key === n);
            if (column || n === 'reconciled') {
              setPopup(null);
              const key = column ? column.key : 'reconciled';
              setSettings({ ...settings, [key]: !settings[key] });
            } else if (n === 'import') {
              setPopup(null);
              importing.pickFiles();
            } else if (n === 'bank') {
              setPopup(null);
              void importing.pullBank();
            } else if (n === 'every') {
              setPopup(null);
              everyRegister();
            } else if (n === 'close' && account) {
              setPopup(null);
              keep({ editAccount: account.id, set: { hidden: !account.hidden } });
            } else setTimeout(() => setPopup(n as 'reconcile' | 'adjust' | 'edit'), 0);
          }}
        />
      </Popover>
      {account && (
        <>
          {popup === 'reconcile' && (
            <ReconcileMenu
              account={account}
              triggerRef={lock}
              onReconcile={(s) => {
                onReconcile(s);
                setPopup(null);
              }}
              onFinish={(s) => {
                setPopup(null);
                keepReconcile(reconcileChange(account.id, s.date, s.balance, false));
              }}
              onClose={() => setPopup(null)}
            />
          )}
          {popup === 'edit' && (
            <EditAccount
              account={account}
              onClose={() => setPopup(null)}
              onDeleted={() => {
                navigate({ page: 'accounts', accountId: 'all' });
              }}
            />
          )}
          {popup === 'adjust' && (
            <AdjustBalance
              account={account}
              triggerRef={more}
              onAdjust={(c) => {
                keep(c);
                setPopup(null);
              }}
              onClose={() => setPopup(null)}
            />
          )}
        </>
      )}
    </>
  );
}
