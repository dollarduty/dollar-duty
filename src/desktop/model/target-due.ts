// The target editor's due month on the desktop: when a monthly target asks for one, and the months it offers.
import { addMonths } from '../../engine/budget/model';
import { dueAsked, type TargetForm } from '../../engine/edit';
import { monthName } from './months';

/** Whether the editor asks for a due month: every kind but a plain monthly one, unless that already had one set. */
function dueMonthAsked(form: TargetForm, saved: TargetForm): boolean {
  return form.every !== 'month' || (saved.every === 'month' && !!saved.due);
}

/** The form the editor saves: a monthly target not asked for a due month saves none, so a month left over from another kind never sets its figures unseen. */
export function dueFormToSave(form: TargetForm, saved: TargetForm): TargetForm {
  return dueMonthAsked(form, saved) ? form : { ...form, due: '' };
}

/**
 * The due month picker: whether it is asked, and its choices from `from` three years on, or just the twelve months for a
 * yearly target (keeping a due month already set where its month has gone by, so it stays chosen). Each month is named by
 * the budget's dates; a yearly one names months alone, unless its saved due month is more than a year ahead.
 */
export function dueMonthChoices(
  form: TargetForm,
  saved: TargetForm,
  from: string,
  dates: string,
  choose: string,
): { asked: boolean; options: readonly (readonly [string, string])[] } {
  const yearly = form.every === 'year';
  const due = dueAsked(form.every);
  const months = Array.from({ length: yearly ? 12 : 37 }, (_, i) => addMonths(from, i)).map((m) =>
    yearly && form.due && form.due < m && form.due.slice(5) === m.slice(5) ? form.due : m,
  );
  const options: (readonly [string, string])[] = [
    ...(due === 'optional' || !form.due ? [['', due === 'optional' ? 'No date' : choose] as const] : []),
    ...months.map((m) => [m, monthName(m, dates, !yearly)] as const),
  ];
  if (form.due && !months.includes(form.due)) options.push([form.due, monthName(form.due, dates)]);
  return { asked: dueMonthAsked(form, saved), options };
}
