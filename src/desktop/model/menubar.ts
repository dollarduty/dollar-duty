// The desktop's menus as plain data (the kit's Menu draws them): the account's menu at the sidebar's foot
// (AccountMenu.tsx), and the budget page's view keys. Words a command shares with another place live here, so both
// say it the same. Every item is a command the app also has elsewhere, on a button, a page or a key.
import { LABEL, LINE, type MenuItemData } from './menu-items';

/** The budget page's view keys: the hidden categories (the Hidden Categories row's arrow) and how many months (the months button). */
export type Command = 'budget-hidden' | 'budget-months-1' | 'budget-months-2' | 'budget-months-3';

/** Make a Fresh Start's words, in the budget's menu and its dialog: "…" as it asks before it makes the new budget. */
export const freshStartWords = 'Make a fresh start…';

/** Hide amounts' words, in the account's menu: ticked while the figures are hidden, as YNAB's toggles. */
export const amountsWords = 'Hide amounts';

/** The budget's words, the same in its buttons and the categories' menus. */
export const budgetWords = {
  /** The panel beside the months with a category's figures and target (Inspector.tsx). */
  inspector: 'Inspector',
  /** Opens the new group's field: "…" as a command that asks for more does. */
  addGroup: 'Add group…',
  /** The group menu's way to the new category's field, worded as Add group is. */
  addCategory: 'Add category…',
  /** The ⊕ after a group's name, named for the group so a screen reader and its tooltip say where the category goes. */
  addCategoryTo: (group: string) => `Add category to ${group}`,
};

/** The budget's view keys (⌥⌘1 to 3, and ⇧⌘. as Finder's show-hidden-files), read from the key's place, not its character. */
export function budgetViewKey(
  e: { code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
): Command | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod) return null;
  if (e.altKey && !e.shiftKey && /^Digit[123]$/.test(e.code)) return `budget-months-${e.code.slice(5)}` as Command;
  if (e.shiftKey && !e.altKey && e.code === 'Period') return 'budget-hidden';
  return null;
}

const monthsKey = (n: number, mac: boolean) => (mac ? `⌥⌘${n}` : `Ctrl+Alt+${n}`);

/** The inspector's key, ⌘. or Ctrl+. (Slack's show/hide right pane), the right-hand panel's partner to the sidebar's ⌘\. */
export const inspectorKeyLabel = (mac: boolean) => keyLabel('.', mac);

/** Whether a key press is the inspector's, read from the key's place (Period), as the view keys are; ⇧ is hidden categories'. */
export function isInspectorKey(
  e: { code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey && !e.shiftKey && e.code === 'Period';
}
const hiddenKey = (mac: boolean) => keyLabel('.', mac, true);

/** A key's words: ⌘Z on a Mac, Ctrl+Z elsewhere. `shift` adds ⇧ or Shift+. */
export function keyLabel(key: string, mac: boolean, shift = false): string {
  return mac ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;
}

/** What the account's menu runs. */
export type AccountCommand = 'sync' | 'settings' | 'export' | 'amounts' | 'phone' | 'signout';

/** Sync now's words, in the account's menu and Keyboard shortcuts. */
export const syncWords = 'Sync now';

/** Sync now's key, ⌘S or Ctrl+S: what saves elsewhere puts the budget in Dropbox here. */
export const syncKeyLabel = (mac: boolean) => keyLabel('S', mac);

/** Whether a key press is Sync now's: ⌘S or Ctrl+S, with no other modifier. */
export function isSyncKey(
  e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's';
}

/**
 * The account's menu at the sidebar's foot, as Claude's desktop keeps its account's: what belongs to this person and
 * this device rather than to the budget (whose own menu is its name in the title bar). Sync comes first, under when the
 * budget last synced, as VS Code keeps Settings Sync in its account's menu. Hide amounts is ticked while on.
 */
export function accountItems(s: {
  amountsHidden: boolean;
  sync?: { said: string; syncing: boolean };
  mac?: boolean;
}): MenuItemData<AccountCommand>[] {
  const sync: MenuItemData<AccountCommand>[] = s.sync
    ? [
        { type: LABEL, name: 'synced', text: s.sync.said },
        { name: 'sync', text: syncWords, key: syncKeyLabel(s.mac ?? false), disabled: s.sync.syncing },
        LINE,
      ]
    : [];
  return [
    ...sync,
    { name: 'settings', text: 'Settings' },
    { name: 'export', text: 'Export…' },
    { name: 'amounts', text: amountsWords, icon: s.amountsHidden ? '✓' : undefined },
    LINE,
    { name: 'phone', text: 'Phone view' },
    LINE,
    { name: 'signout', text: 'Sign out of Dropbox…' },
  ];
}

/** Whether a key press is Help's: "?", read as the character, since keyboards put it in different places. */
export const isHelpKey = (e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean =>
  e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey;

/**
 * A shortcut's keys as they are drawn: the keys pressed together, one cap each (⇧⌘Z is ⇧ ⌘ Z; Ctrl+Shift+Z is Ctrl
 * Shift Z), and the words between ("C or ⇧⌘C", "⌥-click an arrow").
 */
export function keyCaps(keys: string): ({ caps: string[] } | { word: string })[] {
  return keys.split(' ').flatMap((part) => {
    if (/^(or|an|arrow|double-click)$/.test(part)) return [{ word: part }];
    if (part.endsWith('-click')) return [{ caps: [part.slice(0, -'-click'.length)] }, { word: 'click' }];
    if (part.length > 1 && part.includes('+')) return [{ caps: part.split('+') }];
    return [{ caps: part.match(/[⌘⇧⌥⌃]|[^⌘⇧⌥⌃]+/g) ?? [part] }];
  });
}

/** The shortcuts whose page, keys or words hold what is typed; all of them for nothing typed. */
export function matchingShortcuts<R extends { where: string; keys: string; what: string }>(
  rows: R[],
  typed: string,
): R[] {
  const q = typed.trim().toLowerCase();
  return q ? rows.filter((r) => `${r.where} ${r.keys} ${r.what}`.toLowerCase().includes(q)) : rows;
}

/** Every key the desktop answers, for Keyboard shortcuts (the Help menu): the page they work on, the keys, and what they do. */
export function shortcuts(mac: boolean): { where: string; keys: string; what: string }[] {
  return [
    { where: 'Anywhere', keys: syncKeyLabel(mac), what: 'Sync now' },
    { where: 'Anywhere', keys: keyLabel('Z', mac), what: 'Undo the last change' },
    { where: 'Anywhere', keys: keyLabel('Z', mac, true), what: 'Redo' },
    { where: 'Anywhere', keys: keyLabel('[', mac), what: 'Back to the page before' },
    { where: 'Anywhere', keys: keyLabel(']', mac), what: 'Forward' },
    { where: 'Anywhere', keys: keyLabel('\\', mac), what: 'Collapse or expand the sidebar' },
    { where: 'Anywhere', keys: keyLabel('K', mac), what: 'Search everything (pages, accounts, categories, payees)' },
    {
      where: 'Anywhere',
      keys: keyLabel('F', mac),
      what: 'Find on the page (categories, transactions, payees, schedules)',
    },
    { where: 'Anywhere', keys: '?', what: 'Open Help' },
    { where: 'Budget', keys: '← →', what: 'The month before or after' },
    { where: 'Budget', keys: '0', what: 'Back to this month' },
    { where: 'Budget', keys: '/', what: 'Search categories (on a figure, / divides it)' },
    { where: 'Budget', keys: 'F2', what: 'On a figure: what to fill it in with (last month, averages, scheduled)' },
    { where: 'Budget', keys: hiddenKey(mac), what: 'Show or hide the hidden categories' },
    {
      where: 'Budget',
      keys: `${monthsKey(1, mac)} ${monthsKey(2, mac)} ${monthsKey(3, mac)}`,
      what: 'Show up to 1, 2 or 3 months',
    },
    { where: 'Budget', keys: inspectorKeyLabel(mac), what: 'Show or hide the inspector' },
    { where: 'Budget', keys: '⌥-click an arrow', what: 'Open or shut every group' },
    { where: 'Register', keys: keyLabel('N', mac), what: 'Add a transaction' },
    { where: 'Register', keys: keyLabel('A', mac), what: 'Select every transaction' },
    {
      where: 'Register',
      keys: `C or ${keyLabel('C', mac, true)}`,
      what: 'Mark the selected transactions cleared or uncleared',
    },
    { where: 'Register', keys: keyLabel('K', mac), what: 'Approve the selected transactions' },
    { where: 'Register', keys: mac ? '⌫ or ⌦' : 'Delete', what: 'Delete the selected transactions' },
    { where: 'Amount field', keys: '+ − * /', what: 'Go on from the figure: 40 then +5 makes 45' },
    { where: 'Date field', keys: '↑ ↓ or + −', what: 'A day later or earlier' },
    { where: 'Date field', keys: 'T or .', what: 'Today' },
    { where: 'Date field', keys: 'm M', what: 'The first or last day of the month' },
    { where: 'Date field', keys: 'y Y', what: 'The first or last day of the year' },
    { where: 'Sidebar', keys: '↑ ↓ Home End', what: 'Move between pages, groups and accounts' },
    { where: 'Sidebar', keys: '← →', what: 'Fold or open a group of accounts' },
    { where: 'Sidebar', keys: '⇧F10', what: "An account's menu (Edit, Close)" },
    { where: 'Sidebar edge', keys: '← → Home End', what: 'Make the sidebar narrower or wider' },
    { where: 'Sidebar edge', keys: 'Enter or double-click', what: 'Back to the default width' },
  ];
}
