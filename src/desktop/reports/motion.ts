// The reports' motion: one speed for everything (0 is off; reduced motion is off too), one shared entrance duration and
// easing for every report's headline, chart and list, played once per session when a report first opens (a module-level
// set remembers what has played, so returning to a report is instant, and changing what it shows never replays it), the
// ring's morph that carries each row's arc from where it was to where it now is, and FLIP for rows that move.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useTween } from '../../views/tween';

export interface Motion {
  /** How long things take, times the app's own durations: 1 as designed, 2.5 slowed to watch, 0 none. */
  speed: number;
  /** Goes up by one on Replay: the entrance runs again. */
  replay: number;
}
export const MotionContext = createContext<Motion>({ speed: 1, replay: 0 });
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export function useMotion(): Motion {
  const m = useContext(MotionContext);
  return reduced() ? { ...m, speed: 0 } : m;
}

/** The one duration of every report entrance, in ms, before the motion speed scales it. */
export const REPORT_ENTER_MS = 700;
/** How long the ring's arcs and a chart's bars glide to new figures once the report is open, in ms, before the motion
 * speed scales it. */
export const REPORT_MOVE_MS = 250;
/** The one ease of every report entrance, for Recharts and reports.css; the same curve runs the count-ups. */
export const REPORT_ENTER_EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/** REPORT_ENTER_EASE as progress (0–1) -> eased progress, so count-ups and morphs land in step with charts and CSS. */
export function easeReport(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  // cubic-bezier(0.2, 0, 0, 1): x(u) = 0.6u - 1.2u² + 1.6u³, y(u) = 3u² - 2u³.
  let u = p;
  for (let i = 0; i < 8; i++) {
    const x = 0.6 * u - 1.2 * u * u + 1.6 * u * u * u;
    const dx = 0.6 - 2.4 * u + 4.8 * u * u;
    if (Math.abs(x - p) < 1e-5 || Math.abs(dx) < 1e-6) break;
    u = Math.min(1, Math.max(0, u - (x - p) / dx));
  }
  return 3 * u * u - 2 * u * u * u;
}

/** The reports that have played in this session; a full page reload starts afresh. */
const seen = new Set<string>();

/** Forget what has played, as a full page reload does (tests). */
export function resetReportMotion(): void {
  seen.clear();
}

export interface ReportEntrance {
  /** Goes up when the report starts a new entrance: on Replay. */
  run: number;
  /** The shared entrance duration in ms, already scaled; 0 when this showing is already settled. */
  ms: number;
  /** True when this showing animates (the first, with motion on), and stays true once settled. */
  play: boolean;
  /** True while the entrance runs; reports.css keys its entrance off it. */
  active: boolean;
  /** Custom properties for reports.css, spread on the report's root along with data-report-entering. */
  style: CSSProperties;
}

/**
 * A report's entrance, once per session: its first showing plays and coming back to it is instant. State captures
 * whether to play before effects run, so React StrictMode's double effect does not mark a report seen before it has
 * animated.
 */
export function useReportEntrance(id: string): ReportEntrance {
  const { speed, replay } = useMotion();
  const token = `${id}\0${replay}`;
  const [entry, setEntry] = useState(() => {
    const play = !seen.has(id);
    return { token, run: 0, play, running: play };
  });
  const cur = entry.token === token ? entry : { token, run: entry.run + 1, play: true, running: true };
  if (entry.token !== token) setEntry(cur);
  useEffect(() => {
    seen.add(id);
  }, [id]);
  const ms = cur.play ? REPORT_ENTER_MS * speed : 0;
  const active = cur.running && ms > 0;
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => {
      setEntry((e) => (e.token === cur.token ? { ...e, running: false } : e));
    }, ms);
    return () => window.clearTimeout(timer);
  }, [active, ms, cur.token]);
  const style = useMemo(
    () => ({ '--dd-enter-ms': `${ms}ms`, '--dd-enter-ease': REPORT_ENTER_EASE }) as CSSProperties,
    [ms],
  );
  return { run: cur.run, ms, play: ms > 0, active, style };
}

/**
 * useReportEntrance for a report whose charts are drawn anew when its view (months, filters, options) changes: from the
 * first change on they stand at their values.
 */
export function useOpeningEntrance(id: string, view: string): ReportEntrance {
  const entrance = useReportEntrance(id);
  const [first] = useState(view);
  const [changed, setChanged] = useState(false);
  if (!changed && view !== first) setChanged(true);
  return changed || view !== first ? { ...entrance, ms: 0, play: false, active: false } : entrance;
}

/** A figure that counts from nothing with its report's entrance, and sits at its value once settled. */
export function useEntranceTween(target: number, entrance: ReportEntrance): number {
  const ms = entrance.active ? entrance.ms : 0;
  return useTween(target, ms, 0, ms > 0 ? 0 : undefined, { ease: easeReport, restart: entrance.run });
}

export type Span = [number, number];
/**
 * Each key's span of the whole (0–1), moved from where it was to `target`. During an entrance (`enterMs` above 0) every
 * span starts at nothing at the ring's start, so the ring sweeps round; after it, a change glides over `moveMs` and stays
 * settled. A key that is new starts as nothing at its own start, so it opens in place; a key that went is dropped.
 */
export function useMorph(
  target: Record<string, Span>,
  enterMs: number,
  replay: number,
  moveMs: number,
): { spans: Record<string, Span>; settled: boolean } {
  const zero = () => Object.fromEntries(Object.keys(target).map((k) => [k, [0, 0] as Span]));
  const [shown, setShown] = useState<Record<string, Span>>(() => (enterMs > 0 ? zero() : target));
  const [settled, setSettled] = useState(enterMs <= 0);
  const from = useRef(shown);
  const lastReplay = useRef(replay);
  const key = JSON.stringify(target);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for target's contents; the entrance's end must not start a move
  useEffect(() => {
    const ms = enterMs > 0 ? enterMs : moveMs;
    const restart = lastReplay.current !== replay;
    lastReplay.current = replay;
    const begin: Record<string, Span> = restart
      ? zero()
      : Object.fromEntries(Object.entries(target).map(([k, t]) => [k, from.current[k] ?? ([t[0], t[0]] as Span)]));
    if (ms <= 0 || (!restart && JSON.stringify(from.current) === key)) {
      from.current = target;
      setShown(target);
      setSettled(true);
      return;
    }
    if (enterMs > 0) setSettled(false);
    let raf = 0;
    let t0 = 0;
    const step = (t: number) => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / ms);
      const e = easeReport(p);
      const next = Object.fromEntries(
        Object.entries(target).map(([k, [a, b]]) => [
          k,
          [begin[k][0] + (a - begin[k][0]) * e, begin[k][1] + (b - begin[k][1]) * e] as Span,
        ]),
      );
      from.current = next;
      setShown(next);
      if (p < 1) raf = requestAnimationFrame(step);
      else setSettled(true);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [key, replay]);
  return { spans: shown, settled };
}

/**
 * FLIP: each child with a data-flip key that moved since the last render slides from its old place to its new one,
 * so rows re-ranked by a new month or lens travel rather than jump.
 */
export function useFlip<T extends HTMLElement>(ms: number, deps: unknown) {
  const ref = useRef<T>(null);
  const last = useRef(new Map<string, number>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: `deps` is what re-ranks the rows
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const now = new Map<string, number>();
    for (const el of root.querySelectorAll<HTMLElement>('[data-flip]')) {
      const top = el.getBoundingClientRect().top;
      now.set(el.dataset.flip ?? '', top);
      const was = last.current.get(el.dataset.flip ?? '');
      if (ms > 0 && was !== undefined && Math.abs(was - top) > 1) {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: 'none' }], {
          duration: ms,
          easing: REPORT_ENTER_EASE,
        });
      }
    }
    last.current = now;
  }, [deps, ms]);
  return ref;
}
