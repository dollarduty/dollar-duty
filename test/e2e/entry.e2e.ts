// What adding and editing a transaction must keep doing, whatever the screen looks like.
// Runs in the page with `?demo&e2e` (development only). Works offline so changes stay waiting to sync, where the
// Activity badge shows them. The tests check only what the screen shows; what each change records is checked by the
// unit tests (test/budget) and the form tests (test/ui).
import {
  isShown,
  onTimeoutDescribe,
  afterEach,
  button,
  dockButton,
  choose,
  expectEqual,
  expectTrue,
  field,
  findButton,
  findText,
  gone,
  run,
  sleep,
  tap,
  test,
  text,
  toggle,
  typeInto,
  useCalculatorKeys,
  waitFor,
  waitingCount,
} from './harness';
import { FLAG_COLORS } from '../../src/ui/kit/flag-colors';

function sheetOpen() {
  return findButton('Close');
}

async function openSheet() {
  await tap(await dockButton(/Transaction$/));
  await waitFor(sheetOpen, 'the sheet');
}

async function closeSheet() {
  if (findButton('Done')) await tap('Done');
  await tap('Close');
  // A sheet with changes asks first; closing it here means letting them go.
  await sleep(100);
  if (findButton('Discard Changes')) await tap('Discard Changes');
  await gone(sheetOpen, 'the sheet');
}

/**
 * Types an amount ("12.50", "100+20") on the app's number pad, opening it first if needed. The pad fills from
 * the right like a till, so each term is typed as its cents: 12.50 as 1 2 5 0, and 20 as 2 0 0 0.
 */
async function enterAmount(amount: string) {
  if (!findButton('Done')) await tap(await button(/^Amount\b/));
  await button('Done');
  const keys = amount.replace(/[^-+]+/g, (term) => (term.includes('.') ? term.replace('.', '') : `${term}00`));
  for (const k of keys) await tap(await button(k === '-' ? '−' : k));
  await tap('Done');
}

async function pickKind(label: 'Spending' | 'Inflow' | 'Transfer') {
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Transaction type"]');
  if (select) return choose(select, label);
  await tap(await button(/^(Spending|Inflow|Transfer)$/));
  await tap(await button(label));
}

/** Opens a row of the form (Payee, Category, Account, From, To) and waits for its page. */
async function openRow(label: string) {
  await tap(await button(new RegExp(`^${label}\\b`)));
  await button('Back');
}

/** Saves the sheet, and waits until the Activity badge counts the new change. */
async function save() {
  const before = waitingCount();
  await tap('Save');
  // With no category Save asks first; these checks save it as it is.
  if (findButton('Save Without Category')) await tap('Save Without Category');
  await gone(sheetOpen, 'the sheet');
  await waitFor(() => waitingCount() > before, 'a change waiting to sync');
}

/** The memo a check saves with, so it finds its own row afterwards. */
const memoed = async (memo: string) => typeInto((await field('Memo')) as HTMLInputElement, memo);

/** Chooses Checking as the account, so the saved row is in its register. */
async function inChecking() {
  await openRow('Account');
  await tap(await button(/^Checking\b/));
}

/** The saved transaction's row in Checking's register, found by its memo, and the words it is read out with. */
async function savedRow(memo: string) {
  await tap(await dockButton('Accounts'));
  if (!findButton(/^Checking/)) await tap(await dockButton('Accounts'));
  await tap(await button(/^Checking/));
  const row = await waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>('.register .reg-row')].find(
        (r) => isShown(r) && r.querySelector('.reg-open')?.getAttribute('aria-label')?.includes(memo),
      ),
    `the saved row "${memo}"`,
  );
  return { row, words: row.querySelector('.reg-open')?.getAttribute('aria-label') ?? '' };
}

onTimeoutDescribe(() => {
  const stack = document.querySelector('ios-nav-stack') as (HTMLElement & { busy?: boolean }) | null;
  const tabs = [...document.querySelectorAll('.tabbar button')]
    .map(
      (b) =>
        `${(b as HTMLElement).innerText.replace(/\s+/g, ' ')}:${isShown(b)}:${JSON.stringify(b.getBoundingClientRect().toJSON())}`,
    )
    .join(' | ');
  if (!stack)
    return `no stack; tabs ${tabs}; modal ${document.querySelector('[aria-modal="true"], .sheet')?.outerHTML.slice(0, 80)}; waiting ${waitingCount()}`;
  const pages = [...stack.children].filter((c) => c.localName === 'ios-page') as HTMLElement[];
  const track = stack.shadowRoot?.querySelector('.track') as HTMLElement | null;
  return `waiting ${waitingCount()}; pages ${pages.map((p) => `${p.dataset.page ?? 'root'}${p.inert ? '(inert)' : ''}@${Math.round(p.getBoundingClientRect().left)}`).join(' ')}, scroll ${track?.scrollLeft}, busy ${String(stack.busy)}, anims ${document
    .getAnimations()
    .map((a) => a.playState)
    .join(',')}`;
});

afterEach(async () => {
  for (let i = 0; i < 4 && findButton('Back'); i++) await tap('Back');
  if (sheetOpen()) await closeSheet();
  if (findButton('Budget')) await tap('Budget');
});

test('spending with a known payee fills in its category', async () => {
  await openSheet();
  await enterAmount('12.50');
  await openRow('Account');
  await tap(await button(/^Checking\b/));
  await openRow('Payee');
  await tap(await button('Shell'));
  await text(/Transportation/);
  await save();
});

test('inflow from a new payee into income', async () => {
  await openSheet();
  await pickKind('Inflow');
  await enterAmount('200');
  await openRow('Payee');
  const name = `Grandma ${Math.random().toString(36).slice(2, 6)}`;
  await typeInto((await field(/payee/i)) as HTMLInputElement, name);
  await tap(await button(`Create “${name}” Payee`));
  await openRow('Category');
  await tap(await button(/^Income for/));
  await save();
});

test('a transfer between budget accounts needs no category', async () => {
  await openSheet();
  await pickKind('Transfer');
  await enterAmount('50');
  await openRow('From');
  await tap(await button(/^Checking\b/));
  await openRow('To');
  await tap(await button(/^Visa\b/));
  expectTrue(!findButton(/^Category\b/), 'no Category row for a transfer between budget accounts');
  await save();
});

test('Transfer Between Accounts on the Payee page makes it a transfer', async () => {
  await openSheet();
  await enterAmount('10');
  await openRow('Account');
  await tap(await button(/^Checking\b/));
  await openRow('Payee');
  await tap(await button('Transfer Between Accounts'));
  await openRow('To');
  await tap(await button(/^Visa\b/));
  await save();
});

test('the number pad adds up sums', async () => {
  await useCalculatorKeys();
  await openSheet();
  await enterAmount('100+20.37');
  await inChecking();
  await memoed('summed');
  await save();
  const { words } = await savedRow('summed');
  expectTrue(words.endsWith('−$120.37'), `the sum is what was saved (${words})`);
});

test('memo, cleared and flag are saved', async () => {
  await openSheet();
  await enterAmount('5');
  await inChecking();
  await memoed('coffee beans');
  await toggle((await field('Cleared')) as HTMLInputElement);
  // The flag is a row of radio discs, each named by its colour.
  await toggle((await field('Red')) as HTMLInputElement);
  await save();
  const { row } = await savedRow('coffee beans');
  expectTrue(row.querySelector('.cleared-dot.on'), 'the saved row is cleared');
  const red = document.createElement('i');
  red.style.background = FLAG_COLORS.Red;
  expectEqual(row.querySelector<HTMLElement>('.flag-dot')?.style.background, red.style.background, 'the saved flag');
});

test('the date can be set to yesterday', async () => {
  await openSheet();
  await enterAmount('1');
  await tap(await button(/^Date\b/));
  await tap(await button('Yesterday'));
  await sleep(400);
  await inChecking();
  await memoed('day before');
  await save();
  const { words } = await savedRow('day before');
  expectTrue(/, Yesterday, /.test(words), `the saved row is dated yesterday (${words})`);
});

// A blank or zero amount saves, as on desktop (test/ui/entry-form.test.ts); a transfer to nowhere does not.
test('Save stays off for a transfer with no To account', async () => {
  await openSheet();
  if (findButton('Done')) await tap('Done');
  await pickKind('Transfer');
  const saveButton = (await button('Save')) as HTMLButtonElement;
  expectTrue(
    saveButton.disabled || saveButton.getAttribute('aria-disabled') === 'true',
    'Save is disabled with no To account',
  );
  await closeSheet();
});

test('closing the sheet keeps nothing', async () => {
  const before = waitingCount();
  await openSheet();
  await enterAmount('9');
  await closeSheet();
  await sleep(200);
  expectEqual(waitingCount(), before, 'waiting after closing');
});

test('category search narrows the list', async () => {
  await openSheet();
  await openRow('Category');
  await typeInto((await field(/categor/i)) as HTMLInputElement, 'trans');
  await waitFor(() => findButton(/^\W*Transportation/) && !findButton(/^\W*Groceries/), 'only Transportation to match');
  await tap(await button(/^\W*Transportation/));
  await text(/Transportation/);
  await closeSheet();
});

test('the account can be changed', async () => {
  await openSheet();
  await enterAmount('3');
  await openRow('Account');
  await tap(await button(/^Visa\b/));
  await save();
});

async function openRegisterEntry(payee: string) {
  await tap(await dockButton('Accounts'));
  // The tab remembers an open account; tapping the tab again goes back to the list.
  if (!findButton(/^Checking/)) await tap(await dockButton('Accounts'));
  await tap(await button(/^Checking/));
  // The row's tap is a button named by its words, payee first (UI-15).
  await tap(await button(new RegExp(`^${payee},`)));
  await waitFor(sheetOpen, 'the edit sheet');
}

test('an existing transaction can be edited', async () => {
  const before = waitingCount();
  await openRegisterEntry('Blue Bottle Coffee');
  await tap(await button(/^Amount\b/));
  // No Clear key on the till pad: Delete shifts the digits back out until the amount is empty.
  for (
    let i = 0;
    i < 14 && !/^Amount, (minus |plus )?\$0\.00$/.test((await button(/^Amount\b/)).getAttribute('aria-label') ?? '');
    i++
  )
    await tap(await button('back'));
  await enterAmount('42');
  await tap('Save');
  await gone(sheetOpen, 'the sheet');
  await waitFor(() => waitingCount() > before, 'the edit waiting to sync');
});

// Each check below uses a transaction or category nothing earlier has changed: a change to something already waiting
// is one entry in the badge, so the count would not rise.
test('deleting asks for confirmation first', async () => {
  const before = waitingCount();
  await openRegisterEntry('Comcast');
  await tap(await button(/Delete Transaction/));
  await sleep(150);
  expectEqual(waitingCount(), before, 'waiting after one tap');
  await tap(await button(/delete/i));
  await waitFor(() => waitingCount() > before, 'the delete waiting to sync');
  await gone(sheetOpen, 'the sheet');
});

test('swiping a transaction left offers Delete, and Delete removes it', async () => {
  const before = waitingCount();
  await tap(await dockButton('Accounts'));
  if (!findButton(/^Checking/)) await tap(await dockButton('Accounts'));
  await tap(await button(/^Checking/));
  const landlords = () =>
    [...document.querySelectorAll<HTMLElement>('.swipe-row')].filter((r) => isShown(r) && /Landlord/.test(r.innerText));
  const row = await waitFor(() => landlords()[0], 'a swipeable Landlord row');
  const rows = landlords().length;
  // A swipe is native scrolling; scroll the row open as a finger would.
  row.scrollLeft = row.scrollWidth;
  await tap(
    await waitFor(
      () =>
        [...row.querySelectorAll<HTMLElement>('.swipe-action')].find(
          (b) => b.innerText.trim() === 'Delete' && isShown(b),
        ),
      'the swiped row’s Delete',
    ),
  );
  await waitFor(() => waitingCount() > before, 'the delete waiting to sync');
  await waitFor(() => landlords().length === rows - 1, 'the deleted row to go');
});

test('an account opens its register and comes back', async () => {
  await tap(await dockButton('Accounts'));
  if (!findButton(/^Checking/)) await tap(await dockButton('Accounts'));
  await tap(await button(/^Checking/));
  await text(/^Working balance$/i);
  await tap(await button(/^Back/));
  await button(/^Checking/);
});

test('tapping Accounts again goes back to the list', async () => {
  await tap(await dockButton('Accounts'));
  if (!findButton(/^Checking/)) await tap(await dockButton('Accounts'));
  await tap(await button(/^Visa/));
  await text(/^Working balance$/i);
  await tap(await dockButton('Accounts'));
  await button(/^Checking/);
});

test('a transaction can be marked cleared from the register', async () => {
  const before = waitingCount();
  await tap(await dockButton('Accounts'));
  if (!findButton(/^Checking/)) await tap(await dockButton('Accounts'));
  await tap(await button(/^Checking/));
  // Transactions still waiting to sync can't be changed; take the first that can.
  const dot = await waitFor(
    () =>
      [...document.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find(
        (b) => /^(Cleared|Uncleared)\. Tap to mark/.test(b.getAttribute('aria-label')!) && !b.disabled && isShown(b),
      ),
    'a cleared button',
  );
  await tap(dot);
  await waitFor(() => waitingCount() > before, 'the cleared change waiting to sync');
});

test('a category can be budgeted on the number pad', async () => {
  const before = waitingCount();
  await tap(await dockButton('Budget'));
  await tap(await button(/^\W*Groceries\b/));
  await button('Done');
  // An amount it is unlikely to have already, so Done records a change.
  const amount = 101 + Math.floor(Math.random() * 800);
  for (const k of String(amount)) await tap(await button(k));
  await tap('Done');
  await waitFor(() => waitingCount() > before, 'the budgeted amount waiting to sync');
  await gone(() => findButton('Done'), 'the number pad');
});

test('a budget change can be undone and redone from the toast', async () => {
  const before = waitingCount();
  await tap(await dockButton('Budget'));
  await tap(await button(/^\W*Transportation\b/));
  await button('Done');
  const amount = 101 + Math.floor(Math.random() * 800);
  for (const k of String(amount)) await tap(await button(k));
  await tap('Done');
  await waitFor(() => waitingCount() === before + 1, 'the change waiting to sync');
  await tap(await button('Undo'));
  // The change never went up (the tests run offline), so undoing it cancels it: nothing of it waits.
  await waitFor(() => waitingCount() === before && findButton('Redo'), 'the change cancelled');
  // A tap on the same toast within 350 ms of Undo is a double tap and does nothing (toast.tsx TAP_GUARD_MS), so Redo
  // comes a moment later, as a person's does.
  await sleep(400);
  await tap(await button('Redo'));
  await waitFor(() => waitingCount() === before + 1, 'the redo waiting to sync');
});

test('Recent Moves lists what was changed and undoes one from there', async () => {
  await tap(await dockButton('Budget'));
  await tap(await button('More'));
  await tap(await button(/^Recent Moves/));
  await tap(await button(/^Undo: /));
  await waitFor(() => findButton(/^Redo: /), 'its Redo');
  await tap('Close');
  await gone(() => findButton(/^Redo: /), 'the sheet');
});

test('Activity shows the currency sign, the cleared mark on the right, and full-width rows', async () => {
  await tap(await dockButton(/^Activity\b/));
  const row = await waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>('.activity .reg-row')].find(
        (r) => r.querySelector('.cleared-dot') && r.querySelector('.amount'),
      ) ?? null,
    'a cleared Activity row',
  );
  const amount = row.querySelector<HTMLElement>('.amount')!;
  const dot = row.querySelector<HTMLElement>('.cleared-dot')!;
  expectTrue(/^[-]?[₹$€£¥]/.test(amount.textContent ?? ''), `the amount has its currency sign (${amount.textContent})`);
  expectTrue(
    dot.getBoundingClientRect().left >= amount.getBoundingClientRect().right,
    'the cleared mark sits to the right of the amount',
  );
  const group = row.closest<HTMLElement>('.ios-group')!;
  expectTrue(
    group.getBoundingClientRect().left <= 0.5,
    `the row starts at the screen edge (${group.getBoundingClientRect().left}px)`,
  );
  expectTrue(
    group.getBoundingClientRect().right >= innerWidth - 0.5,
    `the row ends at the screen edge (${group.getBoundingClientRect().right}px)`,
  );
});

test('Cancel on the number pad keeps the old amount', async () => {
  const before = waitingCount();
  await tap(await button(/^\W*Transportation\b/));
  await button('Done');
  for (const k of '55') await tap(await button(k));
  await tap(await button('Cancel'));
  await gone(() => findButton('Done'), 'the number pad');
  expectEqual(waitingCount(), before, 'waiting after Cancel');
});

test('Settings show the budget and the Dropbox account, with sign-out, and close', async () => {
  await openSettings();
  await waitFor(() => settingsRow('Demo Budget'), 'the budget row');
  // The demo's account is a stand-in, so sign-out is offered as it is in the app (sign-out itself: test/ui/sign-out.test.ts).
  await waitFor(() => findButton(/^Sign Out of Dropbox/i), 'the Sign Out button');
  await tap('Close');
  await gone(() => settingsRow('Demo Budget'), 'the settings');
});

test('the budget list checks the current budget, and picking it goes back', async () => {
  await openSettings();
  await tap(await waitFor(() => settingsRow('Demo Budget'), 'the budget row'));
  const current = await waitFor(
    () => document.querySelector<HTMLElement>('ios-sheet .budget-choice[aria-current="true"]'),
    'the checked budget',
  );
  // Until the push ends both pages are inert and a tap is dropped (as UIKit does), so wait for it to end rather
  // than for a fixed time: on a loaded machine (CI, with other WebKit tests running alongside) it takes longer.
  const stack = current.closest('ios-nav-stack') as (HTMLElement & { busy?: boolean }) | null;
  await waitFor(() => isShown(current) && !stack?.busy, 'the push to the budget list to finish');
  await tap(current);
  await gone(() => document.querySelector('ios-sheet .budget-choice'), 'the budget list');
  await tap('Close');
  await gone(() => settingsRow('Demo Budget'), 'the settings');
});

test('Choose Another Folder lists the Dropbox folders, and tapping one opens it', async () => {
  await openSettings();
  await tap(await waitFor(() => settingsRow('Demo Budget'), 'the budget row'));
  await tap(await waitFor(() => findButton(/^Choose Another Folder/), 'Choose Another Folder'));
  // Until the push ends the list is inert and a tap is dropped (as UIKit does): wait for it to end, as above.
  const folder = await waitFor(() => folderRow('YNAB'), 'the YNAB folder row');
  const stack = folder.closest('ios-nav-stack') as (HTMLElement & { busy?: boolean }) | null;
  await waitFor(() => isShown(folder) && !stack?.busy, 'the push to the folder list to finish');
  await tap(folder);
  await waitFor(
    () => document.querySelector<HTMLElement>('ios-sheet .budget-choice .ios-row-title') && !stack?.busy,
    'the budget in the YNAB folder',
  );
  expectEqual(
    document.querySelector('ios-sheet .budget-choice .ios-row-title')?.textContent,
    'Demo Budget',
    'the budget named in the folder',
  );
});

/** Settings, from the Budget screen's "…" menu. */
async function openSettings() {
  await tap(await dockButton('Budget'));
  await tap(await button('More'));
  await tap(await button(/^Settings/));
}

function folderRow(name: string) {
  return (
    Array.from(document.querySelectorAll<HTMLElement>('ios-sheet .ios-row')).find(
      (r) => r.querySelector('.ios-row-label')?.textContent?.trim() === name,
    ) ?? null
  );
}

function settingsRow(text: string) {
  return (
    Array.from(document.querySelectorAll<HTMLElement>('ios-sheet .ios-row')).find((r) =>
      r.textContent?.includes(text),
    ) ?? null
  );
}

// A run happens once per tab: a browser that reloads a background tab (Safari does) must not start a
// second run that shares this origin's storage with one in progress elsewhere.
const label = new URLSearchParams(location.search).get('e2e') || 'e2e';
const firstLoad = !sessionStorage.getItem(`e2e:${label}`);
sessionStorage.setItem(`e2e:${label}`, '1');

// Then stay offline so nothing uploads and the changes keep waiting to sync.
async function main() {
  await waitFor(() => findButton(/Transaction$/), 'the app to load', 20000);
  // Nothing says "Synced" any more (9b740c26): the first sync is done when Budget shows its list and Available to
  // Budget, with no loading card, no sync line under the month and no refresh spinner.
  await waitFor(
    () =>
      !!document.querySelector('.tab-scroller') &&
      !!findText(/Available to Budget/) &&
      !findText(/Syncing|Loading/) &&
      !document.querySelector('.sync-status, .tab-scroller.refreshing'),
    'the first sync',
    20000,
  );
  await waitFor(() => findButton(/Transaction$/), 'the Budget tab');
  Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });
  await sleep(300);
  await run(label);
}

if (firstLoad) void main();
