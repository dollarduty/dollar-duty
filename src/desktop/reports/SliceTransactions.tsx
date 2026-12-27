// What the Spending ring's slice and an Income Breakdown flow show when pressed: the transactions behind it.
import { type Ref, useEffect, useRef } from 'react';
import type { SliceLine } from '../../engine/budget/reports';
import { useView } from '../data/context';
import { Button, Icon, IconButton } from '../kit';
import { numericDate } from '../model/months';
import { Money } from '../ui/Money';
import { followLink, hrefFor } from '../ui/router';

/** Escape lets go of what is selected on a report, wherever the keyboard is, but not while typing or in a menu. */
export function useEscapeClears(selected: string | undefined, clear: () => void) {
  const latest = useRef(clear);
  latest.current = clear;
  useEffect(() => {
    if (selected === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        ) ||
          t.isContentEditable)
      )
        return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);
}

/** A list that opens below the window's foot is brought in whole; the chart stays in sight above it. */
export function useBroughtIntoView(picked: string | undefined): Ref<HTMLElement> {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panel.current;
    const page = el?.closest('.dd-spend-page');
    if (!picked || !el || !page) return;
    const box = el.getBoundingClientRect();
    const under = box.bottom - page.getBoundingClientRect().bottom;
    if (under > 0)
      page.scrollBy({
        top: under,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
  }, [picked]);
  return panel;
}

/** The wheel over a list never moves the page. CSS `overscroll-behavior` sees to a list that scrolls; one short enough
 * to fit would hand the wheel on, so there it is stopped here. React's own wheel listener is passive and cannot. */
function useKeepsWheel(): Ref<HTMLUListElement> {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey;
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!zooming && !sideways && el.scrollHeight <= el.clientHeight) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  return list;
}

/** The transactions behind what is selected on a report's chart: newest first, each a compact two-line row that opens its
 * transaction in its account's register, with the selection's figure and total line. `back` names the list it stands in
 * for; without one it is a panel of its own, with a close button. `categories`: each row names its category. */
export function SliceTransactions({
  label,
  lines,
  total,
  categories,
  back,
  onClose,
  onExclude,
  panel,
}: {
  label: string;
  lines: SliceLine[];
  total: number;
  categories: boolean;
  back?: string;
  onClose: () => void;
  onExclude?: () => void;
  panel?: Ref<HTMLElement>;
}) {
  const { currency } = useView();
  const list = useKeepsWheel();
  return (
    <section
      ref={panel}
      className="dd-surface dd-spend-card dd-spend-table dd-spend-transactions"
      aria-label="Transactions"
      data-keeps-selection
    >
      {back && (
        <nav className="dd-crumbs" aria-label="Back to the list">
          <Button variant="bare" className="dd-link" onPress={onClose}>
            <Icon name="chevron-left" size={12} className="dd-mirror" />
            {back}
          </Button>
          {onExclude && (
            <IconButton
              icon="eye-off"
              size={16}
              label={`Exclude ${label}`}
              title="Exclude"
              className="dd-spend-crumb-end"
              onPress={onExclude}
            />
          )}
        </nav>
      )}
      <header className="dd-spend-tx-head">
        <h2>{label}</h2>
        <span className="dd-spend-tx-count">
          {lines.length} {lines.length === 1 ? 'transaction' : 'transactions'}
        </span>
        <span className="dd-spend-tx-total">
          <Money amount={total} symbol />
        </span>
        {!back && <IconButton icon="close" size={12} label="Close" className="dd-spend-tx-close" onPress={onClose} />}
      </header>
      <ul ref={list} className="dd-spend-tx-list" data-scrollbar-in-padding="">
        {lines.map((line) => {
          const to = { page: 'accounts' as const, accountId: line.accountId, txn: line.parentId ?? line.id };
          const detail = [
            numericDate(line.date, currency.dates),
            line.account,
            ...(categories ? [line.category] : []),
            ...(line.memo ? [line.memo] : []),
          ];
          return (
            <li key={line.id}>
              <a href={hrefFor(to)} onClick={followLink(to)} className="dd-spend-tx-row k-layer" data-keeps-selection>
                <span className="dd-spend-row-head">
                  <span className="dd-spend-label">
                    {line.payee}
                    {line.parentId && <span className="dd-muted"> (split)</span>}
                  </span>
                  <span className={line.amount < 0 ? 'dd-spend-figure dd-back' : 'dd-spend-figure'}>
                    <Money amount={line.amount} symbol />
                  </span>
                </span>
                <span className="dd-spend-tx-detail dd-muted">{detail.join(' · ')}</span>
              </a>
            </li>
          );
        })}
      </ul>
      <footer className="dd-spend-tx-foot">
        <span>Total</span>
        <span className="dd-spend-figure">
          <Money amount={total} symbol />
        </span>
      </footer>
    </section>
  );
}
