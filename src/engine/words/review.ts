// What a transaction for review says (view.ts Transaction.review), the same on the phone and on desktop. Desktop's
// own words: "This transaction was entered by the Scheduler and needs to be reviewed. Click it, review it, and then
// approve or reject (delete) it.".
import type { Transaction } from '../budget/model';

export const REVIEW: Record<NonNullable<Transaction['review']>, string> = {
  scheduled: 'Entered by a schedule. Approve it to keep it, or reject it to delete it.',
  imported: 'Imported. Approve it to keep it, or reject it to delete it.',
  matched: 'Matched to an imported transaction. Approve the match to keep it, or unmatch it to keep both.',
};

/** Whether it can be approved: anything for review, a matched pair included (desktop's Approve keeps the match). */
export const approvable = (t: Pick<Transaction, 'review'>) => Boolean(t.review);

/** Whether Reject (delete) is offered: not for a matched pair, which is unmatched instead. */
export const rejectable = (t: Pick<Transaction, 'review'>) => t.review === 'scheduled' || t.review === 'imported';
