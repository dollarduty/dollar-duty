// What the tour after an nYNAB import says: how YNAB's Ready to Assign became Available to Budget, one step per cause
// (src/engine/import/nynab.ts, report.walks), each pointing at the part of the screen it explains. Shared by the
// desktop's tour and, later, the phone's, so both say the same thing. Amounts are kept apart from the words, so a
// screen can draw each one whole, in a right-to-left page too.
import type { ReadyToAssignWalk, WalkLine } from '../import';

/** Words and amounts in reading order. An amount is drawn by the screen in the budget's currency; `signed` keeps its + or −. */
export type TourText = (string | { amount: number; signed?: boolean })[];

/** Where a step points: the screen finds it, and shows the step on its own when it isn't there. */
export type TourAnchor = 'accounts' | 'available-to-budget' | 'pre-ynab-debt' | 'none';

export interface TourStep {
  id: string;
  anchor: TourAnchor;
  title: string;
  body: TourText;
}

/** What the tour needs from the import, kept with the budget in this browser so it can be shown again. */
export interface ImportTour {
  /** The app it came from, when that isn't YNAB. */
  app?: 'Actual';
  /** How many accounts came out exactly as YNAB has them: all of them, or the import would have been refused. */
  accounts: number;
  walks: ReadyToAssignWalk[];
}

const abs = (n: number) => ({ amount: Math.abs(n) });
const signed = (n: number) => ({ amount: n, signed: true });

/** The app a budget came from, and what it calls its money not yet budgeted. */
export const sourceApp = (app?: 'Actual') =>
  app === 'Actual' ? { name: 'Actual', unbudgeted: 'To Budget' } : { name: 'YNAB', unbudgeted: 'Ready to Assign' };

/** The tour's first title: every account came out exactly as the app it came from has it. */
export const accountsMatchTitle = (app?: 'Actual') => `Your accounts match ${sourceApp(app).name}`;

/** The tour's first body: every account came out exactly as that app has it, and money itself never differs. */
export function accountsMatchBody(accounts: number, app?: 'Actual'): string {
  return `${accounts === 1 ? 'Your account has the same balance' : `All ${accounts} accounts have the same balances`} and the same transactions as in ${sourceApp(app).name}. Any difference you see is in how the money is budgeted, never in the money itself.`;
}

/**
 * The tour's steps for `tour`. `monthName` names a yyyy-mm month; `isZero` says whether an amount rounds to nothing in
 * the budget's currency.
 */
export function importTourSteps(
  tour: ImportTour,
  monthName: (month: string) => string,
  isZero: (n: number) => boolean,
): TourStep[] {
  const { name: app, unbudgeted } = sourceApp(tour.app);
  const steps: TourStep[] = [
    {
      id: 'accounts',
      anchor: 'accounts',
      title: accountsMatchTitle(tour.app),
      body: [accountsMatchBody(tour.accounts, tour.app)],
    },
  ];
  const [walk, next] = tour.walks;
  if (!walk) return steps;
  const month = monthName(walk.month);
  const difference = walk.ours - walk.source;
  if (isZero(difference)) {
    steps.push({
      id: 'same',
      anchor: 'available-to-budget',
      title: 'Available to Budget is the same',
      body: ['Available to Budget for ', month, ' is ', abs(walk.ours), `, what ${app} showed as ${unbudgeted}.`],
    });
  } else {
    steps.push({
      id: 'headline',
      anchor: 'available-to-budget',
      title: 'Why Available to Budget differs',
      body: [
        `${app} showed `,
        abs(walk.source),
        ` ${unbudgeted} for `,
        month,
        '. Here, Available to Budget is ',
        abs(walk.ours),
        ': ',
        abs(difference),
        difference < 0 ? ' less.' : ' more.',
        ' The next steps show where every bit of that comes from.',
      ],
    });
    for (const line of walk.lines) if (!isZero(line.amount)) steps.push(lineStep(line, month, tour.app));
  }
  // What the steps add up to, worked out here again: a remainder is said plainly, never hidden.
  const left = walk.ours - walk.lines.reduce((n, l) => n + l.amount, walk.source);
  const end: TourText = isZero(left)
    ? [
        `${app}’s `,
        abs(walk.source),
        ' and the steps you’ve seen make ',
        abs(walk.ours),
        ', with nothing left unexplained.',
      ]
    : [
        'After these steps, ',
        abs(left),
        ' is still unexplained. That shouldn’t happen: please report it from Help, and don’t rely on Available to Budget until it’s answered.',
      ];
  if (next && !isZero(next.ours - next.source))
    end.push(
      ` In ${monthName(next.month)}, ${app} shows `,
      abs(next.source),
      ' and this budget ',
      abs(next.ours),
      ', for the same reasons.',
    );
  steps.push({
    id: 'end',
    anchor: 'available-to-budget',
    title: isZero(left) ? 'That’s all of it' : 'Something is unexplained',
    body: end,
  });
  return steps;
}

function lineStep(line: WalkLine, month: string, app?: 'Actual'): TourStep {
  const effect: TourText = [' Here: ', signed(line.amount), '.'];
  switch (line.kind) {
    case 'card-payments':
      return {
        id: line.kind,
        anchor: 'available-to-budget',
        title: 'Credit card payment categories',
        body: [
          'YNAB had ',
          signed(line.amount),
          ' in its credit card payment categories in ',
          month,
          '. YNAB4 has no such categories: a card payment is a transfer between your accounts, so that amount isn’t kept apart here.',
          ...effect,
        ],
      };
    case 'pre-ynab-debt':
      return {
        id: line.kind,
        anchor: 'pre-ynab-debt',
        title: 'The debt your cards started with',
        body: [
          'YNAB leaves a card’s starting debt out of the budget. Here it’s in Pre-YNAB Debt, as YNAB4 keeps it: ',
          abs(line.amount),
          ' still to pay off. Budget to it to pay it down; the arrow means its overspending stays in the category instead of coming off next month.',
          ...effect,
        ],
      };
    case 'card-debt':
      return {
        id: line.kind,
        anchor: 'available-to-budget',
        title: 'Card spending without money budgeted',
        body: [
          'YNAB counts ',
          abs(line.amount),
          ' of card debt outside Ready to Assign and pays it from its payment categories. YNAB4 takes card spending that had no money budgeted from Available to Budget, as it does any overspending.',
          ...effect,
        ],
      };
    case 'later-months':
      return {
        id: line.kind,
        anchor: 'available-to-budget',
        title: 'Money budgeted in later months',
        body: [
          'YNAB takes the ',
          abs(line.amount),
          ' you assigned in later months from this month’s Ready to Assign. YNAB4 counts it in the month you budgeted it.',
          ...effect,
        ],
      };
    case 'uncategorized':
      return {
        id: line.kind,
        anchor: 'available-to-budget',
        title: 'Money with no category',
        body: app
          ? [
              `${app} leaves transactions with no category out of the budget. YNAB4 counts them: money spent comes off the next month’s Available to Budget, and money in waits in Uncategorized Transactions. Give them categories to settle it.`,
              ...effect,
            ]
          : [
              'Transactions YNAB had on a category YNAB4 can’t have came in uncategorized, so Uncategorized Transactions holds a different amount here.',
              ...effect,
            ],
      };
    case 'category':
      return {
        id: `category:${line.name}`,
        anchor: 'available-to-budget',
        title: `${line.name ?? 'A category'} differs`,
        body: [
          `${line.name ?? 'This category'} holds a different amount here than in ${sourceApp(app).name}.`,
          ...effect,
        ],
      };
    case 'source-only':
      return {
        id: `source-only:${line.name}`,
        anchor: 'available-to-budget',
        title: `${line.name ?? 'A category'} isn’t here`,
        body: [
          `YNAB had money in ${line.name ?? 'a category'}, which this budget doesn’t have (a deleted category, say); its transactions are uncategorized here.`,
          ...effect,
        ],
      };
    case 'held':
      return {
        id: line.kind,
        anchor: 'available-to-budget',
        title: 'Money you held for later',
        body: [
          `${sourceApp(app).name} kept back the `,
          abs(line.amount),
          ' you held for next month. YNAB4 can’t hold money, so it is in this month’s Available to Budget; leave it there and next month has it all the same.',
          ...effect,
        ],
      };
    case 'source-gap':
      return {
        id: line.kind,
        anchor: 'available-to-budget',
        title: 'A gap in YNAB’s own figures',
        body: [
          'YNAB’s Ready to Assign and categories don’t add up to the money in your accounts, by ',
          abs(line.amount),
          '. Your accounts match YNAB, and this budget’s figures add up to them.',
          ...effect,
        ],
      };
  }
}
