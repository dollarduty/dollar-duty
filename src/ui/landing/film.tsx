// One workflow, played in the app's own screens: a screen, where the camera looks, and where the finger lands before the
// next one. The screens and the places a finger lands are made together,
// from the real app, so a film follows the app's look. Sizes are shares of the stage, so it fills any card.
import { type CSSProperties, useEffect, useState } from 'react';
import bought from '../../assets/landing/purchase/purchase.json';
import type { SketchName } from './sketch';
import places from '../../assets/landing/workflows/workflows.json';

const FILES = import.meta.glob<string>(
  [
    '../../assets/landing/workflows/*.webp',
    '../../assets/landing/purchase/*.webp',
    '../../assets/landing/import/*.webp',
    '../../assets/landing/reports/*.webp',
  ],
  { eager: true, import: 'default', query: '?url' },
);

/** One of the app's screens in both themes; the stylesheet shows the one that matches the page's. */
export const Screen = ({ path, alt = '', w, h }: { path: string; alt?: string; w: number; h: number }) => (
  <>
    {(['light', 'dark'] as const).map((k) => {
      const src = FILES[`../../assets/landing/${path}-${k}.webp`];
      if (!src) throw new Error(`landing: src/assets/landing/${path}-${k}.webp is missing`);
      return (
        <img
          key={k}
          className={`landing-pic-${k}`}
          src={src}
          alt={alt}
          width={w}
          height={h}
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      );
    })}
  </>
);

interface Beat {
  frame: string;
  /** How long it is shown, in ms. */
  lasts: number;
  /** What the camera centres on, in the screen's own pixels, and how close it is. */
  look: [x: number, y: number, close: number];
  /** Where a finger lands. */
  tap?: number[] | null;
}
export interface Workflow {
  id: string;
  /** The drawing over the row while it is chosen. */
  sketch: SketchName;
  /** Its button's name. */
  name: string;
  title: string;
  body: string;
  device: 'phone' | 'desktop';
  w: number;
  h: number;
  beats: Beat[];
}

const { cover, months, target } = places;
const PHONE = { device: 'phone', w: 390, h: 844 } as const;
const KEYS = ['4', '2', '1', '8'] as const;
const AFTER = 'purchase/after';
export const WORKFLOWS: Workflow[] = [
  {
    ...PHONE,
    id: 'purchase',
    sketch: 'groceries',
    name: 'Add a purchase',
    title: 'Add it before you leave the shop',
    body: 'Type what you paid. A payee you know brings its category.',
    beats: [
      { frame: 'purchase/typed-0', lasts: 1100, look: [195, 422, 1] },
      // Near enough to read, with the amount and the keys both in view.
      ...KEYS.map(
        (key, n): Beat => ({
          frame: `purchase/typed-${n + 1}`,
          lasts: n === KEYS.length - 1 ? 800 : 350,
          look: [195, 440, 1.1],
          tap: bought.taps[key],
        }),
      ),
      { frame: 'purchase/filled', lasts: 800, look: [195, 440, 1.1], tap: bought.taps.done },
      { frame: 'purchase/filled', lasts: 500, look: [195, 580, 1.25], tap: bought.taps.save },
      // Long enough to read what is left.
      { frame: AFTER, lasts: 4000, look: [195, 540, 1.7] },
    ],
  },
  {
    ...PHONE,
    id: 'cover',
    sketch: 'cover',
    name: 'Cover overspending',
    title: 'Overspent? Move the money',
    body: 'Take it from a category with some to spare, and the red is gone.',
    beats: [
      { frame: 'workflows/cover-0', lasts: 1500, look: [195, 422, 1] },
      { frame: 'workflows/cover-0', lasts: 420, look: [195, 422, 1], tap: cover.taps[0] },
      { frame: 'workflows/cover-1', lasts: 1000, look: [195, 380, 1.3] },
      { frame: 'workflows/cover-1', lasts: 420, look: [195, 380, 1.3], tap: cover.taps[1] },
      { frame: 'workflows/cover-2', lasts: 1300, look: [195, 440, 1] },
      { frame: 'workflows/cover-2', lasts: 420, look: [195, 440, 1], tap: cover.taps[2] },
      { frame: 'workflows/cover-3', lasts: 1500, look: [195, 422, 1] },
      { frame: 'workflows/cover-3', lasts: 420, look: [195, 422, 1], tap: cover.taps[3] },
      { frame: 'workflows/cover-4', lasts: 3400, look: [195, 340, 1.6] },
    ],
  },
  {
    ...PHONE,
    id: 'target',
    sketch: 'fill',
    name: 'Set a target',
    title: 'Give a category a target',
    body: 'Say what it needs each month, and one tap budgets the rest.',
    beats: [
      { frame: 'workflows/target-0', lasts: 1400, look: [195, 422, 1] },
      // Held, not tapped: the ring stays as long as a finger would.
      { frame: 'workflows/target-0', lasts: 700, look: [195, 422, 1], tap: target.taps[0] },
      { frame: 'workflows/target-1', lasts: 1200, look: [195, 422, 1] },
      { frame: 'workflows/target-1', lasts: 420, look: [195, 422, 1], tap: target.taps[1] },
      { frame: 'workflows/target-2', lasts: 1000, look: [195, 250, 1.3] },
      { frame: 'workflows/target-2', lasts: 420, look: [195, 250, 1.3], tap: target.taps[2] },
      { frame: 'workflows/target-3', lasts: 1200, look: [195, 250, 1.3] },
      { frame: 'workflows/target-3', lasts: 420, look: [195, 250, 1.3], tap: target.taps[3] },
      { frame: 'workflows/target-4', lasts: 1800, look: [195, 260, 1.3] },
      { frame: 'workflows/target-4', lasts: 420, look: [195, 260, 1.3], tap: target.taps[4] },
      { frame: 'workflows/target-5', lasts: 3400, look: [195, 230, 1.5] },
    ],
  },
  {
    id: 'months',
    sketch: 'ahead',
    name: 'Plan ahead',
    title: 'Plan the months side by side',
    body: 'Budget December while November is still in front of you.',
    device: 'desktop',
    w: months.w,
    h: months.h,
    beats: [
      { frame: 'workflows/months-0', lasts: 1300, look: [720, 450, 1] },
      { frame: 'workflows/months-0', lasts: 420, look: [720, 450, 1], tap: months.taps[0] },
      { frame: 'workflows/months-1', lasts: 900, look: [720, 450, 1] },
      { frame: 'workflows/months-1', lasts: 420, look: [720, 450, 1], tap: months.taps[1] },
      { frame: 'workflows/months-2', lasts: 1300, look: [860, 330, 1.3] },
      { frame: 'workflows/months-2', lasts: 420, look: [860, 330, 1.3], tap: months.taps[2] },
      { frame: 'workflows/months-3', lasts: 1500, look: [880, 230, 1.8] },
      { frame: 'workflows/months-4', lasts: 3400, look: [880, 230, 1.8] },
    ],
  },
];

export const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const share = (n: number, of: number) => `${(n / of) * 100}%`;

/** How long the app's toast waits, then takes to count (ui/shell/toast.tsx). */
const WAIT = 250;
const COUNT = 600;
/** The toast's figure, counting down as it does in the app after a save. */
function Counting() {
  const { left, top, width, height, from, to } = bought.pill;
  const [amount, setAmount] = useState(() => (still() ? to : from));
  useEffect(() => {
    if (still()) return;
    let id = 0;
    let began = 0;
    const step = (now: number) => {
      began ||= now;
      const done = Math.min(1, Math.max(0, now - began - WAIT) / COUNT);
      setAmount(done === 1 ? to : from + (to - from) * (1 - (1 - done) ** 3));
      if (done < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [from, to]);
  return (
    <span
      className={`avail pos toast-pill landing-film-pill ${amount === to ? 'landed' : ''}`}
      style={{
        left: share(left, PHONE.w),
        top: share(top, PHONE.h),
        width: share(width, PHONE.w),
        height: share(height, PHONE.h),
      }}
    >
      <bdi className="money">${amount.toFixed(2)}</bdi>
    </span>
  );
}

/** Plays `of` over and over while `playing`; with reduced motion it starts out resting on its end. Hidden from a screen
 *  reader: the words under it say what it shows. */
export function Film({ of, playing }: { of: Workflow; playing: boolean }) {
  const [i, setI] = useState(() => (still() ? of.beats.length - 1 : 0));
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setI((i + 1) % of.beats.length), of.beats[i].lasts);
    return () => clearTimeout(timer);
  }, [playing, i, of]);
  const beat = of.beats[i];
  const [x, y, close] = beat.look;
  const camera = {
    '--x': share(of.w / 2 - x, of.w),
    '--y': share(of.h / 2 - y, of.h),
    '--close': close,
    '--ratio': of.w / of.h,
  } as CSSProperties;
  return (
    <div className="landing-film landing-stage" data-device={of.device} dir="ltr" aria-hidden="true">
      <div className="landing-film-device" style={camera}>
        {of.device === 'desktop' && (
          <div className="landing-win-bar">
            <i />
            <i />
            <i />
          </div>
        )}
        <div className="landing-film-screen">
          {[...new Set(of.beats.map((b) => b.frame))].map((frame) => (
            <div
              key={frame}
              className="landing-film-frame"
              data-frame={frame.split('/')[1]}
              data-on={frame === beat.frame || undefined}
            >
              <Screen path={frame} w={of.w} h={of.h} />
              {frame === AFTER && beat.frame === AFTER && <Counting />}
            </div>
          ))}
          {beat.tap && (
            <i
              key={i}
              className="landing-film-tap"
              style={{ left: share(beat.tap[0], of.w), top: share(beat.tap[1], of.h) }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
