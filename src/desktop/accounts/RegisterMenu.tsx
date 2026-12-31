// The end of the register's toolbar: Reconcile, Import, View (the dates, columns, transactions and filters shown), and the account's menu.
import { useRef, useState } from 'react';
import type { Account } from '../../engine/budget/model';
import type { Change } from '../../engine/budget/changes';
import { BANK_WORDS } from '../../engine/bank';
import { reconcileChange, type Statement } from '../../engine/edit';
import { useOpenBudget, useView } from '../data/context';
import { monthOptions, quickDates } from '../model/months';
import { navigate } from '../ui/router';
import { Button, Chips, Icon, Menu, Popover, PopoverDialog, Select, Stack, Text } from '../kit';
import { EditAccount } from './AccountDialogs';
import { ViewFilters } from './FilterBar';
import { ReconcileMenu } from './Reconcile';
import { CHOOSABLE, type useRegisterColumns } from './columns';
import type { useImport } from './use-import';
import type { RegisterFilter } from './use-register-filter';

interface MenuProps {
  account: Account | null | undefined;
  filter: RegisterFilter;
  columns: ReturnType<typeof useRegisterColumns>;
  /** A search lists the reconciled transactions whatever the setting. */
  searching: boolean;
  importing: ReturnType<typeof useImport>;
  onReconcile: (statement: Statement) => void;
  keepReconcile: (change: Change | null) => void;
}

/** The View panel's dates: the quick choices, or any first and last month, each shown at once. */
function ViewDates({ accountId, filter }: { accountId: string; filter: RegisterFilter }) {
  const { currency, today } = useView();
  const bounds = useOpenBudget().registerMonths(accountId);
  const range = filter.months ?? bounds;
  const { presets, chosen } = quickDates(bounds, filter.months, today);
  const options = monthOptions(bounds, range, currency.dates);
  return (
    <>
      <Text className="dd-view-label">Dates</Text>
      <div className="dd-preset-chips">
        <Chips
          label="Dates"
          options={presets.map((p) => ({ id: p.label, label: p.label }))}
          value={chosen}
          onChange={(label) => {
            const p = presets.find((x) => x.label === label);
            if (p) filter.setMonths(label === 'All Dates' ? null : { from: p.from, to: p.to });
          }}
        />
      </div>
      <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text>From</Text>
        <Select
          aria-label="From"
          options={options}
          value={range.from}
          onChange={(from) => filter.setMonths({ from, to: range.to < from ? from : range.to })}
          style={{ flex: 1 }}
        />
        <Text>To</Text>
        <Select
          aria-label="To"
          options={options}
          value={range.to}
          onChange={(to) => filter.setMonths({ from: range.from > to ? to : range.from, to })}
          style={{ flex: 1 }}
        />
      </Stack>
    </>
  );
}

export function RegisterMenu({
  account,
  filter,
  columns: [settings, setSettings, everyRegister],
  searching,
  importing,
  onReconcile,
  keepReconcile,
}: MenuProps) {
  const all = !account;
  const lock = useRef<HTMLButtonElement>(null);
  const bring = useRef<HTMLButtonElement>(null);
  const look = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [popup, setPopup] = useState<'reconcile' | 'import' | 'view' | 'menu' | 'edit' | null>(null);
  // The date filter's chip opens the View panel too.
  const viewing = popup === 'view' || filter.dateOpen;
  const closeView = () => {
    setPopup(null);
    filter.setDateOpen(false);
  };
  return (
    <>
      {account && !account.hidden && (
        <Button ref={lock} variant="bare" className="dd-tool" onPress={() => setPopup('reconcile')}>
          <Icon name="lock" size={16} /> Reconcile
        </Button>
      )}
      {!account?.hidden && (
        <>
          <Button
            ref={bring}
            variant="bare"
            className="dd-tool"
            aria-haspopup="menu"
            aria-expanded={popup === 'import'}
            onPress={() => setPopup('import')}
          >
            <Icon name="arrow-down" size={16} /> Import <Icon name="caret" size={8} />
          </Button>
          <Popover
            triggerRef={bring}
            isOpen={popup === 'import'}
            onOpenChange={(o) => !o && setPopup(null)}
            placement="bottom end"
          >
            <Menu
              items={[
                { name: 'import', text: 'Import transactions…' },
                { name: 'bank', text: BANK_WORDS.pullMenu, disabled: importing.pulling },
              ]}
              onMenuSelect={(n) => {
                setPopup(null);
                if (n === 'import') importing.pickFiles();
                else void importing.pullBank();
              }}
            />
          </Popover>
        </>
      )}
      <Button
        ref={look}
        variant="bare"
        className="dd-tool"
        aria-haspopup="dialog"
        aria-expanded={viewing}
        style={{ marginInlineEnd: account ? undefined : 6 }}
        onPress={() => setPopup('view')}
      >
        <Icon name="eye" size={16} /> View <Icon name="caret" size={8} />
      </Button>
      <Popover
        triggerRef={look}
        isOpen={viewing}
        onOpenChange={(o) => !o && closeView()}
        placement="bottom end"
        style={{ padding: 14, width: 480 }}
      >
        <PopoverDialog aria-label="View" style={{ outline: 'none' }}>
          <Stack style={{ gap: 10, flexShrink: 0 }}>
            <ViewDates accountId={account?.id ?? 'all'} filter={filter} />
            <Text className="dd-view-label" style={{ marginTop: 6 }}>
              Columns
            </Text>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {CHOOSABLE.filter((c) => !(all && c.accountOnly)).map((c) => (
                <label key={c.key} className="dd-view-check">
                  <input
                    type="checkbox"
                    checked={settings[c.key]}
                    onChange={(e) => setSettings({ ...settings, [c.key]: e.currentTarget.checked })}
                  />
                  {c.name}
                </label>
              ))}
            </div>
            <Button
              style={{ alignSelf: 'flex-start' }}
              onPress={() => {
                closeView();
                everyRegister();
              }}
            >
              Use these columns in every account
            </Button>
            <Text className="dd-view-label" style={{ marginTop: 6 }}>
              Transactions
            </Text>
            <label
              className="dd-view-check"
              title={searching ? 'A search or date range always includes reconciled transactions' : undefined}
            >
              <input
                type="checkbox"
                checked={searching || settings.reconciled}
                disabled={searching}
                onChange={(e) => setSettings({ ...settings, reconciled: e.currentTarget.checked })}
              />
              Show reconciled transactions
            </label>
            <ViewFilters accountId={account?.id ?? 'all'} isOn={filter.isOn} onTerm={filter.toggle} />
          </Stack>
        </PopoverDialog>
      </Popover>
      {account && (
        <>
          <Button
            ref={more}
            variant="bare"
            className="dd-tool"
            aria-label="Account menu"
            style={{ marginInlineEnd: 6 }}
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
              items={[{ name: 'edit', text: 'Edit account' }]}
              onMenuSelect={() => setTimeout(() => setPopup('edit'), 0)}
            />
          </Popover>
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
        </>
      )}
    </>
  );
}
