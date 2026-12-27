// Actual's ScheduleDetails modal on desktop's scheduled transactions: payee (or another account, a transfer), account,
// amount, the date it next comes and how often, category and memo. A schedule keeps its account once made, and a split
// keeps its lines (edited on the register once entered). What it saves is model/schedules.ts's.
import { useState } from 'react';
import { css } from '@emotion/css';
import type { Change } from '../../engine/budget/changes';
import { FREQUENCIES, FREQUENCY_NAMES, type Frequency, type Scheduled } from '../../engine/budget/model';
import { REMINDER_WORDS } from '../../engine/budget/view';
import { useChange, useDevice, useOpenBudget, useView } from '../data/context';
import { isDay, needsCategory, oneTime } from '../../engine/edit';
import { addChange, blankRow, NO_CATEGORY, type NewRow, pickPayee, rowProblem } from '../model/register';
import { rowOf, scheduleChange } from '../model/schedules';
import { CategoryCell, PayeeCell } from '../ui/cell-editors';
import { Button, DayField, Dialog, MoneyField, Stack, Text } from '../kit';
import { failureWords } from '../model/sync-note';

const pickBox = css({
  all: 'unset',
  boxSizing: 'border-box',
  width: '100%',
  height: 32,
  padding: '0 8px',
  borderRadius: 6,
  border: `1px solid var(--d-input-line)`,
  background: 'var(--d-card)',
  color: 'var(--d-text)',
  cursor: 'text',
  display: 'flex',
  alignItems: 'center',
  overflow: 'hidden',
  whiteSpace: 'nowrap',
  ':focus-visible': { borderColor: 'var(--d-focus)' },
});
const pickOpen = css({ '& input': { borderRadius: 4 } });

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Stack style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <Text style={{ color: 'var(--d-text-2)', fontSize: 'var(--fs-small)' }}>{label}</Text>
      {children}
    </Stack>
  );
}

export function ScheduleEditor({ schedule, onClose }: { schedule?: Scheduled; onClose: () => void }) {
  const view = useView();
  const change = useChange();
  const open = useOpenBudget();
  const { settings } = useDevice();
  const [row, setRow] = useState<NewRow>(() =>
    schedule ? rowOf(schedule, view.currency) : blankRow(view.newTransactionAccount, view.today),
  );
  const [frequency, setFrequency] = useState<Frequency>(schedule?.frequency ?? 'Monthly');
  const [inflow, setInflow] = useState(Boolean(schedule && schedule.amount > 0));
  const [picking, setPicking] = useState<'payee' | 'category' | null>(null);
  const [problem, setProblem] = useState('');
  const [asking, setAsking] = useState(false);
  const [remind, setRemind] = useState(Boolean(schedule?.remind));
  const [saving, setSaving] = useState(false);
  const transferTo = row.payee && 'transferTo' in row.payee ? row.payee.transferTo : null;
  const hasCategory = needsCategory(row.accountId, transferTo, view);
  const account = (id: string) => view.accounts.find((a) => a.id === id)?.name ?? '';
  const payeeText = !row.payee
    ? ''
    : 'transferTo' in row.payee
      ? `Transfer : ${account(row.payee.transferTo)}`
      : row.payee.payee.name;
  const categoryText = row.lines
    ? `Split (${row.lines.length})`
    : (view.categories.find((c) => c.id === row.categoryId)?.name ?? '');
  const amountText = inflow ? row.inflow : row.outflow;

  const save = async (anyway = false) => {
    if (saving) return;
    const why = rowProblem(row, view);
    if (why) return setProblem(why);
    const made = scheduleChange(row, frequency, view, schedule);
    if (!made) return;
    // Only the box ticked or cleared: the schedule itself is as it was, so nothing about it is asked again.
    const edited =
      !schedule ||
      frequency !== schedule.frequency ||
      JSON.stringify(row) !== JSON.stringify(rowOf(schedule, view.currency));
    if (edited && made.uncategorized && !anyway) return setAsking(true);
    // Kept beside the budget, not in it, so it is saved first and needs a connection: refused, nothing is saved.
    if (schedule && remind !== Boolean(schedule.remind)) {
      setSaving(true);
      try {
        await open.setScheduleReminder(schedule.id, remind);
      } catch (e) {
        return setProblem(failureWords(e));
      } finally {
        setSaving(false);
      }
    }
    if (edited) done(made.change);
    else onClose();
  };
  const done = (c: Change) => {
    const saved = change(c);
    if (saved.saved) onClose();
    else setProblem(failureWords(saved.problem));
  };
  /** Enters the next occurrence, for the amount typed: a reminder's is often only about what it came to. */
  const enter = (s: Scheduled) => {
    const made = addChange(row, view);
    if (!row.lines && !made) return setProblem(rowProblem(row, view) ?? '');
    done({
      enterSchedule: s.id,
      today: view.today,
      ...(!row.lines && made && 'add' in made.change && { amount: made.change.add.amount }),
    });
  };

  return (
    <Dialog title={schedule ? 'Schedule' : 'New schedule'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Stack style={{ gap: 15 }}>
          <Stack style={{ flexDirection: 'row', gap: 20 }}>
            <Field label="Payee">
              {picking === 'payee' ? (
                <div className={pickOpen}>
                  <PayeeCell
                    initial={payeeText}
                    accountId={row.accountId}
                    transfers={!schedule}
                    onPick={(pick) => {
                      setRow(
                        pick
                          ? {
                              ...pickPayee(
                                row,
                                pick,
                                view,
                                schedule
                                  ? { category: false, memo: false, amount: false }
                                  : settings.prefs.get().autofill,
                              ),
                              ...('transferTo' in pick && { lines: null }),
                            }
                          : { ...row, payee: null },
                      );
                      setPicking(null);
                    }}
                    onCancel={() => setPicking(null)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className={pickBox}
                  aria-label="Payee"
                  disabled={Boolean(schedule?.transferAccountId)}
                  onClick={() => setPicking('payee')}
                >
                  {payeeText || <span style={{ color: 'var(--d-muted)' }}>Payee or account</span>}
                </button>
              )}
            </Field>
            <Field label="Account">
              <select
                aria-label="Account"
                className="k-field"
                value={row.accountId}
                disabled={Boolean(schedule)}
                onChange={(e) =>
                  setRow({ ...row, accountId: e.target.value, payee: transferTo === e.target.value ? null : row.payee })
                }
              >
                {view.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Amount">
              <Stack style={{ flexDirection: 'row', gap: 6 }}>
                <select
                  aria-label="Direction"
                  className="k-field"
                  style={{ width: 100, flexShrink: 0 }}
                  value={inflow ? 'in' : 'out'}
                  disabled={Boolean(row.lines)}
                  onChange={(e) => {
                    const into = e.target.value === 'in';
                    setInflow(into);
                    setRow({ ...row, inflow: into ? amountText : '', outflow: into ? '' : amountText });
                  }}
                >
                  <option value="out">Outflow</option>
                  <option value="in">Inflow</option>
                </select>
                <MoneyField
                  aria-label="Amount"
                  currency={view.currency}
                  value={amountText}
                  disabled={Boolean(row.lines)}
                  onChange={(text) => setRow({ ...row, inflow: inflow ? text : '', outflow: inflow ? '' : text })}
                />
              </Stack>
            </Field>
          </Stack>
          <Stack style={{ flexDirection: 'row', gap: 20 }}>
            <Field label={schedule ? 'Next date' : 'Date'}>
              <DayField
                aria-label="Date"
                dates={view.currency.dates}
                today={view.today}
                value={row.date}
                onChange={(day) => setRow({ ...row, date: day })}
              />
            </Field>
            <Field label="Repeats">
              <select
                aria-label="Repeats"
                className="k-field"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as Frequency)}
              >
                {/* "Once" for a day ahead, or a schedule that already is one, as the phone offers it. */}
                {FREQUENCIES.filter(
                  (f) =>
                    f !== 'Once' ||
                    frequency === 'Once' ||
                    (!schedule && oneTime(row.date, view.today, view.rules) !== 'no'),
                ).map((f) => (
                  <option key={f} value={f}>
                    {FREQUENCY_NAMES[f]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Category">
              {!hasCategory ? (
                <div className={pickBox} style={{ color: 'var(--d-muted)' }}>
                  {transferTo ? 'Transfer' : NO_CATEGORY}
                </div>
              ) : picking === 'category' ? (
                <div className={pickOpen}>
                  <CategoryCell
                    initial={categoryText}
                    onPick={(id) => {
                      setRow({ ...row, categoryId: id });
                      setPicking(null);
                    }}
                    onCancel={() => setPicking(null)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className={pickBox}
                  aria-label="Category"
                  disabled={Boolean(row.lines)}
                  onClick={() => setPicking('category')}
                >
                  {categoryText || <span style={{ color: 'var(--d-muted)' }}>Category</span>}
                </button>
              )}
            </Field>
          </Stack>
          <Field label="Memo">
            <input
              aria-label="Memo"
              className="k-field"
              value={row.memo}
              onChange={(e) => setRow({ ...row, memo: e.target.value })}
            />
          </Field>
          {!schedule && (
            <Text style={{ color: 'var(--d-muted)' }}>
              YNAB4 enters it in the register on each date it comes, from the date above on.
            </Text>
          )}
          {schedule && view.scheduleReminders && (
            <Stack style={{ gap: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, alignSelf: 'flex-start' }}>
                <input type="checkbox" checked={!remind} onChange={(e) => setRemind(!e.target.checked)} />
                {REMINDER_WORDS.title}
              </label>
              {remind && <Text style={{ color: 'var(--d-muted)' }}>{REMINDER_WORDS.off}</Text>}
            </Stack>
          )}
          {asking && (
            <Stack
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                padding: 10,
                borderRadius: 4,
                backgroundColor: 'var(--d-warn-bg)',
                color: 'var(--d-warn-fg)',
              }}
            >
              <Text style={{ flex: 1 }}>Save it without a category?</Text>
              <Button onPress={() => setAsking(false)}>No</Button>
              <Button variant="primary" onPress={() => void save(true)}>
                Save
              </Button>
            </Stack>
          )}
          <Stack
            style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 5 }}
          >
            {problem && <Text style={{ color: 'var(--d-neg-fg)', marginRight: 'auto' }}>{problem}</Text>}
            {schedule?.remind && (
              <Stack style={{ flexDirection: 'row', gap: 8, marginRight: 'auto' }}>
                <Button onPress={() => enter(schedule)}>Enter now</Button>
                {schedule.frequency !== 'Once' && (
                  <Button onPress={() => done({ skipSchedule: schedule.id })}>Skip next date</Button>
                )}
              </Stack>
            )}
            <Button onPress={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" isDisabled={!isDay(row.date) || saving}>
              {schedule ? 'Save' : 'Add'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Dialog>
  );
}
