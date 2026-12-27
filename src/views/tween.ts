// A number that runs from one value to another, for a figure that counts to its new value (the toast's Available).
import { useEffect, useRef, useState } from 'react';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;

export interface TweenOptions {
  /** The progress curve; ease-out cubic by default. */
  ease?: (p: number) => number;
  /** Changing this starts the tween again from `start` (the reports replay an entrance from nothing). */
  restart?: unknown;
}

/**
 * `target`, reached from `start` (or from where it last was) over `ms` after `delay`, slowing as it lands (ease-out
 * cubic). It lands exactly on `target`. With reduced motion it is `target` at once.
 */
export function useTween(
  target: number,
  ms = 600,
  delay = 0,
  start?: number,
  { ease = easeOutCubic, restart }: TweenOptions = {},
): number {
  const [shown, setShown] = useState(start === undefined || reduced() ? target : start);
  const from = useRef(shown);
  const lastRestart = useRef(restart);
  if (lastRestart.current !== restart) {
    lastRestart.current = restart;
    const begin = start === undefined || reduced() ? target : start;
    from.current = begin;
    setShown(begin);
  }
  useEffect(() => {
    const begin = from.current;
    if (begin === target || reduced() || ms <= 0) {
      from.current = target;
      setShown(target);
      return;
    }
    let raf = 0;
    let t0 = 0;
    const wait = window.setTimeout(() => {
      const step = (t: number) => {
        if (!t0) t0 = t;
        const p = Math.min(1, (t - t0) / ms);
        const v = p === 1 ? target : begin + (target - begin) * ease(p);
        from.current = v;
        setShown(v);
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(wait);
      cancelAnimationFrame(raf);
    };
  }, [target, ms, delay, ease, restart]);
  return shown;
}
