// "What you'll do with it": four workflows in a sideways row, each a film of the app (film.tsx). The one in the middle
// plays over and over while it is in view; the row moves only when a person moves it, by a name, an arrow or a scroll.
// From toolcraft.sh's row of examples: large cards, the next one peeking in, the words under each. Not taken: its drift.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Film, still, WORKFLOWS } from './film';
import { Ground } from './ground';
import { Sketch } from './sketch';

/** How long a scroll by hand has been quiet when the card in the middle is taken as chosen, in ms. */
const SETTLED = 120;
const middle = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.left + r.width / 2;
};

const Round = ({
  label,
  onPress,
  disabled,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <button type="button" className="landing-round" aria-label={label} disabled={disabled} onClick={onPress}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  </button>
);

/** Holds what plays by itself, and lets it go on. */
export const PlayPause = ({ paused, onPress }: { paused: boolean; onPress: () => void }) => (
  <Round label={paused ? 'Play' : 'Pause'} onPress={onPress}>
    <path d={paused ? 'M8 5v14l11-7z' : 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'} />
  </Round>
);

export function Workflows({ id }: { id: string }) {
  const row = useRef<HTMLElement>(null);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [on, setOn] = useState(0);
  const [paused, setPaused] = useState(still);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!row.current || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver((all) => setSeen(all[all.length - 1].isIntersecting), { threshold: 0.5 });
    io.observe(row.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => () => clearTimeout(settling.current), []);
  const go = (n: number) => {
    const el = row.current;
    setOn(n);
    el?.scrollBy?.({ left: middle(el.children[n]) - middle(el), behavior: still() ? 'auto' : 'smooth' });
  };
  // Only where the row comes to rest counts, so a name picked across the row plays none of the ones it passes.
  const onScroll = () => {
    clearTimeout(settling.current);
    settling.current = setTimeout(() => {
      const el = row.current;
      if (!el) return;
      const far = [...el.children].map((c) => Math.abs(middle(c) - middle(el)));
      setOn(far.indexOf(Math.min(...far)));
    }, SETTLED);
  };
  return (
    <section className="landing-flows" id={id}>
      <Ground of="flows" />
      <div className="landing-wrap">
        <Sketch of={WORKFLOWS[on].sketch} />
        <h2 className="landing-start-title">What you’ll do with it</h2>
        <fieldset className="landing-have" aria-label="Show">
          {WORKFLOWS.map((w, n) => (
            <button key={w.id} type="button" aria-pressed={n === on} onClick={() => go(n)}>
              {w.name}
            </button>
          ))}
        </fieldset>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls sideways, so the keyboard must reach it */}
      <section ref={row} className="landing-flows-row" aria-label="Workflows" tabIndex={0} onScroll={onScroll}>
        {WORKFLOWS.map((w, n) => (
          <article key={w.id} className="landing-flow" data-on={n === on || undefined}>
            {/* Chosen again, it starts from its beginning. */}
            <Film key={String(n === on)} of={w} playing={n === on && seen && !paused} />
            <h3>{w.title}</h3>
            <p>{w.body}</p>
          </article>
        ))}
      </section>
      <div className="landing-flows-foot">
        <Round label="Previous" disabled={on === 0} onPress={() => go(on - 1)}>
          <path className="is-way" d="M15 5l-7 7 7 7" />
        </Round>
        <PlayPause paused={paused} onPress={() => setPaused(!paused)} />
        <Round label="Next" disabled={on === WORKFLOWS.length - 1} onPress={() => go(on + 1)}>
          <path className="is-way" d="M9 5l7 7-7 7" />
        </Round>
      </div>
    </section>
  );
}
