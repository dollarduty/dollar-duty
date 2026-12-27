// The Spending report's ring: each of the largest rows an arc in its own colour, with rounded corners and a gap of
// surface between, a soft light-to-shade sheen over each, and the rest together in grey. It sweeps round on entrance,
// morphs when the rows change, lifts the hovered arc out, and reads the row out in its centre. Hover and selection
// are shared with the list beside it; the list is the keyboard's way to every row.
import { type ReactNode, useId, useRef, useState } from 'react';
import { useView } from '../data/context';
import { IconButton, Popover } from '../kit';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { type ReportEntrance, type Span, useMorph, useMotion } from './motion';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';

/** How many rows have a colour of their own; the rest are drawn together as "Everything else", in grey. */
export const SLOTS = 7;
export const REST = '__rest';
export const REST_LABEL = 'Everything else';

export interface Slice {
  key: string;
  label: string;
  spent: number;
  /** 1–7 for a colour of its own; 0 for Everything else. */
  slot: number;
}

/** What `slotsFor` remembers between drawings: the colours last given, and to which scope. */
export type SlotMemory = { current: { scope: string; slots: Map<string, number> } | null };

/**
 * Each row's colour slot, following the row and never its rank: a row that stays among the largest keeps its colour when
 * the months, the filters or the sort change, and a row that comes in takes the lowest colour free. `scope` (the lens and
 * the group drilled into) starts the colours afresh. Drawing twice with the same rows gives the same colours.
 */
export function slotsFor(memory: SlotMemory, ranked: string[], scope: string): Map<string, number> {
  const top = ranked.slice(0, SLOTS);
  const before = memory.current?.scope === scope ? memory.current.slots : new Map<string, number>();
  const slots = new Map<string, number>();
  const taken = new Set<number>();
  for (const k of top) {
    const s = before.get(k);
    if (s !== undefined && !taken.has(s)) {
      slots.set(k, s);
      taken.add(s);
    }
  }
  for (const k of top) {
    if (slots.has(k)) continue;
    let s = 1;
    while (taken.has(s)) s++;
    slots.set(k, s);
    taken.add(s);
  }
  // Rows that left the largest keep their colour remembered, so one that comes back gets it again if it is free.
  for (const [k, s] of before) if (!slots.has(k) && ![...slots.values()].includes(s)) slots.set(k, s);
  memory.current = { scope, slots };
  return slots;
}

/** A share in whole percent, as the ring and its tooltip say it: "33%", "<1%". */
export const ringPct = (n: number) => (n > 0 && n < 0.005 ? '<1%' : `${Math.round(n * 100)}%`);
const trim = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const SIZE = 248;
const PAD = 80;
const WIDE = SIZE + PAD * 2;
const RING_COLORS = {
  s0: 'var(--dd-s0)',
  s1: 'var(--dd-s1)',
  s2: 'var(--dd-s2)',
  s3: 'var(--dd-s3)',
  s4: 'var(--dd-s4)',
  s5: 'var(--dd-s5)',
  s6: 'var(--dd-s6)',
  s7: 'var(--dd-s7)',
};

export function SpendingRing({
  slices,
  total,
  lit,
  chosen,
  noun,
  notes,
  entrance,
  onHover,
  onSelect,
}: {
  slices: Slice[];
  total: number;
  lit: string | null;
  chosen: string | null;
  noun: string;
  /** What the total counts besides plain spending, behind the centre's info button. */
  notes: ReactNode | null;
  entrance: ReportEntrance;
  onHover: (k: string | null) => void;
  onSelect: (k: string) => void;
}) {
  const { replay } = useMotion();
  const { currency } = useView();
  const info = useRef<HTMLButtonElement>(null);
  const [reading, setReading] = useState(false);
  const uid = sheenUid(useId());
  const gross = slices.reduce((s, x) => s + x.spent, 0);
  // A share of the TOTAL (net of money back), as the list beside says it; the arcs divide the circle by what was spent.
  const of = total > 0 ? total : gross;
  const target: Record<string, Span> = {};
  let acc = 0;
  for (const s of slices) {
    target[s.key] = [acc / gross, (acc + s.spent) / gross];
    acc += s.spent;
  }
  const { spans, settled } = useMorph(target, entrance.play ? entrance.ms : 0, replay + entrance.run);
  const r = SIZE / 2 - 10;
  const inner = r * 0.64;
  const c = SIZE / 2;
  const angle = (f: number) => -Math.PI / 2 + f * Math.PI * 2;
  // How far a slice stands out, along its middle: its name goes the same way, so the two never touch.
  const moved = (key: string, mid: number) => {
    const out = key === chosen ? 8 : key === lit ? 5 : 0;
    return { transform: `translate(${(Math.cos(mid) * out).toFixed(2)}px, ${(Math.sin(mid) * out).toFixed(2)}px)` };
  };
  // Off the ring (its hole, the names, the corners) nothing is lit. By the ring's own band, not by leaving the slice: a lit
  // slice moves out from under a pointer at its inner edge, and would go back and forth there.
  const onBand = (e: React.MouseEvent) => {
    const box = e.currentTarget.querySelector('svg')?.getBoundingClientRect();
    if (!box) return false;
    const unit = box.width / WIDE;
    const from = Math.hypot(e.clientX - box.left - (c + PAD) * unit, e.clientY - box.top - c * unit) / unit;
    return from >= inner && from <= r;
  };
  const focus = slices.find((s) => s.key === (lit ?? chosen));
  const said = slices.map((s) => `${s.label} ${ringPct(s.spent / of)}`).join(', ');
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover is a mouse extra; the list beside is the keyboard's way to every row
    <div
      className="dd-ring"
      onMouseMove={(e) => !(e.target as Element).closest('.dd-arc') && !onBand(e) && onHover(null)}
      onMouseLeave={() => onHover(null)}
    >
      <svg
        viewBox={`${-PAD} 0 ${WIDE} ${SIZE}`}
        role="img"
        aria-label={`Spending by ${noun}: ${said}`}
        data-dim={lit ? '' : undefined}
      >
        <SheenDefs uid={uid} colors={RING_COLORS} />
        <circle
          className="dd-ring-track"
          data-out={settled || undefined}
          cx={c}
          cy={c}
          r={(r + inner) / 2}
          strokeWidth={r - inner}
          fill="none"
        />
        {slices.map((s) => {
          const [f0, f1] = spans[s.key] ?? [0, 0];
          if (f1 - f0 <= 0.0005) return null;
          const mid = angle((f0 + f1) / 2);
          const d = roundedArc(c, c, r, inner, angle(f0), angle(f1));
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: a mouse extra, as the ring's hover; the list is the keyboard's way
            <g
              key={s.key}
              className="dd-arc"
              data-keeps-selection
              data-slot={s.slot}
              data-lit={s.key === lit || undefined}
              data-chosen={s.key === chosen || undefined}
              data-rest={s.key === REST || undefined}
              style={moved(s.key, mid)}
              onMouseEnter={() => onHover(s.key)}
              onClick={() => onSelect(s.key)}
            >
              <path className="dd-arc-base" d={d} fill={sheenFill(uid, `s${s.slot}`)} />
            </g>
          );
        })}
        {slices
          .filter((s) => s.spent / gross >= 0.08)
          .map((s) => {
            const mid = angle((target[s.key][0] + target[s.key][1]) / 2);
            const x = c + Math.cos(mid) * (r + 14);
            const y = c + Math.sin(mid) * (r + 14);
            return (
              <text
                key={s.key}
                x={x}
                y={y}
                textAnchor={Math.cos(mid) >= 0 ? 'start' : 'end'}
                className="dd-ring-label"
                data-in={settled || undefined}
                data-lit={s.key === lit || s.key === chosen || undefined}
                style={moved(s.key, mid)}
              >
                <tspan x={x} dy="-0.2em" className="dd-ring-name">
                  {trim(s.label, 18)}
                </tspan>
                {/* The amount isolated (U+2066…U+2069), so it reads left to right in any page (CLAUDE.md). */}
                <tspan x={x} dy="1.3em" className="money">
                  {`\u2066${currency.format(s.spent)}\u2069 (${ringPct(s.spent / of)})`}
                </tspan>
              </text>
            );
          })}
      </svg>
      {/* The centre repeats what the hero and the list say, for the eye; only its info button is for everyone. */}
      <div className="dd-ring-centre">
        <div key={focus?.key ?? 'all'} className="dd-ring-centre-in">
          {focus ? (
            <>
              <span className="dd-ring-centre-label" aria-hidden="true">
                {trim(focus.label, 20)}
              </span>
              <span className="dd-ring-centre-figure" aria-hidden="true">
                <Money amount={focus.spent} symbol />
              </span>
              <span className="dd-ring-centre-label" aria-hidden="true">
                <span className="dd-pct">{ringPct(focus.spent / of)}</span> of spending
              </span>
            </>
          ) : (
            <>
              <span className="dd-ring-centre-label" aria-hidden="true">
                Total spending
              </span>
              <span className="dd-ring-centre-figure" aria-hidden="true">
                <EntranceFigure value={total} entrance={entrance} format={(n) => <Money amount={n} symbol />} />
              </span>
            </>
          )}
        </div>
        {/* Outside the keyed centre, so hovering an arc never takes the open note away. */}
        {notes && (
          <>
            <IconButton
              ref={info}
              icon="info-fill"
              size={16}
              label="What the total includes"
              className="dd-ring-info"
              onPress={() => setReading(true)}
            />
            <Popover
              triggerRef={info}
              isOpen={reading}
              onOpenChange={setReading}
              placement="bottom"
              className="dd-ring-notes"
            >
              {notes}
            </Popover>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * An arc of the ring with rounded corners: the shape is drawn 2px inside its place and stroked 4px in its own colour with
 * round joins, so every corner is a 2px round and neighbours keep a gap of surface between.
 */
export function roundedArc(cx: number, cy: number, r: number, ri: number, a0: number, a1: number): string {
  const p = (rad: number, ang: number) =>
    `${(cx + Math.cos(ang) * rad).toFixed(2)} ${(cy + Math.sin(ang) * rad).toFixed(2)}`;
  if (a1 - a0 >= Math.PI * 2 - 0.001) {
    // One row is all of it: a whole band.
    return `M ${p(r, 0)} A ${r} ${r} 0 1 1 ${p(r, Math.PI)} A ${r} ${r} 0 1 1 ${p(r, 0)} M ${p(ri, 0)} A ${ri} ${ri} 0 1 0 ${p(ri, Math.PI)} A ${ri} ${ri} 0 1 0 ${p(ri, 0)} Z`;
  }
  // A gap of constant width, as YNAB's: each edge runs parallel to the slice's bisector, not along a radius, so the gap
  // is as wide at the outer edge as at the inner one (an angular gap tapers, wider outside). 2 units: about 3px.
  const half = 1;
  const edge = (rad: number) => {
    const d = Math.asin(Math.min(1, half / rad));
    let s = a0 + d;
    let e = a1 - d;
    if (e <= s) {
      const m = (a0 + a1) / 2;
      s = m - 0.0005;
      e = m + 0.0005;
    }
    return [s, e] as const;
  };
  const [so, eo] = edge(r);
  const [si, ei] = edge(ri);
  // Soft corners, as YNAB's, drawn in the outline itself: a stroke would round them too, but a translucent sheen over
  // fill and stroke paints twice where they overlap, a rim inside the edge. The radius shrinks for a thin slice.
  const xy = (rad: number, ang: number) => [cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad] as const;
  const side = Math.hypot(...([0, 1].map((i) => xy(r, so)[i] - xy(ri, si)[i]) as [number, number]));
  const k = Math.max(0, Math.min(3, ((eo - so) * r) / 2.2, ((ei - si) * ri) / 2.2, side / 2.2));
  const toward = (from: readonly [number, number], to: readonly [number, number]) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return `${(from[0] + ((to[0] - from[0]) * k) / len).toFixed(2)} ${(from[1] + ((to[1] - from[1]) * k) / len).toFixed(2)}`;
  };
  const [os, oe, ie, is] = [xy(r, so), xy(r, eo), xy(ri, ei), xy(ri, si)];
  const corner = (c: readonly [number, number]) => `${c[0].toFixed(2)} ${c[1].toFixed(2)}`;
  const large = eo - so - (2 * k) / r > Math.PI ? 1 : 0;
  const largeIn = ei - si - (2 * k) / ri > Math.PI ? 1 : 0;
  return [
    `M ${toward(os, is)}`,
    `Q ${corner(os)} ${p(r, so + k / r)}`,
    `A ${r} ${r} 0 ${large} 1 ${p(r, eo - k / r)}`,
    `Q ${corner(oe)} ${toward(oe, ie)}`,
    `L ${toward(ie, oe)}`,
    `Q ${corner(ie)} ${p(ri, ei - k / ri)}`,
    `A ${ri} ${ri} 0 ${largeIn} 0 ${p(ri, si + k / ri)}`,
    `Q ${corner(is)} ${toward(is, os)}`,
    'Z',
  ].join(' ');
}
