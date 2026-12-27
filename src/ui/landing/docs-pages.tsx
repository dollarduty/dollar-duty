// The words of the docs (docs.tsx draws them), one entry a page, in the order they are read. A page's id is its address,
// /docs/<id>, and both views' Help opens some of them by it (src/views/help.ts): renaming one breaks links people have.
import { isValidElement, type ReactNode } from 'react';

export interface DocPart {
  /** Absent for what a page says before its first heading. */
  heading?: string;
  body: ReactNode;
}
export interface DocPage {
  id: string;
  title: string;
  /** A picture under the title (src/assets/landing), `*` standing for light or dark. */
  picture?: { file: string; alt: string; width: number; height: number };
  parts: DocPart[];
}
export interface DocGroup {
  name: string;
  pages: DocPage[];
}

export const DOC_GROUPS: DocGroup[] = [
  {
    name: 'Start here',
    pages: [
      {
        id: 'start',
        title: 'Getting started',
        picture: { file: 'budget-desktop-*.png', alt: 'The budget on a computer', width: 2160, height: 1215 },
        parts: [
          {
            heading: 'Sign in with Dropbox',
            body: (
              <p>
                Open <a href="/">dollarduty.org</a> and sign in with Dropbox, where your budget is kept. If you already
                have a YNAB4 budget there, it opens. If you have none, a starter budget is made for you; change, rename
                or delete anything in it.
              </p>
            ),
          },
          {
            heading: 'On an iPhone or iPad',
            body: (
              <p>
                Add Dollar Duty to your Home Screen <em>first</em>: in Safari, tap Share, then Add to Home Screen. Open
                it from its icon and sign in there, so you only sign in once.
              </p>
            ),
          },
          {
            heading: 'Look around first',
            body: (
              <p>
                To look around without signing in, try the <a href="/demo">demo</a>. It uses a made-up budget.
              </p>
            ),
          },
        ],
      },
      {
        id: 'budgeting',
        title: 'Budgeting your money',
        parts: [
          {
            heading: 'Give your money to categories',
            body: (
              <p>
                Add your accounts with the money they hold now. That money is yours to give to categories: type an
                amount beside each one until there is nothing left to give out.
              </p>
            ),
          },
          {
            heading: 'As you spend',
            body: (
              <p>
                When you spend, pick a category, and what it has left goes down. If one runs short, move money from
                another: on a computer, click the category’s balance; on a phone, tap its budgeted amount, then Move
                Money.
              </p>
            ),
          },
          {
            heading: 'Money without a job yet',
            body: (
              <p>
                The money not yet given a category is called <strong>Available to Budget</strong> if your budget uses
                YNAB4’s numbers, and <strong>Ready to Assign</strong> if it uses nYNAB’s.
              </p>
            ),
          },
        ],
      },
    ],
  },
  {
    name: 'Switching to Dollar Duty',
    pages: [
      {
        id: 'ynab',
        title: 'Moving from nYNAB',
        picture: {
          file: 'import/nynab-*.webp',
          alt: 'A plan read from YNAB, before it is imported',
          width: 960,
          height: 852,
        },
        parts: [
          {
            heading: 'Bring your plan over',
            body: (
              <p>
                Choose Import budget…, from the budget’s name at the top on a computer or from Settings on a phone. Pick
                YNAB, then follow the steps to paste an access token. The token goes only to YNAB, and is forgotten once
                your plan is read.
              </p>
            ),
          },
          {
            heading: 'Whose numbers it keeps',
            body: (
              <p>
                Your budget keeps nYNAB’s numbers. If they can’t be kept exactly, you are told why, and can import the
                plan on YNAB4’s numbers instead. This can’t be changed later, but you can import again.
              </p>
            ),
          },
          {
            heading: 'What stays in YNAB',
            body: (
              <p>
                You see what will come across before anything is written. Nothing changes in YNAB, and later changes
                there don’t come over. YNAB’s own “Export plan” spreadsheet won’t work.
              </p>
            ),
          },
        ],
      },
      {
        id: 'actual',
        title: 'Moving from Actual Budget',
        picture: {
          file: 'import/actual-*.webp',
          alt: 'A budget from Actual, before it is imported',
          width: 960,
          height: 1016,
        },
        parts: [
          {
            body: (
              <p>
                In Actual, open Settings and choose Export data. Then choose Import budget… in Dollar Duty, pick Actual
                Budget and add the .zip file. Actual doesn’t say what type each account is, so check those before you
                import. Nothing changes in Actual.
              </p>
            ),
          },
        ],
      },
      {
        id: 'ynab4',
        title: 'Using it alongside YNAB4',
        picture: { file: 'import/ynab4-*.webp', alt: 'A YNAB4 budget found in Dropbox', width: 1360, height: 984 },
        parts: [
          {
            heading: 'One budget, two apps',
            body: (
              <p>
                Dollar Duty opens the same budget folder in Dropbox that YNAB4 does, and joins it as one more device.
                Changes made in either show up in the other after both have synced. Try it on a copy of your budget
                first.
              </p>
            ),
          },
          {
            heading: 'Where the budget has to be',
            body: <p>The budget has to be in Dropbox. One kept only on your computer can’t be opened yet.</p>,
          },
          {
            heading: 'On nYNAB’s numbers',
            body: (
              <p>
                If a budget uses nYNAB’s numbers, YNAB4 can still open it but shows different ones. Some things YNAB4
                has no place for, such as targets, appear only in Dollar Duty.
              </p>
            ),
          },
        ],
      },
    ],
  },
  {
    name: 'Using Dollar Duty',
    pages: [
      {
        id: 'transactions',
        title: 'Adding and importing transactions',
        parts: [
          {
            heading: 'Add or import',
            body: (
              <p>
                Add transactions by hand, or import a CSV, QIF, OFX or QFX file from your bank. On a computer, open the
                account and choose Import transactions… from its menu. On a phone, open the account’s menu and choose
                Import Transactions.
              </p>
            ),
          },
          {
            heading: 'Reconcile',
            body: <p>Reconcile, in the same place, checks an account against your bank’s balance.</p>,
          },
        ],
      },
      {
        id: 'overspending',
        title: 'Overspending and credit cards',
        picture: {
          file: 'carry-desktop-*.png',
          alt: 'A category kept overspent into the next month',
          width: 1984,
          height: 816,
        },
        parts: [
          {
            body: (
              <p>
                The simplest fix is to move money in from another category. If you leave it, what happens next month
                depends on whose numbers the budget uses.
              </p>
            ),
          },
          {
            heading: 'YNAB4’s numbers',
            body: (
              <p>
                The category starts again at zero, and the overspending comes off next month’s Available to Budget. Or
                you can keep it in the category as a negative balance: on a computer, click the balance; on a phone, tap
                the budgeted amount. A payment to a card is a transfer between accounts.
              </p>
            ),
          },
          {
            heading: 'nYNAB’s numbers',
            body: (
              <p>
                The category starts again at zero. Overspending in cash comes off next month’s Ready to Assign;
                overspending on a card becomes card debt. When you spend on a card from a category with money in it,
                that money moves to the card’s payment category, ready for the bill.
              </p>
            ),
          },
        ],
      },
    ],
  },
  {
    name: 'Sync and data safety',
    pages: [
      {
        id: 'sync',
        title: 'Sync, Dropbox and working offline',
        parts: [
          {
            heading: 'Where your budget lives',
            body: (
              <p>
                Your budget lives in your own Dropbox and on your devices. No Dollar Duty server receives it.{' '}
                <a href="/privacy">More on privacy</a>.
              </p>
            ),
          },
          {
            heading: 'Without a connection',
            body: (
              <p>
                You can add transactions offline. They wait on your device and upload when you’re back online. Until
                then, don’t clear the browser’s data.
              </p>
            ),
          },
          {
            heading: 'If something looks out of date',
            body: (
              <p>
                Sync by hand: Sync now in the account menu on a computer, or Settings, then Sync Now on a phone. YNAB4
                has to sync too before it shows your changes.
              </p>
            ),
          },
        ],
      },
      {
        id: 'undo',
        title: 'Undoing, backups and taking your data out',
        parts: [
          {
            heading: 'Undo a change',
            body: <p>Undo takes back your recent changes, one at a time. On a phone it’s in the Budget tab’s menu.</p>,
          },
          {
            heading: 'Go back to an earlier version',
            body: (
              <p>
                To go back further, load a backup from Dropbox: Settings, then Earlier versions on a computer, or Load
                Another Version in the Budget tab’s menu on a phone. Every device then loads that version, and anything
                another device hadn’t synced is lost.
              </p>
            ),
          },
          {
            heading: 'Take your data out',
            body: (
              <p>
                You can export your transactions as CSV or QIF, and your budget as CSV: Settings, then Export on a
                computer, or Export in the Budget and Activity tabs’ menus on a phone.
              </p>
            ),
          },
        ],
      },
    ],
  },
  {
    name: 'Help',
    pages: [
      {
        id: 'numbers',
        title: 'Why a number differs from YNAB or Actual',
        parts: [
          {
            body: (
              <p>
                Your account balances should match. If one doesn’t, please report it. What can differ is how the money
                is budgeted, when an imported budget uses YNAB4’s numbers. After an import on YNAB4’s numbers, a
                computer can walk you through each difference: Settings, then Show how the numbers compare, in the
                browser you imported with.
              </p>
            ),
          },
          {
            heading: 'Later months',
            body: (
              <p>
                nYNAB takes what you assigned in later months from this month’s Ready to Assign. YNAB4 counts it in the
                month you budgeted it.
              </p>
            ),
          },
          { heading: 'Credit cards', body: <p>nYNAB sets money aside in card payment categories. YNAB4 has none.</p> },
          {
            heading: 'Held money and missing categories',
            body: (
              <p>Actual leaves out money held for next month and transactions with no category. YNAB4 counts both.</p>
            ),
          },
        ],
      },
      {
        id: 'contact',
        title: 'Still stuck?',
        parts: [
          {
            body: (
              <p>
                In the app, open Help and choose Report a problem. It shows you exactly what will be sent, and never
                includes your names, amounts or notes. Reports are anonymous, so we read them but can’t reply.
              </p>
            ),
          },
        ],
      },
    ],
  },
];

export const DOC_PAGES: DocPage[] = DOC_GROUPS.flatMap((g) => g.pages);
export const docPage = (id: string): DocPage => DOC_PAGES.find((p) => p.id === id) ?? DOC_PAGES[0];
export const docGroup = (id: string): string => DOC_GROUPS.find((g) => g.pages.some((p) => p.id === id))?.name ?? '';

/** A part's own address on its page: its heading's words, as in /docs/start#sign-in-with-dropbox. */
export const partId = (part: DocPart): string | undefined =>
  part.heading
    ?.toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const textOf = (node: ReactNode): string =>
  Array.isArray(node)
    ? node.map(textOf).join('')
    : isValidElement<{ children?: ReactNode }>(node)
      ? textOf(node.props.children)
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : '';

export interface DocHit {
  page: DocPage;
  part?: DocPart;
}
/** The pages that hold every word of `query`, those whose title does first, then a heading, then the text; each at its part. */
export function searchDocs(query: string, most = 6): DocHit[] {
  const plain = (s: string) => s.toLowerCase().replace(/’/g, "'");
  const wanted = plain(query).split(/\s+/).filter(Boolean);
  if (!wanted.length) return [];
  const has = (s: string) => wanted.every((w) => plain(s).includes(w));
  const hits: (DocHit & { rank: number })[] = [];
  for (const page of DOC_PAGES) {
    const heading = page.parts.find((p) => p.heading && has(p.heading));
    const body = page.parts.find((p) => has(`${p.heading ?? ''} ${textOf(p.body)}`));
    if (has(page.title)) hits.push({ page, rank: 0 });
    else if (heading) hits.push({ page, part: heading, rank: 1 });
    else if (body) hits.push({ page, part: body.heading ? body : undefined, rank: 2 });
    else if (has([page.title, ...page.parts.map((p) => `${p.heading ?? ''} ${textOf(p.body)}`)].join(' ')))
      hits.push({ page, rank: 3 });
  }
  return hits
    .sort((a, b) => a.rank - b.rank)
    .slice(0, most)
    .map(({ page, part }) => ({ page, part }));
}

export const DOCS_PATH = '/docs';
export interface DocPlace {
  page: string;
  part?: string;
}
export const docHref = ({ page, part }: DocPlace): string => `${DOCS_PATH}/${page}${part ? `#${part}` : ''}`;
/** The page an address names. The old help page's links (/help#budgeting, sent on to /docs#budgeting) name it after the #. */
export function docPlace(pathname: string, hash: string): DocPlace {
  const known = (id: string) => DOC_PAGES.some((p) => p.id === id);
  const page = pathname.replace(/^\/docs\/?/, '').replace(/\/$/, '');
  const part = hash.slice(1);
  if (known(page)) return { page, part: docPage(page).parts.some((p) => partId(p) === part) ? part : undefined };
  return { page: known(part) ? part : DOC_PAGES[0].id };
}
