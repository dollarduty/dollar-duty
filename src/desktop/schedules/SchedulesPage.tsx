// Actual's Schedules page (schedules/index.tsx, SchedulesTable) on desktop's scheduled transactions: payee, account,
// category, next date, how often and the amount, soonest first; a click opens the editor, and each row's menu enters
// its next occurrence now, skips it, moves it to another account, or deletes the schedule (desktop's own actions). A split with a transfer line is
// moved to another account in YNAB 4.
import { useRef, useState } from 'react';
import { FREQUENCY_NAMES, type Scheduled } from '../../engine/budget/model';
import { REMINDER_WORDS } from '../../engine/budget/view';
import { useChange, useView } from '../data/context';
import { numericDate } from '../model/months';
import { Money } from '../ui/Money';
import { table } from '../ui/page-table';
import { useTableSort } from '../ui/table-sort';
import { moveTargets } from '../model/move-targets';
import { ScheduleEditor } from './ScheduleEditor';
import { Button, Confirm, Icon, Menu, nextSort, Popover, type Sort, SortHead, sortRows, Stack } from '../kit';
import { SearchBox } from '../ui/SearchBox';

const NATURAL: Sort = { key: 'date', dir: 'asc' };

export function SchedulesPage() {
  const view = useView();
  const [editing, setEditing] = useState<Scheduled | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useTableSort('schedules');
  const q = filter.trim().toLowerCase();
  const matching = view.scheduled.filter(
    (s) => !q || [s.payee, s.accountName, s.category, s.memo ?? ''].some((t) => t.toLowerCase().includes(q)),
  );
  const rows = sortRows(
    matching,
    sort,
    {
      payee: (s) => s.payee,
      account: (s) => s.accountName,
      category: (s) => s.category,
      date: (s) => s.date,
      repeats: (s) => FREQUENCY_NAMES[s.frequency],
      amount: (s) => s.amount,
    },
    true,
  );
  const by = (k: string) => setSort(nextSort(sort, k, NATURAL));
  return (
    <Stack style={{ flex: 1, overflow: 'hidden' }}>
      {/* The sidebar and the window's title already name the page: the name is for screen readers. */}
      <h1 className="dd-visually-hidden">Schedules</h1>
      {/* The page's main action first, then the filter, as the register's toolbar has them. */}
      <Stack className="dd-page-tools" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Button variant="primary" onPress={() => setEditing('new')} isDisabled={view.accounts.length === 0}>
          <Icon name="add" size={10} style={{ marginRight: 4 }} /> Add new schedule
        </Button>
        <Stack style={{ flex: 1 }} />
        <SearchBox
          register="all"
          query={filter}
          onQuery={setFilter}
          label="Filter schedules"
          placeholder="Filter schedules…"
          suggest={false}
          width={250}
        />
      </Stack>
      {/* The table meets the page's edges, as the register's does; its scrollbar sits inside it, so the title bar does not move for it. */}
      <Stack className="dd-page-table" data-scrollbar-in-padding="" style={{ flex: 1, overflow: 'auto' }}>
        <table className={`${table} dd-schedules-table`}>
          <thead>
            {/* Room for “Due” and “Reminder”, which only a budget that offers reminders has. */}
            <tr>
              <SortHead id="payee" sort={sort} natural={NATURAL} onSort={by} style={{ width: '22%' }}>
                Payee
              </SortHead>
              <SortHead id="account" sort={sort} natural={NATURAL} onSort={by} style={{ width: '16%' }}>
                Account
              </SortHead>
              <SortHead id="category" sort={sort} natural={NATURAL} onSort={by}>
                Category
              </SortHead>
              <SortHead
                id="date"
                sort={sort}
                natural={NATURAL}
                onSort={by}
                style={{ width: view.scheduleReminders ? '9rem' : '6.875rem' }}
              >
                Next date
              </SortHead>
              <SortHead
                id="repeats"
                sort={sort}
                natural={NATURAL}
                onSort={by}
                style={{ width: view.scheduleReminders ? '13.5rem' : '8.75rem' }}
              >
                Repeats
              </SortHead>
              <SortHead
                id="amount"
                sort={sort}
                natural={NATURAL}
                onSort={by}
                className="num"
                style={{ width: '6.875rem' }}
              >
                Amount
              </SortHead>
              <th style={{ width: 'calc(40px + var(--dd-edge, 0px))' }}>
                <span className="dd-sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <ScheduleRow key={s.id} s={s} onOpen={() => setEditing(s)} />
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="dd-empty">
            {q ? (
              <>
                <p>No schedules match.</p>
                <p className="why">No schedule’s payee, account, category or memo has “{filter.trim()}” in it.</p>
                <Button onPress={() => setFilter('')}>Clear the filter</Button>
              </>
            ) : (
              <>
                <p>No schedules yet.</p>
                <p className="why">
                  {view.accounts.length === 0
                    ? 'A schedule enters a transaction into an account on its date. Add an account first, from the sidebar.'
                    : 'A schedule enters a bill or a payday for you on its date, once or as often as it repeats.'}
                </p>
                {view.accounts.length > 0 && (
                  <Button variant="primary" onPress={() => setEditing('new')}>
                    Add new schedule
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </Stack>
      {editing && (
        <ScheduleEditor schedule={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </Stack>
  );
}

function ScheduleRow({ s, onOpen }: { s: Scheduled; onOpen: () => void }) {
  const view = useView();
  const change = useChange();
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [moving, setMoving] = useState(false);
  const targets = moveTargets(view.accounts, s.accountId);
  const days = Math.round((Date.parse(s.date) - Date.parse(view.today)) / 86400000);
  return (
    <tr
      className={s.state === 'synced' ? undefined : 'waiting'}
      onClick={(e) => !(e.target as HTMLElement).closest('button') && onOpen()}
      style={{ cursor: 'pointer' }}
    >
      <td>{s.payee}</td>
      <td>{s.accountName}</td>
      <td className={s.split ? 'split' : s.categoryId ? undefined : 'none'}>{s.category}</td>
      <td
        title={
          days === 0
            ? 'Today'
            : days > 0
              ? `In ${days} day${days === 1 ? '' : 's'}`
              : `${-days} day${days === -1 ? '' : 's'} ago`
        }
      >
        {s.remind && days <= 0 && 'Due '}
        {numericDate(s.date, view.currency.dates)}
      </td>
      <td>
        {FREQUENCY_NAMES[s.frequency]}
        {s.remind && ` · ${REMINDER_WORDS.mark}`}
      </td>
      <td className="num">
        <Money amount={s.amount} symbol />
      </td>
      <td style={{ textAlign: 'center', padding: 0 }}>
        <Button
          ref={trigger}
          variant="bare"
          aria-label={`${s.payee} schedule menu`}
          onPress={() => setMenu(true)}
          style={{ padding: 6 }}
        >
          <Icon name="more" size={14} />
        </Button>
        <Popover triggerRef={trigger} isOpen={menu} onOpenChange={setMenu} placement="bottom end">
          <Menu
            items={[
              { name: 'enter', text: 'Enter in register now' },
              ...(s.frequency !== 'Once' ? [{ name: 'skip', text: 'Skip next date' }] : []),
              {
                name: 'account',
                text: 'Move to account…',
                disabled: Boolean(s.lines?.some((l) => l.transfer)) || !targets.length,
              },
              Menu.line,
              { name: 'delete', text: 'Delete' },
            ]}
            onMenuSelect={(n) => {
              setMenu(false);
              if (n === 'enter') change({ enterSchedule: s.id, today: view.today });
              else if (n === 'skip') change({ skipSchedule: s.id });
              else if (n === 'account') setTimeout(() => setMoving(true), 0);
              else if (n === 'delete') setTimeout(() => setDeleting(true), 0);
            }}
          />
        </Popover>
        <Popover triggerRef={trigger} isOpen={moving} onOpenChange={setMoving} placement="bottom end">
          <Menu
            label="Move to account"
            items={targets}
            onMenuSelect={(n) => {
              setMoving(false);
              change({ moveTo: n, ids: [s.id] });
            }}
          />
        </Popover>
        {deleting && (
          <Confirm
            triggerRef={trigger}
            message={`Delete the schedule for ${s.payee || 'this transaction'}? Transactions already entered stay.`}
            okText="Delete"
            onConfirm={() => {
              setDeleting(false);
              change({ removeSchedule: s.id });
            }}
            onCancel={() => setDeleting(false)}
          />
        )}
      </td>
    </tr>
  );
}
