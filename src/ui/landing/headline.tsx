// The landing page's headline. "Dollar" rolls once through the other money the app keeps and rests on dollar again:
// the old letters rise out, the new ones rise in a beat apart, and the line's width glides. It holds while the pointer
// is on the headline, and under reduced motion it stays on dollar. A screen reader hears "Every dollar has a job."
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import hat from '../../assets/brand/hat.svg';
import { still } from './film';

export const MONEY = ['dollar', 'euro', 'rupee', 'pound', 'yen', 'peso', 'krona', 'rand', 'real', 'franc'] as const;
/** How long dollar stands before the first turn, and each word after it. */
const FIRST_MS = 1600;
const EACH_MS = 2600;

const letters = (word: string, way: string) =>
  [...word].map((c, i) => (
    <span key={i} className={way} style={{ '--i': i } as CSSProperties}>
      {c}
    </span>
  ));

export function Headline() {
  const [turn, setTurn] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || turn >= MONEY.length || still()) return;
    const t = setTimeout(() => setTurn(turn + 1), turn === 0 ? FIRST_MS : EACH_MS);
    return () => clearTimeout(t);
  }, [turn, held]);
  return (
    <h1 onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <span className="landing-sr">Every dollar has a job.</span>
      <span aria-hidden="true">
        Every <Money turn={turn} />{' '}
        <span className="landing-has">
          has a{' '}
          <span className="landing-job">
            j
            <span className="landing-job-o">
              <img src={hat} alt="" width={508} height={218} />o
            </span>
            b.
          </span>
        </span>
      </span>
    </h1>
  );
}

function Money({ turn }: { turn: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const word = MONEY[turn % MONEY.length];
  // The width glides from one word's to the next's: at once when it widens, and only after the longer word has left when
  // it narrows. Measured again when the type's size changes with the window.
  useLayoutEffect(() => {
    const to = measure.current;
    const el = box.current;
    if (!to || !el || turn === 0) return;
    const glide = () => {
      el.dataset.narrows = String(to.offsetWidth < el.offsetWidth);
      el.style.setProperty('--w', `${to.offsetWidth}px`);
    };
    glide();
    if (typeof ResizeObserver !== 'function') return;
    const watch = new ResizeObserver(glide);
    watch.observe(to, { box: 'border-box' });
    return () => watch.disconnect();
  }, [turn]);
  return (
    <span ref={box} className="landing-money">
      <span ref={measure} className="landing-money-measure">
        {word}
      </span>
      {turn > 0 && (
        <span key={`out${turn}`} className="landing-money-out">
          {letters(MONEY[(turn - 1) % MONEY.length], 'landing-money-up')}
        </span>
      )}
      <span key={`in${turn}`}>{turn > 0 ? letters(word, 'landing-money-rise') : word}</span>
    </span>
  );
}
