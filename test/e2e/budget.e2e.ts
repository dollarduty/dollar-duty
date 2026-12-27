// What the Budget screen's pager and display controls must keep doing: only the month in the middle can be reached,
// Hide Amounts masks every figure, progress bars change the group headers, and Views keeps desktop's group totals.
// Runs in the page with `?demo&e2e=budget` (development only), in Safari in the iOS Simulator or any browser.
// The transaction flows and the number pad are in entry.e2e.ts.
import {
  afterEach,
  button,
  expectEqual,
  expectTrue,
  findButton,
  findText,
  run,
  sleep,
  tap,
  test,
  useCalculatorKeys,
  waitFor,
  waitingCount,
} from './harness';

/** The month in the middle of the pager: the one a person can touch. The months either side are inert copies a page away. */
const middle = () => document.querySelector<HTMLElement>('.budget-page:not(.before):not(.after)');

/** Opens the "…" menu and taps an item, whose name may be followed by a line of explanation. */
async function menu(item: string | RegExp) {
  await tap(await button('More'));
  await tap(await button(typeof item === 'string' ? new RegExp(`^${item}( |$)`) : item));
  await sleep(100);
}

/** Types an amount into the Budgeted cell of the nth category row on the number pad. */
async function assign(nth: number, keys: string) {
  const row = await waitFor(
    () => [...document.querySelectorAll<HTMLElement>('.cat-row')].filter((r) => !r.closest('[inert]'))[nth],
    `category row ${nth}`,
  );
  await tap(row);
  await button('Done');
  for (const k of keys) await tap(await button(k));
  await tap('Done');
  await sleep(150);
}

afterEach(async () => {
  const sheet = findButton('Close');
  if (sheet) await tap(sheet);
});

test('only the month in the middle can be reached; the months either side are inert', async () => {
  await waitFor(middle, 'the month in the middle');
  await waitFor(
    () => document.querySelector('.budget-page.before, .budget-page.after'),
    'the neighbouring month, drawn once the screen is still',
  );
  const pages = [...document.querySelectorAll<HTMLElement>('.budget-page')];
  expectTrue(pages.length >= 2, `the neighbouring month is laid out (${pages.length} pages)`);
  for (const p of pages) {
    const reachable = !p.hasAttribute('inert') && p.getAttribute('aria-hidden') !== 'true';
    expectEqual(reachable, p === middle(), `page ${p.className}: reachable only when in the middle`);
  }
});

test('Hide Amounts masks every figure on the Budget screen, and Show Amounts brings them back', async () => {
  await menu('Hide Amounts');
  const shown = middle()!;
  expectTrue(!/\d/.test(shown.innerText), `no digits on screen: ${shown.innerText.slice(0, 80)}`);
  const labels = [...shown.querySelectorAll('[aria-label],[title]')]
    .map((e) => `${e.getAttribute('aria-label') ?? ''}${e.getAttribute('title') ?? ''}`)
    .join(' ');
  const counted = [...shown.querySelectorAll('[aria-label],[title]')]
    .map((e) => `${e.getAttribute('aria-label') ?? ''}${e.getAttribute('title') ?? ''}`)
    .filter((t) => /\d/.test(t));
  expectTrue(!/\d/.test(labels), `no digits in labels: ${counted.slice(0, 3).join(' | ')}`);
  await menu(/^(Show|Hide) Amounts/);
  expectTrue(/\d/.test(middle()!.innerText), 'the figures are back');
});

test('Show Progress Bars keeps the Budgeted and Balance columns, and back', async () => {
  const header = () => middle()!.querySelector<HTMLElement>('.cat-group')!;
  expectTrue(
    /Budgeted/.test(header().innerText) && /Available/.test(header().innerText),
    'Budgeted and Available columns to start with',
  );
  // The bars are on by default now, so the first toggle hides them.
  await menu(/^(Show|Hide) Progress Bars/);
  expectTrue(
    /Budgeted/.test(header().innerText) && /Available/.test(header().innerText),
    'Budgeted and Available columns without bars',
  );
  await menu(/^(Show|Hide) Progress Bars/);
  expectTrue(
    middle()!.querySelector('.cats.bars, .cat-row.with-bar, .bar') !== null ||
      /bars/.test(middle()!.querySelector('.cats')?.className ?? ''),
    'rows draw their bars',
  );
  expectTrue(/Budgeted/.test(header().innerText), 'the columns come back');
});

test('Views: Overspent keeps only overspent categories, and the group totals stay the desktop’s', async () => {
  const totals = () =>
    [...middle()!.querySelectorAll('.cat-group')].map((g) => (g as HTMLElement).innerText.replace(/\s+/g, ' '));
  const before = totals();
  await tap(await button('Views'));
  await tap(await button(/^Overspent/));
  await sleep(200);
  const close = findButton('Close');
  if (close) await tap(close);
  await sleep(200);
  const after = totals();
  // A group that is still listed shows the same totals as before: filters hide rows, never change numbers.
  for (const header of after) expectTrue(before.includes(header), `group header unchanged by the view: ${header}`);
  expectTrue(!findText(/^Rent\/Mortgage$/), 'a category that is not overspent is hidden');
});

test('Available to Budget keeps its label on one line when the amount is long', async () => {
  // The Views check above left the Overspent view on; this test needs every category row.
  await tap(await button(/^Views/));
  await tap(await button(/^All/));
  await sleep(150);
  const closed = findButton('Close');
  if (closed) await tap(closed);
  await sleep(150);

  await useCalculatorKeys();
  const before = waitingCount();
  // The pad fills from the right, as on a till: − then 4402012 takes 44,020.12 off the budgeted amount.
  await assign(0, '−4402012');
  await waitFor(() => waitingCount() === before + 1, 'the long budget amount');
  const page = middle()!;
  const pill = page.querySelector<HTMLElement>('.atb')!;
  const amount = page.querySelector<HTMLElement>('.atb-amount')!;
  const label = page.querySelector<HTMLElement>('.atb-label')!;
  await waitFor(() => (amount.textContent ?? '').replace(/\D/g, '').length >= 6, 'the long amount to reach the pill');
  const gap = label.getBoundingClientRect().left - amount.getBoundingClientRect().right;
  expectTrue(
    label.getBoundingClientRect().height < 30,
    `the label stays on one line (${label.getBoundingClientRect().height}px)`,
  );
  expectTrue(gap >= 18, `the money keeps clear of the label (${gap}px)`);
  // By geometry, not scrollWidth: WebKit counts the pill's own left offset into its scrollWidth.
  const box = pill.getBoundingClientRect();
  const outside = [...pill.querySelectorAll('*')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1);
  });
  expectTrue(
    outside.length === 0,
    `the pill does not overflow (${outside.map((e) => e.getAttribute('class')).join(', ')})`,
  );

  // Put it back through the menu's Undo (a budgeted amount is a quiet change: no toast), so the next checks start where this one did.
  await tap(await button('More'));
  await tap(
    await waitFor(
      () =>
        [...document.querySelectorAll<HTMLElement>('.bar-menu-item')].find((b) => /^Undo\b/.test(b.innerText)) ?? null,
      'Undo in the menu',
    ),
  );
  await waitFor(() => waitingCount() === before, 'the long budget amount undone');
});

test('the menu Undo takes back the newest change still in effect', async () => {
  const before = waitingCount();
  await assign(1, '3');
  await waitFor(() => waitingCount() === before + 1, 'a change for the menu to undo');
  await tap(await button('More'));
  const item = await waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>('.bar-menu-item')].find((b) => /^Undo\b/.test(b.innerText)) ?? null,
    'Undo in the menu',
  );
  expectTrue(!item.hasAttribute('disabled'), 'Undo is offered while there is a change to take back');
  await tap(item);
  await waitFor(() => waitingCount() === before, 'the menu undo');
});

test('Open Budgets in the menu lists the budgets and checks the open one', async () => {
  await menu('Open Budgets');
  const current = await waitFor(
    () => document.querySelector<HTMLElement>('ios-sheet .budget-choice[aria-current="true"]'),
    'the checked budget',
  );
  expectTrue(/Demo Budget/.test(current.innerText), `the open budget is checked (${current.innerText})`);
  await tap(await button('Close'));
  await waitFor(() => !document.querySelector('ios-sheet'), 'the budget sheet to close');
});

// Move Money comes out from behind the category row (the demo's Rent/Mortgage).
test('Move Money closes from the top-left X, with no Cancel', async () => {
  const action = await waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>('.budget-page:not([inert]) .cat-swipe')]
        .find((w) => /^\W*Rent\/Mortgage\b/.test(w.querySelector<HTMLElement>('.cat-row')?.innerText.trim() ?? ''))
        ?.querySelector<HTMLElement>('.cat-swipe-action') ?? null,
    'the Move Money action on Rent/Mortgage',
  );
  await tap(action);
  await waitFor(() => findButton('Close'), 'the Move Money X');
  expectTrue(!findButton('Cancel'), 'no Cancel on the Move Money sheet');
  // The list to pick from is open from the start, over the sheet.
  await tap(await button('Close list'));
  await tap(await button('Close'));
  await waitFor(() => !findButton('Close'), 'the Move Money sheet to close');
});

test('the Activity badge counts what is waiting on the phone, whichever screen made the change', async () => {
  const label = () =>
    [...document.querySelectorAll('.tabbar button')]
      .map((b) => b.getAttribute('aria-label') ?? '')
      .find((l) => l.startsWith('Activity')) ?? '';
  const agrees = (what: string, n: number) => {
    expectEqual(waitingCount(), n, `badge after ${what}`);
    expectEqual(label(), n ? `Activity ${n}, waiting to sync` : 'Activity', `label after ${what}`);
  };
  // The previous check left the Overspent view on; show every category again.
  if (!findButton(/^All/)) await tap(await button(/^Views/));
  await tap(await button(/^All/));
  await sleep(200);
  for (let i = 0; i < 3 && findButton('Close'); i++) {
    await tap(findButton('Close')!);
    await sleep(300);
  }
  const start = waitingCount();
  await assign(0, '5');
  await waitFor(() => waitingCount() === start + 1, 'the badge to count the first change');
  agrees('the first change', start + 1);
  await assign(1, '7');
  await waitFor(() => waitingCount() === start + 2, 'the badge to count the second category');
  // The same category changed again is still one thing waiting.
  await assign(0, '9');
  await sleep(200);
  agrees('two categories, one of them changed again', start + 2);
});

if (!sessionStorage.getItem('e2e:budget')) {
  sessionStorage.setItem('e2e:budget', '1');
  void (async () => {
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
    await run('budget');
  })();
}

test('the bar tucks away on the way down, and is back when every group is collapsed or at the top', async () => {
  const dock = () => document.querySelector<HTMLElement>('.dock')!;
  const list = () => document.querySelector<HTMLElement>('.tab-scroller')!;
  const scrollTo = async (top: number) => {
    if (list().scrollTop === top) return;
    // Each step is a scroll event of its own: on a slow machine two steps in one frame would be told as one, and the
    // first on a list only says where it starts.
    const told = new Promise((done) => list().addEventListener('scroll', done, { once: true }));
    list().scrollTop = top;
    await Promise.race([told, sleep(4000)]);
  };
  await waitFor(middle, 'the month in the middle');
  await scrollTo(200);
  await scrollTo(400);
  await waitFor(() => dock().classList.contains('away'), 'the bar to tuck away as the list scrolls down');
  await menu('Collapse All');
  await sleep(600); // the groups close on their spring, and the list has nothing left to scroll to
  expectTrue(
    !dock().classList.contains('away'),
    `the bar is back with every group collapsed (scrollTop ${list().scrollTop})`,
  );
  await menu('Expand All');
  await scrollTo(0);
  await waitFor(() => !dock().classList.contains('away'), 'the bar to be back at the top');
});
