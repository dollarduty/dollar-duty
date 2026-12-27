// The tour after an nYNAB import: a card beside each part of the Budget page that explains how YNAB's Ready to Assign
// became Available to Budget (engine/words/import-tour.ts says what each step says). It shows once, the first time the
// imported budget opens on the Budget page, and again from Settings. Nothing in it changes the budget.
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { importTourSteps, type TourAnchor, type TourText } from '../../engine/words/import-tour';
import { useOpenBudget, useView } from '../data/context';
import { Button, Popover, Text } from '../kit';
import { monthName } from '../model/months';
import { keptTour, markTour } from './import-tour-store';

/** Each anchor's place on the page; one the page doesn't show leaves its step in the window's middle. */
function anchorOf(anchor: TourAnchor, month: string | undefined): HTMLElement | null {
  if (anchor === 'accounts') return document.querySelector('.dd-side-wrap:not([data-folded]) .dd-side-scroll');
  if (anchor === 'available-to-budget')
    return (
      (month && document.querySelector<HTMLElement>(`.dd-month-card[data-month="${month}"] .dd-month-hero`)) ||
      document.querySelector('.dd-month-hero')
    );
  if (anchor === 'pre-ynab-debt') return document.querySelector('tr.dd-group[data-debt]');
  return null;
}

/** Shown on the Budget page while the open budget has a tour not yet seen, or `replay` asks for it. */
export function ImportTour({ replay, onDone }: { replay?: boolean; onDone?: () => void }) {
  const open = useOpenBudget();
  const { currency, loaded } = useView();
  const kept = useMemo(() => keptTour(open.path), [open.path]);
  const [showing, setShowing] = useState(() => !!kept && (replay || !kept.seen));
  const [at, setAt] = useState(0);
  const steps = useMemo(
    () =>
      kept
        ? importTourSteps(
            kept,
            (m) => monthName(m, currency.dates),
            (n) => currency.sign(n) === 0,
          )
        : [],
    [kept, currency],
  );
  const month = kept?.walks[0]?.month;
  const step = steps[at];

  // The step's anchor, found once the page has drawn it, outlined and scrolled into view.
  const target = useRef<HTMLElement | null>(null);
  const [anchored, setAnchored] = useState(false);
  useEffect(() => {
    if (!showing || !step || !loaded) return;
    const el = anchorOf(step.anchor, month);
    target.current = el;
    setAnchored(!!el);
    if (!el) return;
    el.classList.add('dd-tour-target');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return () => el.classList.remove('dd-tour-target');
  }, [showing, step, loaded, month]);

  const finish = () => {
    markTour(open.path, true);
    setShowing(false);
    onDone?.();
  };
  useEffect(() => {
    if (!showing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!showing || !step || !loaded) return null;
  const last = at === steps.length - 1;
  const card = (
    <div role="dialog" aria-labelledby="dd-tour-title" aria-describedby="dd-tour-body" className="dd-tour-card">
      <Text id="dd-tour-title" style={{ fontWeight: 'var(--fw-semibold)', fontSize: 'var(--fs-heading)' }}>
        {step.title}
      </Text>
      <p id="dd-tour-body" style={{ margin: '6px 0 12px', lineHeight: 'var(--lh-prose)' }}>
        <Words
          text={step.body}
          format={(n, signed) =>
            (signed && currency.sign(n) > 0 ? '+' : '') + currency.format(currency.sign(n) === 0 ? 0 : n)
          }
        />
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ color: 'var(--d-muted)', fontSize: 'var(--fs-caption)', flex: 1 }}>
          {at + 1} of {steps.length}
        </span>
        {!last && <Button onPress={finish}>Skip</Button>}
        {at > 0 && <Button onPress={() => setAt(at - 1)}>Back</Button>}
        <Button variant="primary" autoFocus onPress={() => (last ? finish() : setAt(at + 1))}>
          {last ? 'Done' : 'Next'}
        </Button>
      </div>
    </div>
  );
  if (!anchored) return <div className="dd-tour-alone">{card}</div>;
  return (
    <Popover
      key={step.id}
      isOpen
      isNonModal
      triggerRef={target as RefObject<HTMLElement>}
      placement={step.anchor === 'accounts' ? 'end top' : 'bottom'}
      offset={8}
      className="dd-tour-pop"
    >
      {card}
    </Popover>
  );
}

/** A step's words, each amount drawn whole and kept left-to-right in a right-to-left page. */
function Words({ text, format }: { text: TourText; format: (n: number, signed: boolean) => string }) {
  return text.map((part, i) =>
    typeof part === 'string' ? (
      part
    ) : (
      <bdi
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move
        key={i}
        className="money"
        style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontWeight: 'var(--fw-semibold)' }}
      >
        {format(part.amount, !!part.signed)}
      </bdi>
    ),
  );
}
