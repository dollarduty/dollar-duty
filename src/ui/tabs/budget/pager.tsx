import { type ComponentProps, startTransition, useEffect, useState } from 'react';
import { addMonths } from '../../../engine/budget/model';
import { whenStill } from '../../kit/screen-still';
import { MonthView } from './month-view';

/**
 * The Budget list as a pager: this month with the months either side of it already laid out, one
 * scroller-width away, so a swipe shows them under the finger. Only the middle one can be edited.
 * The months either side are drawn after the first frame, once the tab's slide has ended, so opening the tab waits for one month and not three; a
 * finger that lands before then draws them at once, in time for its swipe.
 */
export function BudgetPager({ month, ...rest }: { month: string } & Omit<ComponentProps<typeof MonthView>, 'passive'>) {
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    if (beside) return;
    const cancel = whenStill(() => startTransition(() => setBeside(true)));
    const now = () => setBeside(true);
    document.addEventListener('touchstart', now, { capture: true, passive: true, once: true });
    return () => {
      cancel();
      document.removeEventListener('touchstart', now, { capture: true });
    };
  }, [beside]);
  const have = (m: string) => rest.view.months.some((x) => x.month === m);
  const slots = [addMonths(month, -1), month, addMonths(month, 1)].filter((m) => m === month || (beside && have(m)));
  return (
    <div className="budget-pager" data-month={month}>
      {slots.map((m) => (
        <div
          key={m}
          className={`budget-page ${m < month ? 'before' : m > month ? 'after' : ''}`}
          {...(m === month ? {} : ({ inert: true, 'aria-hidden': 'true' } as object))}
        >
          <MonthView {...rest} month={m} passive={m !== month} />
        </div>
      ))}
    </div>
  );
}
