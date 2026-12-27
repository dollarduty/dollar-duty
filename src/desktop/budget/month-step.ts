// With several months shown, a step to another slides them across, as a strip moves under a window. Every month's figures,
// card and column words come from where that month was drawn before the step, one month's width for each month stepped, so
// the months still shown are seen to move over and the new one slides in from the edge, under the pinned names or past the
// frame's end. Only what is in the cells moves: the names, the row bands and the lines between stay, as they are the same
// rows. With one month shown nothing moves: it only faded, which said nothing the month strip doesn't, and cost more than
// drawing the new figures.
// Played on the cells on screen, from script: as a mark on the page that CSS animated every cell by, it restyled the whole
// table twice a step, 27ms where this takes 7.
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { monthStep } from '../model/budget-grid';
import { motionEase, motionMs } from '../ui/motion';

/** Where a step's cells come from: the months' width toward the side the new month enters from (mirrored right to left). */
export function stepFrom(way: 'next' | 'before', months: number, monthWidth: number, rtl: boolean): Keyframe {
  return { translate: `${(way === 'next' ? 1 : -1) * (rtl ? -1 : 1) * months * monthWidth}px 0` };
}

/** Plays the slide whenever the first month shown changes, before it is painted, so the new month is never drawn in place first. */
export function useMonthStep(first: string, shown: number, page: RefObject<HTMLElement | null>): void {
  const last = useRef(first);
  const playing = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const moved = monthStep(last.current, first, shown);
    last.current = first;
    const el = page.current;
    // A quick second step starts again from here.
    for (const a of playing.current) a.cancel();
    playing.current = [];
    if (!moved || !el || shown < 2) return;
    const bottom = el.getBoundingClientRect().bottom;
    const width = el.querySelector('td.dd-month-head')?.getBoundingClientRect().width ?? 0;
    const cells = ':scope > :is(td.num, td.dd-month-head, th.dd-col-head) > *';
    // A row above the view is under the pinned header, one below it past the page's end: a move nobody sees costs a frame.
    const seen = [...el.querySelectorAll<HTMLElement>('table.dd-budget tr')].filter((row) => {
      const box = row.getBoundingClientRect();
      return box.bottom > 0 && box.top < bottom;
    });
    const from = stepFrom(moved.way, moved.months, width, getComputedStyle(el).direction === 'rtl');
    const timing = { duration: motionMs('--d-dur-enter'), easing: motionEase('--d-ease-out') };
    const started = seen
      .flatMap((row) => [...row.querySelectorAll<HTMLElement>(cells)])
      .map((cell) => cell.animate([from, {}], timing));
    playing.current = started;
    // The column words leave their own cells while they slide (budget.css).
    el.toggleAttribute('data-step-slide', true);
    void Promise.allSettled(started.map((a) => a.finished)).then(() => {
      if (playing.current === started) el.removeAttribute('data-step-slide');
    });
  }, [first, shown, page]);
}
