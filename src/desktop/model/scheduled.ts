// The schedules the desktop register lists above its transactions, as desktop does and the phone's register
// (accounts-view.tsx) does: an account's own and the transfers into it, each amount signed for this account's side;
// with All accounts every schedule as its own account has it. None while a search or date filter narrows the register
// (they are not transactions yet), and none for a closed account, which takes no new transactions.
import type { BudgetView } from '../../engine/budget/session';
import { type Scheduled, scheduledSide } from '../../engine/budget/model';

export function registerSchedules(
  view: Pick<BudgetView, 'scheduled' | 'hiddenAccounts'>,
  accountId: string | 'all',
  { filtering }: { filtering: boolean },
): { schedule: Scheduled; amount: number; payee: string }[] {
  if (filtering) return [];
  if (accountId === 'all')
    return view.scheduled.map((schedule) => ({ schedule, amount: schedule.amount, payee: schedule.payee }));
  if (view.hiddenAccounts.some((a) => a.id === accountId)) return [];
  return view.scheduled
    .filter((s) => s.accountId === accountId || s.transferAccountId === accountId)
    .map((schedule) => ({ schedule, ...scheduledSide(schedule, accountId) }));
}
