// Actual's Payees page (payees/ManagePayees, PayeeTable) on desktop's payees: a filter, then each payee's name (typed
// into in place; another payee's name combines the two, after asking, as desktop's renamePayee does), the category
// autofill fills in and how (last used, always the same, or never: engine/budget/model/payee-modes.ts), and its rename rules (Actual's rules button, opening desktop's Payee Settings). Hidden payees show
// on request. Each change is the engine's PayeeChange.
import { useRef, useState } from 'react';
import { type Categorization, type Payee, PAYEE_MODE_WORDS, type PayeeMode } from '../../engine/budget/model';
import type { Change } from '../../engine/budget/changes';
import { useChange, useOpenBudget, useView } from '../data/context';
import { renameOf } from '../../engine/edit';
import { CategoryCell, TextCell } from '../ui/cell-editors';
import { table } from '../ui/page-table';
import { useTableSort } from '../ui/table-sort';
import { PayeeRules } from './PayeeRules';
import { failureWords } from '../model/sync-note';
import { Button, Confirm, Icon, Menu, nextSort, Popover, type Sort, SortHead, sortRows, Stack, Text } from '../kit';
import { SearchBox } from '../ui/SearchBox';

const NATURAL: Sort = { key: 'name', dir: 'asc' };

export function PayeesPage() {
  const view = useView();
  const [filter, setFilter] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [rules, setRules] = useState<string | null>(null);
  const [sort, setSort] = useTableSort('payees');
  const [problem, setProblem] = useState('');
  const q = filter.trim().toLowerCase();
  const filtered = [
    ...view.payees.map((p) => ({ p, hidden: false })),
    ...(showHidden ? view.hiddenPayees.map((p) => ({ p, hidden: true })) : []),
  ].filter(({ p }) => !q || p.name.toLowerCase().includes(q));
  const all = [...view.payees, ...view.hiddenPayees];
  const categoryOf = (p: Payee) => view.categories.find((c) => c.id === p.autoFillCategoryId)?.name ?? '';
  const list = sortRows(filtered, sort, {
    name: ({ p }) => p.name,
    category: ({ p }) => categoryOf(p),
    rules: ({ p }) => p.rules.length,
  });
  const by = (k: string) => setSort(nextSort(sort, k, NATURAL));
  const open = rules ? all.find((p) => p.id === rules) : undefined;
  return (
    <Stack style={{ flex: 1, overflow: 'hidden' }}>
      {/* The sidebar and the window's title already name the page: the name is for screen readers. */}
      <h1 className="dd-visually-hidden">Payees</h1>
      <Stack className="dd-page-tools" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <label
          style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--d-text-2)', whiteSpace: 'nowrap' }}
        >
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show hidden
          payees
        </label>
        <Stack style={{ flex: 1 }}>
          {problem && (
            <Text role="alert" style={{ color: 'var(--d-warn-fg)' }}>
              {problem}
            </Text>
          )}
        </Stack>
        <SearchBox
          register="all"
          query={filter}
          onQuery={setFilter}
          label="Filter payees"
          placeholder="Filter payees…"
          suggest={false}
          width={250}
        />
      </Stack>
      {/* The table meets the page's edges, as the register's does; its scrollbar sits inside it, so the title bar does not move for it. */}
      <Stack className="dd-page-table" data-scrollbar-in-padding="" style={{ flex: 1, overflow: 'auto' }}>
        <table className={`${table} dd-payees-table`}>
          <thead>
            <tr>
              <SortHead id="name" sort={sort} natural={NATURAL} onSort={by}>
                Name
              </SortHead>
              <SortHead id="category" sort={sort} natural={NATURAL} onSort={by} style={{ width: '28%' }}>
                Category
              </SortHead>
              <SortHead id="rules" sort={sort} natural={NATURAL} onSort={by} style={{ width: 170 }}>
                Rules
              </SortHead>
              <th style={{ width: 'calc(40px + var(--dd-edge, 0px))' }}>
                <span className="dd-visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map(({ p, hidden }) => (
              <PayeeRow
                key={p.id}
                payee={p}
                hidden={hidden}
                all={all}
                onRules={() => setRules(p.id)}
                onProblem={setProblem}
              />
            ))}
          </tbody>
        </table>
        {list.length === 0 && (
          <div className="dd-empty">
            {q ? (
              <>
                <p>No payees match.</p>
                <p className="why">
                  No {showHidden ? '' : 'shown '}payee’s name has “{filter.trim()}” in it
                  {!showHidden && view.hiddenPayees.length > 0 ? '; hidden payees are not searched' : ''}.
                </p>
                <Button onPress={() => setFilter('')}>Clear the filter</Button>
              </>
            ) : !showHidden && view.hiddenPayees.length > 0 ? (
              <>
                <p>Every payee is hidden.</p>
                <p className="why">Show them to rename, combine or unhide them.</p>
                <Button onPress={() => setShowHidden(true)}>Show hidden payees</Button>
              </>
            ) : (
              <>
                <p>No payees yet.</p>
                <p className="why">
                  A payee is added the first time a transaction names it, and listed here to rename, combine or give a
                  category to fill in.
                </p>
              </>
            )}
          </div>
        )}
      </Stack>
      {open && <PayeeRules payee={open} all={all} onClose={() => setRules(null)} />}
    </Stack>
  );
}

function PayeeRow({
  payee,
  hidden,
  all,
  onRules,
  onProblem,
}: {
  payee: Payee;
  hidden: boolean;
  all: Payee[];
  onRules: () => void;
  onProblem: (words: string) => void;
}) {
  const view = useView();
  const change = useChange();
  const open = useOpenBudget();
  const [editing, setEditing] = useState<'name' | 'category' | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [combine, setCombine] = useState<{ change: Change; into: Payee; at: HTMLElement } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const category = view.categories.find((c) => c.id === payee.autoFillCategoryId)?.name ?? '';
  const mode = payee.categorization ?? 'history';
  // "Always the same" chosen before the payee has a category: the one picked next is it.
  const [always, setAlways] = useState(false);
  const setMode = async (to: PayeeMode | null) => {
    onProblem('');
    try {
      await open.setPayeeMode(payee.id, to);
    } catch (e) {
      onProblem(failureWords(e));
    }
  };
  const chooseMode = (to: Categorization) => {
    if (to === mode) return;
    if (to === 'history') void setMode(null);
    else if (to === 'none') void setMode({ mode: 'none' });
    else if (category && payee.autoFillCategoryId)
      void setMode({ mode: 'fixed', categoryId: payee.autoFillCategoryId });
    else {
      setAlways(true);
      setEditing('category');
    }
  };
  /** A category picked for a payee that always uses one, or never did, is the one always used; otherwise it is as if last used. */
  const pickCategory = (id: string | null) => {
    setEditing(null);
    setAlways(false);
    if (id === payee.autoFillCategoryId && !always) return;
    if (id && (always || mode !== 'history')) return void setMode({ mode: 'fixed', categoryId: id });
    if (mode === 'fixed') void setMode(null);
    if (mode !== 'none') change({ payeeCategory: payee.id, categoryId: id });
  };
  let nameCell: HTMLTableCellElement | null = null;
  const editable = (field: 'name' | 'category') => ({
    tabIndex: editing === field ? undefined : 0,
    className: editing === field ? 'edit' : undefined,
    onClick: () => editing !== field && setEditing(field),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (editing !== field && (e.key === 'Enter' || e.key === 'F2')) {
        e.preventDefault();
        setEditing(field);
      }
    },
  });
  return (
    <tr style={hidden ? { opacity: 0.6, fontStyle: 'italic' } : undefined}>
      <td
        ref={(r) => {
          nameCell = r;
        }}
        {...editable('name')}
      >
        {editing === 'name' ? (
          <TextCell
            label="Payee name"
            initial={payee.name}
            invalid={invalid}
            onCommit={(text) => {
              const r = renameOf(payee, text, all);
              if (r && 'problem' in r) {
                setInvalid(true);
                return false;
              }
              setInvalid(false);
              setEditing(null);
              if (r?.into && nameCell) setCombine({ change: r.change, into: r.into, at: nameCell });
              else if (r) change(r.change);
              return true;
            }}
            onCancel={() => {
              setInvalid(false);
              setEditing(null);
            }}
          />
        ) : (
          payee.name
        )}
      </td>
      <td {...editable('category')}>
        {editing === 'category' ? (
          <CategoryCell
            initial={category}
            onPick={pickCategory}
            onCancel={() => {
              setEditing(null);
              setAlways(false);
            }}
          />
        ) : (
          <>
            <span style={{ color: category ? undefined : 'var(--d-muted)' }}>
              {category || (mode === 'none' ? PAYEE_MODE_WORDS.none : 'None')}
            </span>
            {mode === 'fixed' && <span style={{ color: 'var(--d-muted)' }}> · Always</span>}
          </>
        )}
      </td>
      <td>
        <Button variant="bare" onPress={onRules} style={{ padding: '2px 8px' }}>
          {payee.rules.length
            ? `${payee.rules.length} rename rule${payee.rules.length === 1 ? '' : 's'}`
            : 'Create rule'}
        </Button>
      </td>
      <td style={{ textAlign: 'center', padding: 0 }}>
        <Button
          ref={trigger}
          variant="bare"
          aria-label={`${payee.name} menu`}
          onPress={() => setMenu(true)}
          style={{ padding: 6 }}
        >
          <Icon name="more" size={14} />
        </Button>
        <Popover triggerRef={trigger} isOpen={menu} onOpenChange={setMenu} placement="bottom end">
          <Menu
            items={[
              { type: Menu.label, name: 'mode', text: PAYEE_MODE_WORDS.title },
              ...(['history', 'fixed', 'none'] as const).map((m) => ({
                name: m,
                text: PAYEE_MODE_WORDS[m],
                icon: m === mode ? '✓' : ' ',
              })),
              Menu.line,
              { name: 'hide', text: hidden ? 'Show in payee list' : 'Hide from payee list' },
            ]}
            onMenuSelect={(name) => {
              setMenu(false);
              if (name === 'hide') change({ hidePayee: payee.id, hidden: !hidden });
              else chooseMode(name as Categorization);
            }}
          />
        </Popover>
        {combine && (
          <Confirm
            triggerRef={{ current: combine.at }}
            message={`Combine “${payee.name}” into “${combine.into.name}”? Its transactions, entered and scheduled, move to “${combine.into.name}”, and “${payee.name}” is removed. This can’t be undone.`}
            okText="Combine"
            onConfirm={() => {
              change(combine.change);
              setCombine(null);
            }}
            onCancel={() => setCombine(null)}
          />
        )}
      </td>
    </tr>
  );
}
