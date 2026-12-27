// He holds the pose of the iPhone's launch image while the budget opens, and only what is over his crew changes: the
// name, a line and words under it. The app is under him, out of reach until he goes (app.tsx makes it inert).
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { blend, blinkAt, type Face, faceAt, type Goodbye, heldFace, type Mood, PAINT, REST, type Theme } from './faces';
import type { Up } from './launch-state';
import { GUY_BOX, guySvg, NAME_BOX, nameSvg, sceneSvg } from './scene';

/** Moods he settles into; the rest he snaps into. */
const SLOWLY: ReadonlySet<Mood> = new Set<Mood>(['watch', 'doze', 'puff', 'count', 'eager', 'hopeful', 'nod', 'shrug']);
/** Moods with no lids of their own, so he blinks now and then. */
const BLINKS: ReadonlySet<Mood> = new Set<Mood>(['watch', 'eager', 'hopeful']);
/** The light goes round him once in this many seconds. */
const ROUND = 10;

/** Him and his crew. A tap tickles him; keep on and he goes dizzy. */
function Mascot({
  leaving,
  mood,
  open,
  still,
  theme,
}: {
  leaving: boolean;
  mood: Mood;
  open: number;
  still: boolean;
  theme: Theme;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const shown = useRef<Face>(REST);
  const born = useRef<number | null>(null);
  const pokes = useRef<number[]>([]);
  const [poked, setPoked] = useState<{ dizzy: boolean; n: number } | null>(null);
  const playing: Mood = poked && !leaving ? (poked.dizzy ? 'dizzy' : 'tickle') : mood;
  const nth = poked?.n ?? 0;

  useEffect(() => {
    if (!poked) return;
    const timer = setTimeout(() => setPoked(null), poked.dizzy ? 1800 : 800);
    return () => clearTimeout(timer);
  }, [poked]);

  // Before the first paint, so the page's own still of him can go in the same frame.
  useLayoutEffect(() => {
    if (svg.current) svg.current.innerHTML = sceneSvg(theme);
  }, [theme]);

  // `nth` starts the giggle again on every tap.
  useEffect(() => {
    const him = svg.current?.querySelector('.launch-him');
    const crew = [...(svg.current?.querySelectorAll('.launch-worker') ?? [])];
    if (!him) return;
    const draw = (face: Face, blink: number, turn: number) => {
      shown.current = face;
      him.innerHTML = guySvg(theme, face, blink, turn);
      for (const [i, worker] of crew.entries())
        worker.setAttribute('transform', `translate(0 ${-(face.lift + (face.hops[i] ?? 0)).toFixed(1)})`);
    };
    if (still) {
      draw(heldFace(playing), 0, 0);
      return;
    }
    let frame = 0;
    let began: number | null = null;
    const from = shown.current;
    const settles = SLOWLY.has(playing) ? 0.2 : 0.09;
    const tick = (clock: number) => {
      born.current ??= clock;
      began ??= clock;
      const t = (clock - began) / 1000;
      const age = (clock - born.current) / 1000;
      const face = playing === 'slip' ? from : blend(from, faceAt(playing, t, open), Math.min(1, t / settles));
      draw(face, BLINKS.has(playing) ? blinkAt(age) : 0, (age / ROUND) % 1);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, nth, still, theme, open]);

  const poke = () => {
    const now = performance.now();
    pokes.current = [...pokes.current.filter((t) => now - t < 3000), now];
    setPoked((was) => ({ dizzy: pokes.current.length >= 5, n: (was?.n ?? 0) + 1 }));
  };
  return <svg ref={svg} className="launch-guy" viewBox={GUY_BOX} aria-hidden="true" onPointerDown={poke} />;
}

function Name({ theme }: { theme: Theme }) {
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (svg.current) svg.current.innerHTML = nameSvg(theme);
  }, [theme]);
  return <svg ref={svg} className="launch-name" viewBox={NAME_BOX} role="img" aria-label="Dollar Duty" />;
}

/** The colours and lengths the stylesheet takes (styles/shell/launch.css). */
export const launchVars = (theme: Theme) => ({
  '--launch-paper': PAINT[theme].paper,
  '--launch-ink': PAINT[theme].ink,
  '--launch-line': PAINT[theme].duty,
});

export interface LaunchScreenProps {
  /** What is up; once he goes, what was. */
  up: Up;
  /** How he goes, once it is over. */
  leaving: { goodbye: Goodbye; stays: number; goes: number } | null;
  mood: Mood;
  words: { said: string; more?: string } | null;
  /** Which launch this is, so he doesn't do the same each time. */
  open: number;
  theme: Theme;
  still: boolean;
  /** The saved numbers are there to show. */
  onSaved?: () => void;
  onRetry: () => void;
}

export function LaunchScreen({ up, leaving, mood, words, open, theme, still, onSaved, onRetry }: LaunchScreenProps) {
  const vars = {
    ...launchVars(theme),
    '--launch-stays': `${leaving?.stays ?? 0}ms`,
    '--launch-goes': `${leaving?.goes ?? 0}ms`,
  } as CSSProperties;
  return (
    <div
      className="launch"
      style={vars}
      data-up={up}
      data-leaving={leaving ? leaving.goodbye : undefined}
      data-still={still || undefined}
    >
      <div className="launch-paper" />
      <div className="launch-top">
        <Name theme={theme} />
        <div className="launch-words">
          {words && up !== 'fails' && (
            <div className="launch-line" aria-hidden="true">
              <span />
            </div>
          )}
          {/* Always there, so a screen reader hears what comes into it. */}
          <p role="status">{words?.said}</p>
          {words?.more && <small>{words.more}</small>}
          {up === 'slow' && onSaved && (
            <button type="button" className="launch-button" onClick={onSaved}>
              Show saved numbers
            </button>
          )}
          {up === 'fails' && (
            <button type="button" className="launch-button" onClick={onRetry}>
              Try Again
            </button>
          )}
        </div>
      </div>
      <Mascot leaving={leaving !== null} mood={mood} open={open} still={still} theme={theme} />
    </div>
  );
}
