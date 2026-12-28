// "See where the money went": the desktop's reports, one after another in one window. A pointer presses each report's tab
// and the report draws itself, as it does in the app: these are films of the real one, with a
// picture of it at rest for reduced motion and for a browser that won't play. Pressing a name goes there.
import { useEffect, useRef, useState } from 'react';
import places from '../../assets/landing/reports/reports.json';
import { Screen, still } from './film';
import { Ground } from './ground';
import { Sketch } from './sketch';
import { PlayPause } from './workflows';

const FILMS = import.meta.glob<string>('../../assets/landing/reports/*.mp4', {
  eager: true,
  import: 'default',
  query: '?url',
});

type Id = keyof typeof places.tabs;
export const REPORTS: { id: Id; name: string; line: string }[] = [
  { id: 'spending', name: 'Spending Breakdown', line: 'Where this month went, by category, group or payee.' },
  { id: 'trends', name: 'Spending Trends', line: 'Whether a month was more than usual, and what made it so.' },
  { id: 'net-worth', name: 'Net Worth', line: 'What you own less what you owe, month by month.' },
  {
    id: 'income-breakdown',
    name: 'Income Breakdown',
    line: 'Follow each dollar from the paycheck to what it paid for.',
  },
  { id: 'age-of-money', name: 'Age of Money', line: 'How long a dollar sits before you spend it.' },
];
/** How long each report is shown, and when the pointer sets off for the next one's tab, in ms. */
const TURN = 4200;
const SETS_OFF = 3100;

const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/**
 * The films' addresses, each fetched whole the first time it is asked for: Safari plays a video only from a server that
 * answers for parts of a file, which ours does not, and from a copy in the page.
 */
function useFilms() {
  const films = useRef(new Map<string, Promise<string>>());
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    const all = films.current;
    return () => {
      gone.current = true;
      for (const film of all.values()) film.then(URL.revokeObjectURL, () => {});
      all.clear();
    };
  }, []);
  return (id: Id): Promise<string> => {
    const path = `../../assets/landing/reports/${id}-${theme()}.mp4`;
    const had = films.current.get(path);
    if (had) return had;
    const film = fetch(FILMS[path])
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${r.status}`))))
      .then((blob) => (gone.current ? Promise.reject(new Error('the page is gone')) : URL.createObjectURL(blob)));
    films.current.set(path, film);
    // One that did not arrive is asked for again next time round.
    film.catch(() => films.current.delete(path));
    return film;
  };
}

export function Reports() {
  const stage = useRef<HTMLDivElement>(null);
  const videos = useRef<Partial<Record<Id, HTMLVideoElement | null>>>({});
  const filmOf = useFilms();
  const [n, setN] = useState(0);
  // What the window shows: the report before stays until the next one's film has begun.
  const [shown, setShown] = useState<{ n: number; film: boolean }>({ n: 0, film: false });
  const [going, setGoing] = useState(false);
  const [paused, setPaused] = useState(still);
  const [seen, setSeen] = useState(false);
  const playing = seen && !paused;

  useEffect(() => {
    if (!stage.current || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver((all) => setSeen(all[all.length - 1].isIntersecting), { threshold: 0.4 });
    io.observe(stage.current);
    return () => io.disconnect();
  }, []);
  // As it nears, the first film is readied on its first frame, the report before it has drawn itself, so a finished chart
  // is not seen to start over. A browser that loads nothing before it plays keeps the picture until then.
  useEffect(() => {
    if (!stage.current || typeof IntersectionObserver !== 'function' || still()) return;
    const io = new IntersectionObserver(
      (all) => {
        if (!all[all.length - 1].isIntersecting) return;
        io.disconnect();
        const { id } = REPORTS[0];
        filmOf(id).then(
          (src) => {
            const video = videos.current[id];
            if (!video || video.src) return;
            video.onloadeddata = () => setShown((s) => (s.n === 0 ? { n: 0, film: true } : s));
            video.preload = 'auto';
            video.src = src;
          },
          () => {},
        );
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(stage.current);
    return () => io.disconnect();
  }, []);
  // A film is of one theme; after a change, the picture, which has both, until the next one plays.
  useEffect(() => {
    if (typeof MutationObserver !== 'function') return;
    const watch = new MutationObserver(() => setShown((s) => ({ ...s, film: false })));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);

  // The report's film, from its start, once it is in view.
  useEffect(() => {
    if (!seen) return;
    const { id } = REPORTS[n];
    const video = videos.current[id];
    if (still() || !video) return setShown({ n, film: false });
    let on = true;
    filmOf(id)
      .then(async (src) => {
        if (!on) return;
        if (video.src !== src) video.src = src;
        video.currentTime = 0;
        await video.play();
        if (on) setShown({ n, film: true });
        // The next one, so its turn starts on time.
        void filmOf(REPORTS[(n + 1) % REPORTS.length].id).catch(() => {});
      })
      .catch(() => on && setShown({ n, film: false }));
    return () => {
      on = false;
    };
  }, [n, seen]);
  useEffect(() => {
    setGoing(false);
    if (!playing) return;
    const off = setTimeout(() => setGoing(true), SETS_OFF);
    const next = setTimeout(() => setN((n + 1) % REPORTS.length), TURN);
    return () => {
      clearTimeout(off);
      clearTimeout(next);
    };
  }, [n, playing]);

  const [x, y] = places.tabs[REPORTS[going ? (n + 1) % REPORTS.length : n].id];
  return (
    <div className="landing-wrap landing-reports">
      <Ground of="reports" />
      <div className="landing-row-text">
        <Sketch of="trail" />
        <h2>See where the money went</h2>
        <p>{REPORTS[n].line}</p>
      </div>
      <fieldset className="landing-have" aria-label="Report">
        {REPORTS.map((r, i) => (
          <button key={r.id} type="button" aria-pressed={i === n} onClick={() => setN(i)}>
            {r.name}
          </button>
        ))}
      </fieldset>
      <div className="landing-stage">
        <div ref={stage} className="landing-reports-window" dir="ltr">
          {REPORTS.map((r, i) => (
            <div
              key={r.id}
              className="landing-report"
              data-report={r.id}
              data-on={i === shown.n || undefined}
              data-film={(i === shown.n && shown.film) || undefined}
              aria-hidden={i !== shown.n}
            >
              <Screen path={`reports/${r.id}`} alt={`The ${r.name} report on a desktop`} w={places.w} h={places.h} />
              <video
                ref={(el) => {
                  videos.current[r.id] = el;
                }}
                muted
                playsInline
                preload="none"
                disablePictureInPicture
                tabIndex={-1}
                aria-hidden="true"
              />
            </div>
          ))}
          <svg
            className="landing-reports-pointer"
            viewBox="0 0 24 24"
            aria-hidden="true"
            style={{ left: `${(x / places.w) * 100}%`, top: `${(y / places.h) * 100}%` }}
          >
            <path d="M4 2l15 11-7 1-4 7z" />
          </svg>
        </div>
      </div>
      <div className="landing-flows-foot">
        <PlayPause paused={paused} onPress={() => setPaused(!paused)} />
      </div>
    </div>
  );
}
