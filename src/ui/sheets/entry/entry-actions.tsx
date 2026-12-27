// What can be done with a transaction or a schedule already saved: enter or skip it, review it, reschedule, move, delete.
import { useState } from 'react';
import type { Draft, Scheduled } from '../../../engine/budget/model';
import { REMINDER_WORDS } from '../../../engine/budget/view';
import { unmatchChange } from '../../../engine/edit';
import { failureWords } from '../../../engine/words/problem';
import { approvable, REVIEW, rejectable } from '../../../engine/words/review';
import { useOpenBudget } from '../../context';
import type { Entry } from './use-entry';

/** A reminder's amount as typed, on the side of the account the schedule is kept on. */
const ownAmount = (d: Draft, s: Scheduled) => (d.accountId === s.accountId ? d.amount : -d.amount);

export function ScheduleActions({ entry, schedule }: { entry: Entry; schedule: Scheduled }) {
  const { lists, derived, keep, setSaveFailure } = entry;
  const { lines } = entry.form;
  const budget = useOpenBudget();
  // Whether the schedule only reminds. Set at once, as Enter and Skip are: it is kept beside the budget, not with the form.
  const [remind, setRemind] = useState(Boolean(schedule.remind));
  const [settingRemind, setSettingRemind] = useState(false);
  const chooseRemind = async (id: string, to: boolean) => {
    setSaveFailure('');
    setRemind(to);
    setSettingRemind(true);
    try {
      await budget.setScheduleReminder(id, to);
    } catch (e) {
      setRemind(!to);
      setSaveFailure(failureWords(e));
    } finally {
      setSettingRemind(false);
    }
  };
  return (
    <>
      {lists.scheduleReminders && (
        <>
          <div className="ios-group">
            <label className="ios-row">
              <span className="ios-row-label grow">{REMINDER_WORDS.title}</span>
              <input
                type="checkbox"
                {...{ switch: '' }}
                role="switch"
                aria-checked={!remind}
                checked={!remind}
                disabled={settingRemind}
                onChange={(e) => void chooseRemind(schedule.id, !e.currentTarget.checked)}
              />
            </label>
          </div>
          {remind && <p className="ios-section-footer">{REMINDER_WORDS.off}</p>}
        </>
      )}
      <div className="ios-group">
        <button
          type="button"
          className="ios-row tinted"
          onClick={() =>
            keep({
              enterSchedule: schedule.id,
              today: lists.today,
              ...(remind && !lines && derived.draft && { amount: ownAmount(derived.draft, schedule) }),
            })
          }
        >
          Enter in Register Now
        </button>
        {schedule.frequency !== 'Once' && (
          <button type="button" className="ios-row tinted" onClick={() => keep({ skipSchedule: schedule.id })}>
            Skip This Payment
          </button>
        )}
      </div>
    </>
  );
}

/** The actions on a transaction in the register, each shown only where it can be done. */
export function TransactionActions({ entry }: { entry: Entry }) {
  const { lists, original, schedule, picksAccount, push, keep, dispatch } = entry;
  if (!original) return null;
  return (
    <>
      {!schedule && original.review && (
        <>
          <p className="ios-footnote">{REVIEW[original.review]}</p>
          {approvable(original) && (
            <div className="ios-group">
              <button type="button" className="ios-row tinted" onClick={() => keep({ approve: original.id })}>
                Approve
              </button>
              {/* Desktop's Reject deletes it at once; Undo brings it back. A matched pair is unmatched instead. */}
              {rejectable(original) ? (
                <button type="button" className="ios-row destructive" onClick={() => keep({ remove: original.id })}>
                  Reject
                </button>
              ) : (
                <button type="button" className="ios-row tinted" onClick={() => keep(unmatchChange(original.id))}>
                  Unmatch
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* Desktop's Make recurring (a Monthly schedule like it, from next month) and Move to scheduler (once, on its date, so only for a day ahead). */}
      {!schedule && !original.splitLine && (
        <div className="ios-group">
          <button
            type="button"
            className="ios-row tinted"
            onClick={() => keep({ toSchedule: original.id, move: false, today: lists.today })}
          >
            Make Recurring
          </button>
          {original.date > lists.today && (
            <button
              type="button"
              className="ios-row tinted"
              onClick={() => keep({ toSchedule: original.id, move: true, today: lists.today })}
            >
              Move to Scheduled Transactions
            </button>
          )}
        </div>
      )}

      {/* Desktop's Move to account; a split with a transfer, or one line of one, stays where it is. */}
      {!picksAccount &&
        !original.splitLine &&
        !original.lines?.some((l) => l.transfer) &&
        lists.accounts.some((a) => a.id !== original.accountId && a.id !== original.transferAccountId) && (
          <div className="ios-group">
            <button type="button" className="ios-row tinted" onClick={() => push('move')}>
              Move to Account
            </button>
          </div>
        )}

      {!original.splitLine && (
        <div className="ios-group">
          <button
            type="button"
            className="ios-row destructive"
            onClick={() => dispatch({ type: 'confirmDelete', open: true })}
          >
            {schedule ? 'Delete Scheduled Transaction' : 'Delete Transaction'}
          </button>
        </div>
      )}
    </>
  );
}
