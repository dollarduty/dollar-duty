// What a press on a report's chart shows: the transactions behind it. The Spending ring's slice and an Income Breakdown
// flow list them on the page; a bar of Spending Trends or Income v. Expense lists them in the side panel, with what
// changed since the month before, and any of them can be left out to see the chart without it.
import { type PointerEvent, type Ref, useEffect, useMemo, useRef, useState } from 'react';
import { roundAmount } from '../../engine/budget/model';
import type { SliceLine } from '../../engine/budget/reports';
import { useTween } from '../../views/tween';
import { useView } from '../data/context';
import { Button, Icon, IconButton } from '../kit';
import { monthName, numericDate } from '../model/months';
import { Money } from '../ui/Money';
import { followLink, hrefFor } from '../ui/router';
import { SidePanel } from '../ui/SidePanel';
import { easeReport, REPORT_MOVE_MS, useMotion } from './motion';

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

/** `leftOut` and `onLeaveOut`: each row has a button that leaves it out of the total shown, and puts it back. */
function SliceRows({
  lines,
  categories,
  leftOut,
  onLeaveOut,
}: {
  lines: SliceLine[];
  categories: boolean;
  leftOut?: ReadonlySet<string>;
  onLeaveOut?: (id: string) => void;
}) {
  const { currency } = useView();
  return lines.map((line) => {
    const to = { page: 'accounts' as const, accountId: line.accountId, txn: line.parentId ?? line.id };
    const detail = [
      numericDate(line.date, currency.dates),
      line.account,
      ...(categories && line.category !== line.payee ? [line.category] : []),
      ...(line.memo ? [line.memo] : []),
    ];
    const isOut = leftOut?.has(line.id);
    return (
      <li key={line.id} data-left-out={isOut || undefined}>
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
        {onLeaveOut && (
          <IconButton
            icon={isOut ? 'eye-off' : 'eye'}
            size={16}
            label={`${isOut ? 'Put back' : 'Leave out'} ${line.payee}`}
            title={isOut ? 'Put back' : 'Leave out'}
            onPress={() => onLeaveOut(line.id)}
          />
        )}
      </li>
    );
  });
}

const sliceTotal = (list: readonly SliceLine[], digits: number): number =>
  roundAmount(
    list.reduce((s, l) => s + l.amount, 0),
    digits,
  );

/**
 * A press outside the chart's parts and the side panel lets the selection go. Only once the press is over: the page
 * widens as the panel goes, and would move a button out from under it.
 */
export function useLetsGo(selected: string | undefined, clear: () => void): (e: PointerEvent) => void {
  const latest = useRef(clear);
  latest.current = clear;
  return (e) => {
    if (selected === undefined || (e.target instanceof Element && e.target.closest('[data-keeps-selection]'))) return;
    window.addEventListener('pointerup', () => setTimeout(() => latest.current()), { once: true });
  };
}

const NONE_OUT: ReadonlySet<string> = new Set();

/**
 * The transactions left out of the part pressed (`pick`), until another is pressed: only the chart is drawn without
 * them. `drawn` is their sum as the chart takes it off, gliding as it changes, and `from` the part it comes off: the one
 * last changed, so that it can glide back once it is no longer pressed.
 */
export function useLeftOut(
  pick: string | undefined,
  lines: SliceLine[],
  part: { month: string; key: string } | null,
) {
  const { currency } = useView();
  const { speed } = useMotion();
  const [out, setOut] = useState<{ pick: string; ids: ReadonlySet<string> } | null>(null);
  if (out && out.pick !== pick) setOut(null);
  const ids = out && out.pick === pick ? out.ids : NONE_OUT;
  const gone = lines.filter((l) => ids.has(l.id));
  const cut = sliceTotal(gone, currency.digits);
  const from = useRef<typeof part>(null);
  if (part && gone.length > 0) from.current = part;
  const drawn = useTween(cut, REPORT_MOVE_MS * speed, 0, undefined, { ease: easeReport });
  return {
    ids,
    set: (next: ReadonlySet<string>) => {
      if (pick !== undefined) setOut({ pick, ids: next });
    },
    any: gone.length > 0,
    cut,
    drawn,
    from: from.current,
  };
}

/** Beside a chart drawn without what is left out: it is a "what if", not the real figure. */
export function WhatIfNote({ what, month, cut, total }: { what: string; month: string; cut: number; total: number }) {
  const { currency } = useView();
  return (
    <div className="dd-trends-what-if">
      <strong>What if, not your real {what}</strong>
      <span>
        {monthName(month, currency.dates)} would be{' '}
        <Money amount={roundAmount(total - cut, currency.digits)} symbol /> instead of <Money amount={total} symbol />
      </span>
      {cut > 0 && <span className="dd-trends-what-if-key">Left out</span>}
    </div>
  );
}

/** Each category whose spending differs between two months' transactions, the biggest change first, up or down. */
function sliceChanges(now: readonly SliceLine[], was: readonly SliceLine[], digits: number) {
  const names = new Map([...was, ...now].map((l) => [l.categoryId ?? '', l.category] as const));
  return [...names]
    .map(([key, label]) => {
      const mine = (l: SliceLine) => (l.categoryId ?? '') === key;
      const a = sliceTotal(now.filter(mine), digits);
      const b = sliceTotal(was.filter(mine), digits);
      return { key, label, now: a, was: b, by: roundAmount(a - b, digits) };
    })
    .filter((c) => c.by !== 0)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
}

/** How far a figure is from the month before's, in words: "$73.00 more than October". */
function Compared({ by, month }: { by: number; month: string }) {
  const { currency } = useView();
  if (currency.sign(by) === 0) return <>Same as {month}</>;
  return (
    <>
      <Money amount={Math.abs(by)} symbol /> {by > 0 ? 'more' : 'less'} than {month}
    </>
  );
}

/** The month before, to compare a part of a bar with. */
export interface SliceBefore {
  month: string;
  lines: SliceLine[];
}

const CHANGES_SHOWN = 5;

/** What changed since the month before: the difference, then the categories behind it, the biggest change first. */
function SliceChanges({ lines, total, before }: { lines: SliceLine[]; total: number; before: SliceBefore }) {
  const { currency } = useView();
  const was = sliceTotal(before.lines, currency.digits);
  const changes = sliceChanges(lines, before.lines, currency.digits);
  // One row left over is shown itself, not as "1 smaller change".
  const shown = changes.length > CHANGES_SHOWN + 1 ? changes.slice(0, CHANGES_SHOWN) : changes;
  const rest = changes.slice(shown.length);
  const delta = (by: number) => (
    <span className="dd-spend-figure dd-trends-delta-text" dir="ltr">
      {by > 0 && '+'}
      <Money amount={by} symbol />
    </span>
  );
  return (
    <section className="dd-surface" aria-label="What changed">
      <header className="dd-spend-tx-head">
        <h2>
          <Compared by={roundAmount(total - was, currency.digits)} month={before.month} />
        </h2>
      </header>
      <ul className="dd-slice-changes">
        {shown.map((c) => (
          <li key={c.key}>
            <span className="dd-spend-row-head">
              <span className="dd-spend-label">{c.label}</span>
              {delta(c.by)}
            </span>
            <span className="dd-spend-tx-detail dd-muted">
              <Money amount={c.was} symbol /> in {before.month}, now <Money amount={c.now} symbol />
            </span>
          </li>
        ))}
        {rest.length > 0 && (
          <li>
            <span className="dd-spend-row-head">
              <span className="dd-spend-label dd-muted">{rest.length} smaller changes</span>
              {delta(
                roundAmount(
                  rest.reduce((s, c) => s + c.by, 0),
                  currency.digits,
                ),
              )}
            </span>
          </li>
        )}
      </ul>
    </section>
  );
}

/** The transactions, the largest first. Any can be left out, to see the total without it: nothing else changes. */
function SliceWhatIf({
  lines,
  total,
  before,
  leftOut,
  onLeftOut,
}: {
  lines: SliceLine[];
  total: number;
  before: SliceBefore | null;
  leftOut: ReadonlySet<string>;
  onLeftOut: (ids: ReadonlySet<string>) => void;
}) {
  const { currency } = useView();
  const sorted = useMemo(() => [...lines].sort((a, b) => b.amount - a.amount), [lines]);
  const gone = lines.filter((l) => leftOut.has(l.id));
  const left = roundAmount(total - sliceTotal(gone, currency.digits), currency.digits);
  const toggle = (id: string) => {
    const next = new Set(leftOut);
    if (!next.delete(id)) next.add(id);
    onLeftOut(next);
  };
  const by = before && roundAmount(left - sliceTotal(before.lines, currency.digits), currency.digits);
  return (
    <section className="dd-surface" aria-label="Transactions">
      <header className="dd-spend-tx-head dd-slice-sum">
        <span className="dd-spend-tx-count">
          {gone.length > 0
            ? `What if: without ${gone.length} of ${lines.length}`
            : `${lines.length} ${lines.length === 1 ? 'transaction' : 'transactions'}`}
        </span>
        <span className="dd-spend-tx-total">
          <Money amount={left} symbol />
        </span>
        <div className="dd-slice-note">
          <span role="status">
            {gone.length === 0 ? (
              'Leave any out to see the total without it'
            ) : before && by !== null ? (
              <Compared by={by} month={before.month} />
            ) : (
              'Your budget stays as it is'
            )}
          </span>
          {gone.length > 0 && (
            <Button variant="bare" className="dd-link" onPress={() => onLeftOut(new Set())}>
              Put all back
            </Button>
          )}
        </div>
      </header>
      <ul className="dd-spend-tx-list">
        <SliceRows
          lines={sorted}
          categories={new Set(lines.map((l) => l.categoryId)).size > 1}
          leftOut={leftOut}
          onLeaveOut={toggle}
        />
      </ul>
    </section>
  );
}

/** A part of a bar in the side panel, docked beside the report as the budget's inspector is: what changed since the
 * month before (null: there is none), then its transactions. */
export function SlicePanel({
  pick,
  title,
  subtitle,
  lines,
  total,
  before,
  leftOut,
  onLeftOut,
  onClose,
}: {
  pick: string;
  title: string;
  subtitle: string;
  lines: SliceLine[];
  total: number;
  before: SliceBefore | null;
  leftOut: ReadonlySet<string>;
  onLeftOut: (ids: ReadonlySet<string>) => void;
  onClose: () => void;
}) {
  return (
    <SidePanel
      className="dd-inspector dd-slice-panel"
      label="Transactions"
      titleId="dd-slice-title"
      title={title}
      subtitle={subtitle}
      asked={0}
      shows={pick}
      onClose={onClose}
    >
      {before && <SliceChanges lines={lines} total={total} before={before} />}
      <SliceWhatIf lines={lines} total={total} before={before} leftOut={leftOut} onLeftOut={onLeftOut} />
    </SidePanel>
  );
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
        <SliceRows lines={lines} categories={categories} />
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
