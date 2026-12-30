// Actual's sidebar (desktop-client/src/components/sidebar): the pages, and the accounts by on and
// off budget with their balances, closed ones last, and "Add account". An account drags to a new place in the list.
// The balances and totals are the engine's (BudgetData.accounts, accountTotals), each with the budget's symbol. Drawn
// on the phone's band (chrome.css); the page you are on is aria-current.
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Account } from '../../engine/budget/model';
import { accountsByKind } from '../../engine/budget/view';
import { AddAccount, EditAccount } from '../accounts/AccountDialogs';
import { recalled, remember } from '../data/choices';
import type { Attention } from '../data/attention';
import { useChange, useOpenBudget, useView } from '../data/context';
import { accountDrop } from '../model/reorder';
import { parseSidebarShape, SIDEBAR_SHAPE_KEY, type SidebarShape } from '../model/reading-skeleton';
import { keyLabel } from '../model/menubar';
import { lastReports } from '../model/routes';
import { type SideRow, sideKey } from '../model/sidebar-keys';
import { fingerDrag, useFingerTarget } from '../ui/finger-drag';
import { followLink, hrefFor, hrefOf, navigate, type Route } from '../ui/router';
import { Dialog, Icon, IconButton, type IconName, Menu, Popover, Tooltip } from '../kit';
import { AccountMenu } from './AccountMenu';
import { Wordmark } from './Wordmark';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** What the sidebar's keys move between: its links, its groups' heads and Add account, the ones shown. */
const ROWS = 'a[href], .dd-nav button,button.dd-acct.head, button.dd-side-add';

/**
 * The sidebar's keys (model/sidebar-keys.ts): ↑ ↓ Home End move, ← → fold and open a group, Shift+F10 opens an account's
 * menu. A key it takes is not the page's too (the budget's ← → step the month).
 */
function onSideKeys(e: KeyboardEvent<HTMLDivElement>) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const box = e.currentTarget;
  const rows = [...box.querySelectorAll<HTMLElement>(ROWS)].filter((r) => r.getClientRects().length > 0);
  const t = e.target as HTMLElement;
  const at = rows.indexOf(t);
  if (at < 0) return;
  const list = t.closest('.dd-acct-list');
  const row: SideRow = t.matches('button.dd-acct.head')
    ? { kind: 'head', open: t.getAttribute('aria-expanded') === 'true' }
    : { kind: 'link', inGroup: !!list };
  const k = sideKey(e.key, e.shiftKey, getComputedStyle(box).direction === 'rtl', at, rows.length, row);
  if (!k) return;
  e.preventDefault();
  e.stopPropagation();
  if ('focus' in k) rows[k.focus]?.focus();
  else if ('toggle' in k) t.click();
  else if ('parent' in k) (list?.previousElementSibling as HTMLElement | null)?.focus();
  else t.dispatchEvent(new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
}

/**
 * The whole sidebar. At its head the app's name and the search, and in a tab the button that folds the sidebar to a
 * rail of its icons (SidebarToggle.tsx); ⌘\ and the edge fold it too. At its foot, the account's menu (Settings among
 * it).
 */
export function Sidebar({
  route,
  attention,
  onSignOut,
}: {
  route: Route;
  attention?: Attention;
  onSignOut: () => void;
}) {
  const view = useView();
  const onBudget = view.accounts.filter((a) => a.onBudget);
  const offBudget = view.accounts.filter((a) => !a.onBudget);
  // On new YNAB's rules, its groups: Cash, Credit, Loans and Tracking, each with its total, as YNAB lists them.
  const kinds = view.rules === 'nynab' ? accountsByKind(view.accounts, view.currency.digits) : null;
  // Kept once the budget is read, so the next read can draw these groups and their rows as bars while it waits (the
  // placeholder below), and the list never jumps when the accounts arrive. Titles and counts only: no name, no figure.
  const groups: { fold: string; title: string; n: number }[] = kinds
    ? kinds.map((g) => ({ fold: g.kind, title: g.name, n: g.accounts.length }))
    : [
        { fold: 'on', title: 'On budget', n: onBudget.length },
        ...(offBudget.length > 0 ? [{ fold: 'off', title: 'Off budget', n: offBudget.length }] : []),
      ];
  if (view.hiddenAccounts.length > 0) groups.push({ fold: 'closed', title: 'Closed', n: view.hiddenAccounts.length });
  const shape = JSON.stringify(groups.map((g) => ({ title: g.title, rows: isFolded(g.fold) ? 0 : g.n })));
  useEffect(() => {
    if (!view.loaded) return;
    try {
      localStorage.setItem(SIDEBAR_SHAPE_KEY, shape);
    } catch {
      // Storage is blocked: the placeholder draws a few rows.
    }
  }, [view.loaded, shape]);
  const [seen] = useState<SidebarShape | null>(() => {
    try {
      return parseSidebarShape(localStorage.getItem(SIDEBAR_SHAPE_KEY));
    } catch {
      return null;
    }
  });
  const at = (r: Route) => (r.page === 'reports' ? route.page === 'reports' : hrefOf(r) === hrefOf(route));
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  // ⌘K opens the search; with transactions selected it stays the register's Approve.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.shiftKey || e.altKey || e.repeat || e.defaultPrevented || e.key.toLowerCase() !== 'k') return;
      if (document.querySelector('.dd-selection, [role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      e.preventDefault();
      setSearching(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // YNAB's account menu (right-click, or the keyboard's menu key, on an account): Edit account, Close or Reopen account.
  const [menu, setMenu] = useState<Account | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const anchor = useRef<Element | null>(null);
  const change = useChange();
  const openMenu = (a: Account, e: { preventDefault: () => void; currentTarget: Element }) => {
    e.preventDefault();
    anchor.current = e.currentTarget;
    setMenu(a);
  };
  const group = { route, attention, onMenu: openMenu, onEdit: setEditing, menuFor: menu?.id };
  const scroller = useRef<HTMLDivElement>(null);
  useGutter(scroller);

  return (
    <nav data-dd-sidebar className="dd-side" aria-label="Sidebar">
      <div className="dd-side-head">
        <Wordmark />
        <Tooltip text={`Search  ${keyLabel('K', MAC)}`} placement="bottom">
          <IconButton
            icon="search"
            label="Search"
            size={16}
            className="dd-side-search"
            aria-haspopup="dialog"
            onPress={() => setSearching(true)}
          />
        </Tooltip>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys move between the links and buttons inside it */}
      <div ref={scroller} className="dd-side-scroll" onKeyDown={onSideKeys}>
        <PageLinks route={route} at={at} onSearch={() => setSearching(true)} />
        <div className="dd-side-rule" />
        {/* A page like the others, as YNAB lists it beside Plan and Reflect. No figure: neither YNAB shows one here. Its
            register's header gives the working balance of every account. */}
        <div className="dd-nav">
          <Item
            title="All accounts"
            icon="accounts"
            route={{ page: 'accounts', accountId: 'all' }}
            active={at({ page: 'accounts', accountId: 'all' })}
          />
        </div>
        {kinds ? (
          kinds.map((g) => (
            <AccountGroup
              key={g.kind}
              fold={g.kind}
              title={g.name}
              total={g.total}
              accounts={g.accounts}
              {...group}
              flag={g.kind === 'cash' || g.kind === 'credit'}
            />
          ))
        ) : !view.loaded ? null : (
          <AccountGroup
            fold="on"
            title="On budget"
            total={view.accountTotals.onBudget}
            accounts={onBudget}
            {...group}
            flag
          />
        )}
        {/* Before the budget is read its accounts are not known: the groups and rows it had last time, as bars (the group's
            title is its own word), or a few rows the first time. */}
        {!view.loaded && <SidebarSkeleton shape={seen} />}
        {!kinds && offBudget.length > 0 && (
          <AccountGroup
            fold="off"
            title="Off budget"
            total={view.accountTotals.offBudget}
            accounts={offBudget}
            {...group}
          />
        )}
        {/* No total: a closed account holds nothing, so its sum says nothing (YNAB's Closed shows none). */}
        {view.hiddenAccounts.length > 0 && (
          <AccountGroup fold="closed" title="Closed" accounts={view.hiddenAccounts} {...group} attention={undefined} />
        )}
        {/* A button that looks like one, as YNAB's Add Account is: the way in for a new budget's first account. */}
        <button type="button" onClick={() => setAdding(true)} className="dd-side-add k-layer">
          <Icon name="add" size={12} /> Add account
        </button>
      </div>
      <div className="dd-side-foot">
        <AccountMenu onSignOut={onSignOut} />
      </div>
      {searching && <SearchEverything onClose={() => setSearching(false)} onAddAccount={() => setAdding(true)} />}
      {adding && <AddAccount onClose={() => setAdding(false)} />}
      <Popover
        triggerRef={anchor}
        isOpen={menu !== null}
        onOpenChange={(o) => !o && setMenu(null)}
        placement="bottom start"
      >
        {menu && (
          <Menu
            label={`${menu.name} menu`}
            items={[
              { name: 'edit', text: 'Edit account…' },
              { name: 'close', text: menu.hidden ? 'Reopen account' : 'Close account' },
            ]}
            onMenuSelect={(n) => {
              const a = menu;
              setMenu(null);
              if (n === 'edit') setEditing(a);
              else change({ editAccount: a.id, set: { hidden: !a.hidden } });
            }}
          />
        )}
      </Popover>
      {editing && (
        <EditAccount
          account={editing}
          onClose={() => setEditing(null)}
          onDeleted={() => {
            if (route.page === 'accounts' && route.accountId === editing.id)
              navigate({ page: 'accounts', accountId: 'all' });
            setEditing(null);
          }}
        />
      )}
    </nav>
  );
}

/**
 * The room the sidebar keeps for its scrollbar (chrome.css, scrollbar-gutter: stable), as --dd-side-gutter: a classic
 * scrollbar's width, 0 for an overlay one. Its end padding gives that much back, so the balances end where they did.
 * Measured again when its size changes (a text size, a zoom, the edge dragged).
 */
function useGutter(scroller: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const gutter = `${Math.max(0, el.offsetWidth - el.clientWidth)}px`;
      if (el.style.getPropertyValue('--dd-side-gutter') !== gutter) el.style.setProperty('--dd-side-gutter', gutter);
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(el, { box: 'content-box' });
    return () => sizes.disconnect();
  }, [scroller]);
}

/** A folded group is kept in this browser; Closed accounts starts folded, as YNAB's does. */
const foldKey = (fold: string) => (fold === 'closed' ? 'dd.desktop.sideOpen.closed' : `dd.desktop.sideFolded.${fold}`);
const isFolded = (fold: string) => (fold === 'closed' ? !recalled(foldKey(fold)) : recalled(foldKey(fold)));

/**
 * `flag`: an overdrawn balance here is money missing, not a debt carried (Cash, Credit, On budget), so it is a pill. Its
 * head folds it (YNAB's groups do); folded, its accounts' counts add up on the head so nothing to approve is hidden.
 */
function AccountGroup({
  fold,
  title,
  total,
  accounts,
  route,
  attention,
  onMenu,
  onEdit,
  menuFor,
  flag = false,
}: {
  fold: string;
  title: string;
  total?: number;
  accounts: Account[];
  route: Route;
  attention?: Attention;
  onMenu: (a: Account, e: MouseEvent<HTMLElement>) => void;
  onEdit: (a: Account) => void;
  menuFor?: string;
  flag?: boolean;
}) {
  const [folded, setFolded] = useState(() => isFolded(fold));
  const toggle = () => {
    setFolded(!folded);
    remember(foldKey(fold), fold === 'closed' ? folded : !folded);
  };
  const waiting = folded ? accounts.reduce((n, a) => n + (attention?.accounts.get(a.id) ?? 0), 0) : 0;
  const list = `dd-side-${fold}`;
  // Folded over the account that is open, the head takes its place as where you are, so the sidebar never loses it.
  const holds = folded && route.page === 'accounts' && accounts.some((a) => a.id === route.accountId);
  return (
    <>
      <AccountRow
        name={title}
        balance={total}
        head="group"
        flag={flag}
        count={waiting}
        fold={{ folded, toggle, controls: list, holds }}
      />
      <div id={list} hidden={folded} className="dd-acct-list">
        {accounts.map((a) => {
          const to: Route = { page: 'accounts', accountId: a.id };
          // YNAB's pencil on the row under the pointer opens Edit account. A sibling of the link, not inside it (a
          // button in a link is invalid); out of the tab order, since the keyboard's menu key opens the same menu.
          return (
            <div key={a.id} className="dd-acct-item">
              <AccountRow
                id={a.hidden ? undefined : a.id}
                name={a.name}
                balance={a.balance}
                route={to}
                active={route.page === 'accounts' && route.accountId === a.id}
                count={attention?.accounts.get(a.id)}
                flag={flag && !a.hidden}
                targeted={menuFor === a.id}
                onContextMenu={(e) => onMenu(a, e)}
              />
              <button
                type="button"
                className="dd-acct-edit"
                tabIndex={-1}
                aria-label={`Edit ${a.name}`}
                title="Edit account"
                onClick={() => onEdit(a)}
              >
                <Icon name="edit" size={12} />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** The sidebar's groups and rows while the budget is read: each group's title in its own word over bars for its accounts. */
function SidebarSkeleton({ shape }: { shape: SidebarShape | null }) {
  const groups: SidebarShape = shape ?? [{ title: 'On budget', rows: 3 }];
  const widths = [52, 68, 44, 60, 48];
  let n = 0;
  return (
    <div className="dd-skel-fade" aria-hidden="true">
      {groups.map((g) => (
        <div key={g.title}>
          {shape && (
            <div className="dd-acct head">
              <Icon name="caret" size={8} className="dd-acct-caret" />
              <span className="name" style={{ flex: 1 }}>
                {g.title}
              </span>
              <span className="dd-skel" style={{ width: 52 }} />
            </div>
          )}
          {Array.from({ length: g.rows }, () => {
            n++;
            return (
              <div key={n} className="dd-acct-item">
                <div className="dd-acct">
                  <span className="name" style={{ flex: 1 }}>
                    <span className="dd-skel" style={{ width: `${widths[n % widths.length]}%` }} />
                  </span>
                  <span className="dd-skel" style={{ width: 52 }} />
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The account being dragged in the sidebar. */
let dragging: string | null = null;

function AccountRow({
  id,
  name,
  balance,
  route,
  active,
  head,
  count,
  flag = false,
  fold,
  targeted,
  onContextMenu,
}: {
  id?: string;
  name: string;
  balance?: number;
  route?: Route;
  active?: boolean;
  head?: 'group';
  count?: number;
  flag?: boolean;
  fold?: { folded: boolean; toggle: () => void; controls: string; holds: boolean };
  targeted?: boolean;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
}) {
  const view = useView();
  const { currency } = view;
  const sign = balance === undefined ? 0 : currency.sign(balance);
  const change = useChange();
  const [line, setLine] = useState<'above' | 'below' | null>(null);
  const below = (e: DragEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientY > box.top + box.height / 2;
  };
  // A finger, which the browser gives no drag and drop, holds an account to lift it (ui/finger-drag.ts).
  const lower = (y: number, box: DOMRect) => y > box.top + box.height / 2;
  const finger = useFingerTarget(`a:${id ?? ''}`, {
    hover: (y, box) =>
      setLine(
        dragging && id && accountDrop(view.accounts, dragging, id, lower(y, box))
          ? lower(y, box)
            ? 'below'
            : 'above'
          : null,
      ),
    leave: () => setLine(null),
    land: (y, box) => {
      setLine(null);
      const c = dragging && id && accountDrop(view.accounts, dragging, id, lower(y, box));
      dragging = null;
      if (c) change(c);
    },
  });
  const drag = id
    ? {
        ...finger,
        onPointerDown: (e: PointerEvent<HTMLElement>) =>
          fingerDrag(
            e,
            () => {
              dragging = id;
            },
            () => {
              dragging = null;
            },
          ),
        draggable: true,
        onDragStart: (e: DragEvent<HTMLElement>) => {
          dragging = id;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', name);
        },
        onDragEnd: () => {
          dragging = null;
        },
        onDragOver: (e: DragEvent<HTMLElement>) => {
          if (!dragging || !accountDrop(view.accounts, dragging, id, below(e))) return setLine(null);
          e.preventDefault();
          setLine(below(e) ? 'below' : 'above');
        },
        onDragLeave: () => setLine(null),
        onDrop: (e: DragEvent<HTMLElement>) => {
          e.preventDefault();
          setLine(null);
          const c = dragging && accountDrop(view.accounts, dragging, id, below(e));
          dragging = null;
          if (c) change(c);
        },
      }
    : {};
  const shown = line ? { boxShadow: `inset 0 ${line === 'above' ? 2 : -2}px 0 var(--d-accent)` } : undefined;
  const className = head ? `dd-acct head ${head}` : 'dd-acct';
  const content = (
    <>
      {fold && <Icon name="caret" size={8} className="dd-acct-caret" />}
      <span className="name" title={name}>
        {name}
      </span>
      {/* What its register asks about (to approve, to categorize), just after its name: the buttons on its toolbar find them. */}
      {fold?.holds && <span className="dd-sr">, holds the open account</span>}
      {!!count && (
        <span className="dd-side-count" title={attentionWords(count)}>
          <bdi>{count}</bdi>
          <span className="dd-sr">, {attentionWords(count)}</span>
        </span>
      )}
      {/* Zero as the currency rounds it is drawn unsigned: negating 0 must not show "-$0.00". */}
      {/* Before the budget is read a bar, never $0.00: no figure is shown that is not the budget's. */}
      {balance === undefined ? null : view.loaded ? (
        <span className={sign < 0 ? `money neg${flag ? ' flag' : ''}` : 'money'}>
          {currency.format(sign === 0 ? 0 : balance)}
        </span>
      ) : (
        <span className="dd-skel" style={{ width: 52 }} aria-hidden="true" />
      )}
    </>
  );
  if (fold)
    return (
      <button
        type="button"
        className={`${className}${fold.holds ? ' holds' : ''} k-layer`}
        aria-expanded={!fold.folded}
        aria-controls={fold.controls}
        onClick={fold.toggle}
      >
        {content}
      </button>
    );
  return route ? (
    <a
      href={hrefFor(route)}
      onClick={followLink(route)}
      onContextMenu={onContextMenu}
      className={`${className} k-layer`}
      style={shown}
      aria-current={active ? 'page' : undefined}
      data-targeted={targeted || undefined}
      {...drag}
    >
      {content}
    </a>
  ) : (
    <div className={className}>{content}</div>
  );
}

/** The pages used day to day (Settings waits in the account's menu at the foot), and on the folded rail the search. */
function PageLinks({ route, at, onSearch }: { route: Route; at: (r: Route) => boolean; onSearch: () => void }) {
  const view = useView();
  return (
    <div className="dd-nav">
      <Item title="Budget" icon="budget" route={{ page: 'budget' }} active={at({ page: 'budget' })} />
      {/* Back to the report and filters that were left. */}
      <Item
        title="Reports"
        icon="reports"
        route={route.page === 'reports' ? route : lastReports(view.path)}
        active={at({ page: 'reports' })}
      />
      <Item title="Schedules" icon="calendar" route={{ page: 'schedules' }} active={at({ page: 'schedules' })} />
      <Item title="Payees" icon="payees" route={{ page: 'payees' }} active={at({ page: 'payees' })} />
      {/* On the folded rail only: open, the search is in the head. */}
      <button
        type="button"
        className="k-layer dd-rail-search"
        title={`Search  ${keyLabel('K', MAC)}`}
        aria-haspopup="dialog"
        onClick={onSearch}
      >
        <Icon name="search" size={16} style={{ color: 'var(--d-side-text-2)' }} />
        <span className="dd-nav-text">Search</span>
      </button>
    </div>
  );
}

/** A page's link: its icon and name. */
function Item({
  title,
  icon,
  route,
  active,
}: {
  title: string;
  icon: IconName;
  route: Route;
  active: boolean;
}): ReactNode {
  return (
    <a
      href={hrefFor(route)}
      title={title}
      onClick={followLink(route)}
      className="k-layer"
      aria-current={active ? 'page' : undefined}
    >
      {/* The page you are on in the sidebar's white, as its name; the others quieter. */}
      <Icon name={icon} size={16} style={{ color: active ? 'var(--d-side-text)' : 'var(--d-side-text-2)' }} />
      <span className="dd-nav-text">{title}</span>
    </a>
  );
}

const FIND_TYPES = ['All', 'Pages', 'Accounts', 'Categories', 'Payees', 'Actions'] as const;
type FindType = (typeof FIND_TYPES)[number];
type FindRow = { key: string; icon: IconName; name: string; detail?: string; end?: string; go: () => void };

/** The search over the whole budget: pages, accounts, categories, payees and actions, and the transactions with the words typed. */
function SearchEverything({ onClose, onAddAccount }: { onClose: () => void; onAddAccount: () => void }) {
  const view = useView();
  const open = useOpenBudget();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<FindType>('All');
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const words = query.trim().toLowerCase();
  const page = (name: string, icon: IconName, route: Route): FindRow => ({
    key: `page-${icon}`,
    icon,
    name,
    go: () => navigate(route),
  });
  const all: { type: FindType; rows: FindRow[] }[] = [
    {
      type: 'Pages',
      rows: [
        page('Budget', 'budget', { page: 'budget' }),
        page('Reports', 'reports', lastReports(view.path)),
        page('Schedules', 'calendar', { page: 'schedules' }),
        page('Payees', 'payees', { page: 'payees' }),
        page('All accounts', 'accounts', { page: 'accounts', accountId: 'all' }),
        page('Settings', 'settings', { page: 'settings' }),
      ],
    },
    {
      type: 'Accounts',
      rows: [...view.accounts, ...view.hiddenAccounts].map((a) => ({
        key: `account-${a.id}`,
        icon: 'accounts',
        name: a.name,
        detail: a.hidden ? 'Closed' : undefined,
        end: view.loaded ? view.currency.format(view.currency.sign(a.balance) === 0 ? 0 : a.balance) : undefined,
        go: () => navigate({ page: 'accounts', accountId: a.id }),
      })),
    },
    {
      type: 'Categories',
      rows: view.groups.flatMap((g) =>
        g.categories.map(
          (c): FindRow => ({
            key: `category-${c.id}`,
            icon: 'folder',
            name: c.name,
            detail: g.name,
            go: () => navigate({ page: 'accounts', accountId: 'all', search: open.categorySearch(c.id) }),
          }),
        ),
      ),
    },
    {
      type: 'Payees',
      rows: view.payees.map((p) => ({
        key: `payee-${p.id}`,
        icon: 'payees',
        name: p.name,
        go: () => navigate({ page: 'accounts', accountId: 'all', search: p.name }),
      })),
    },
    { type: 'Actions', rows: [{ key: 'add-account', icon: 'add', name: 'Add account', go: onAddAccount }] },
  ];
  const sections: { title: string; rows: FindRow[] }[] = all
    .filter((s) =>
      type === 'All' ? words !== '' || (s.type !== 'Categories' && s.type !== 'Payees') : s.type === type,
    )
    .map((s) => ({
      title: s.type,
      rows: s.rows.filter((r) => r.name.toLowerCase().includes(words)).slice(0, type === 'All' ? 6 : 100),
    }))
    .filter((s) => s.rows.length > 0);
  if (words && type === 'All')
    sections.push({
      title: 'Transactions',
      rows: [
        {
          key: 'transactions',
          icon: 'search',
          name: `Search transactions for “${query.trim()}”`,
          go: () => navigate({ page: 'accounts', accountId: 'all', search: query.trim() }),
        },
      ],
    });
  const rows = sections.flatMap((s) => s.rows);
  const chosen = rows[Math.min(at, rows.length - 1)];
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chosen row stays in sight
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [chosen?.key]);
  const pick = (r: FindRow) => {
    onClose();
    r.go();
  };
  const show = (t: FindType) => {
    setType(t);
    setAt(0);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const n = rows.length;
    const from = Math.min(at, n - 1);
    if (e.key === 'ArrowDown' && n) setAt((from + 1) % n);
    else if (e.key === 'ArrowUp' && n) setAt((from - 1 + n) % n);
    else if (e.key === 'Enter' && chosen) pick(chosen);
    else if (!query && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const step = (e.key === 'ArrowRight') === (getComputedStyle(e.currentTarget).direction !== 'rtl') ? 1 : -1;
      show(FIND_TYPES[(FIND_TYPES.indexOf(type) + step + FIND_TYPES.length) % FIND_TYPES.length]);
    } else return;
    e.preventDefault();
  };
  return (
    <Dialog title="Search" width={670} className="dd-find" onClose={onClose}>
      <div className="dd-find-top">
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded
          aria-controls="dd-find-list"
          aria-activedescendant={chosen && `dd-find-${chosen.key}`}
          aria-label="Search everything"
          placeholder="Search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div className="dd-find-types">
          {FIND_TYPES.map((t) => (
            <button key={t} type="button" className="k-layer" aria-pressed={t === type} onClick={() => show(t)}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <div ref={list} id="dd-find-list" role="listbox" aria-label="Results" className="dd-find-list">
        {sections.map((s) => (
          // biome-ignore lint/a11y/useSemanticElements: a group of a listbox's options
          <div key={s.title} role="group" aria-label={s.title}>
            <div className="dd-find-title" aria-hidden="true">
              {s.title}
            </div>
            {s.rows.map((r) => (
              <button
                key={r.key}
                id={`dd-find-${r.key}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={r === chosen}
                className="dd-find-row"
                onMouseMove={() => r !== chosen && setAt(rows.indexOf(r))}
                onClick={() => pick(r)}
              >
                <Icon name={r.icon} size={16} />
                <span className="name">
                  {r.name}
                  {r.detail && <span className="detail"> · {r.detail}</span>}
                </span>
                {r.end && <span className="detail money">{r.end}</span>}
              </button>
            ))}
          </div>
        ))}
        {rows.length === 0 && <div className="dd-find-title">Nothing found</div>}
      </div>
      <div className="dd-find-foot" aria-hidden="true">
        <span>
          Close <kbd>Esc</kbd>
        </span>
        {!query && (
          <span>
            Change type <kbd>←</kbd> <kbd>→</kbd>
          </span>
        )}
        <span>
          Move <kbd>↑</kbd> <kbd>↓</kbd>
        </span>
        <span className="end">
          Open <kbd>↵</kbd>
        </span>
      </div>
    </Dialog>
  );
}

const attentionWords = (n: number) => `${n} ${n === 1 ? 'transaction' : 'transactions'} to approve or categorize`;
