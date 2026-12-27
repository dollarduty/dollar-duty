// The docs (/docs), in the shape of Actual's (actualbudget.org/docs): the pages on the left in folding groups, the
// article under its breadcrumb, "On this page" on the right, search in the bar. Under 900px the pages and the search are
// in the bar's menu. It draws a place and asks for another; the address is the shell's (ui/shell/docs-site.tsx).
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import ours from '../../assets/brand/icon.svg';
import {
  DOC_GROUPS,
  DOC_PAGES,
  type DocPage,
  type DocPlace,
  docGroup,
  docHref,
  docPage,
  partId,
  searchDocs,
} from './docs-pages';

const FILES = import.meta.glob<string>(
  ['../../assets/landing/{budget,carry}-desktop-*.png', '../../assets/landing/import/*.webp'],
  { eager: true, import: 'default', query: '?url' },
);

export interface DocsProps {
  /** `moved` when the person went there from a link here (or a link names a part): it is then scrolled to. Going back is the browser's to scroll. */
  place: DocPlace & { moved?: boolean };
  onGo: (to: DocPlace) => void;
  dark: boolean;
  onToggleTheme: () => void;
}
type Go = DocsProps['onGo'];

const Glyph = ({ d }: { d: string }) => (
  <svg className="docs-glyph" viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);
const CHEVRON = 'M9 6l6 6-6 6';
const LENS = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5';
const SUN =
  'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4';
const MOON = 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z';

/** A link to a docs page: drawn in place on a plain click, and the browser's own (a new tab, a copy) otherwise. */
function To({
  to,
  go,
  children,
  ...rest
}: {
  to: DocPlace;
  go: Go;
  children: ReactNode;
  className?: string;
  'aria-current'?: 'page' | 'location';
}) {
  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(to);
  };
  return (
    <a {...rest} href={docHref(to)} onClick={onClick}>
      {children}
    </a>
  );
}

function Tree({ at, go }: { at: string; go: Go }) {
  const here = docGroup(at);
  const [open, setOpen] = useState<string[]>([here]);
  // The page's own group opens as it is reached, by any link.
  useEffect(() => setOpen((o) => (o.includes(here) ? o : [...o, here])), [here]);
  return (
    <ul className="docs-tree">
      {DOC_GROUPS.map(({ name, pages }) => {
        const shown = open.includes(name);
        return (
          <li key={name}>
            <button
              type="button"
              className="docs-group"
              aria-expanded={shown}
              onClick={() => setOpen((o) => (shown ? o.filter((n) => n !== name) : [...o, name]))}
            >
              {name}
              <Glyph d={CHEVRON} />
            </button>
            {shown && (
              <ul>
                {pages.map((p) => (
                  <li key={p.id}>
                    <To
                      to={{ page: p.id }}
                      go={go}
                      className="docs-page"
                      aria-current={p.id === at ? 'page' : undefined}
                    >
                      {p.title}
                    </To>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const isMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');

function Search({ go, big }: { go: Go; big?: boolean }) {
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const found = useMemo(() => searchDocs(q), [q]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k' || !field.current?.offsetParent) return;
      e.preventDefault();
      field.current.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const pick: Go = (to) => {
    setQ('');
    go(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      setQ('');
      field.current?.focus();
    }
    if (e.key === 'Enter' && e.target === field.current && !e.nativeEvent.isComposing && found[0]) {
      e.preventDefault();
      const { page, part } = found[0];
      pick({ page: page.id, part: part && partId(part) });
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const stops = [field.current, ...(box.current?.querySelectorAll('a') ?? [])];
    const now = stops.indexOf(document.activeElement as HTMLInputElement);
    stops[Math.min(stops.length - 1, Math.max(0, now + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  // Leaving the search with the pointer or Tab puts its results away.
  const onBlur = (e: React.FocusEvent) => {
    if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) setQ('');
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys move between the field and its results
    <div className={`docs-search${big ? ' is-big' : ''}`} ref={box} onKeyDown={onKeyDown} onBlur={onBlur}>
      <Glyph d={LENS} />
      <input
        ref={field}
        type="search"
        aria-label="Search the docs"
        placeholder={big ? 'Search the docs' : 'Search'}
        value={q}
        onInput={(e) => setQ(e.currentTarget.value)}
      />
      {!q && <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>}
      {q.trim() && (
        <div className="docs-found">
          {found.map(({ page, part }) => (
            <To key={page.id} to={{ page: page.id, part: part && partId(part) }} go={pick}>
              <strong>{part?.heading ?? page.title}</strong>
              <span>{part ? page.title : docGroup(page.id)}</span>
            </To>
          ))}
          {!found.length && <p role="status">Nothing found for “{q.trim()}”.</p>}
        </div>
      )}
    </div>
  );
}

/** The part being read: the last heading to have passed under the bar, or the last of all at the page's end. */
function useReading(ids: string[]) {
  const [at, setAt] = useState(ids[0]);
  const key = ids.join();
  useEffect(() => {
    const all = key.split(',');
    const look = () => {
      const passed = all.filter(
        (id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY) < 130,
      );
      const end =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && window.scrollY > 0;
      setAt((end ? all.at(-1) : passed.at(-1)) ?? all[0]);
    };
    look();
    window.addEventListener('scroll', look, { passive: true });
    return () => window.removeEventListener('scroll', look);
  }, [key]);
  return at;
}

function Outline({ page, go }: { page: DocPage; go: Go }) {
  const parts = page.parts.flatMap((p) => (p.heading ? [{ id: partId(p) as string, heading: p.heading }] : []));
  const at = useReading(parts.map((p) => p.id));
  if (parts.length < 2) return null;
  const list = (
    <ul>
      {parts.map((p) => (
        <li key={p.id}>
          <To to={{ page: page.id, part: p.id }} go={go} aria-current={p.id === at ? 'location' : undefined}>
            {p.heading}
          </To>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <nav className="docs-outline" aria-label="On this page">
        <p>On this page</p>
        {list}
      </nav>
      <details className="docs-outline-fold">
        <summary>
          On this page
          <Glyph d={CHEVRON} />
        </summary>
        {list}
      </details>
    </>
  );
}

function Around({ at, go }: { at: string; go: Go }) {
  const i = DOC_PAGES.findIndex((p) => p.id === at);
  const [before, after] = [DOC_PAGES[i - 1], DOC_PAGES[i + 1]];
  return (
    <nav className="docs-around" aria-label="Previous and next page">
      {before && (
        <To to={{ page: before.id }} go={go}>
          <span>Previous</span>
          {before.title}
        </To>
      )}
      {after && (
        <To to={{ page: after.id }} go={go} className="is-next">
          <span>Next</span>
          {after.title}
        </To>
      )}
    </nav>
  );
}

function Bar({ at, go, dark, onToggleTheme }: { at: string; go: Go; dark: boolean; onToggleTheme: () => void }) {
  const [open, setOpen] = useState(false);
  const pick: Go = (to) => {
    setOpen(false);
    go(to);
  };
  const themeLabel = dark ? 'Light appearance' : 'Dark appearance';
  const themeGlyph = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={dark ? SUN : MOON} />
    </svg>
  );
  return (
    <header className="landing-nav docs-bar">
      <div className="landing-nav-in">
        <button
          type="button"
          className="landing-burger"
          aria-expanded={open}
          aria-controls="docs-menu"
          onClick={() => setOpen((o) => !o)}
        >
          <span className="landing-sr">Menu</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={open ? 'M6 6l12 12M18 6 6 18' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </button>
        <a href="/" className="landing-brand">
          <img className="brand-icon" src={ours} alt="" width={30} height={30} />
          <span>Dollar Duty</span>
        </a>
        <nav className="landing-links" aria-label="Main">
          {/* The landing page scrolls to these itself (landing.tsx). */}
          <a href="/#features">Features</a>
          <a href="/#how">How it works</a>
          <a href="/#assistants">AI assistants</a>
          <To to={{ page: DOC_PAGES[0].id }} go={pick} aria-current="page">
            Docs
          </To>
          <a href="/demo">Demo</a>
        </nav>
        <Search go={pick} />
        <button
          type="button"
          className="landing-theme"
          aria-label={themeLabel}
          title={themeLabel}
          onClick={onToggleTheme}
        >
          {themeGlyph}
        </button>
        <a href="/" className="landing-btn landing-btn-primary landing-nav-cta">
          Get started
        </a>
      </div>
      {open && (
        <nav id="docs-menu" className="landing-menu docs-menu" aria-label="Docs (menu)">
          <Search go={pick} big />
          <Tree at={at} go={pick} />
          <button type="button" className="landing-menu-theme" onClick={onToggleTheme}>
            {themeGlyph}
            {themeLabel}
          </button>
        </nav>
      )}
    </header>
  );
}

export function Docs({ place, onGo, dark, onToggleTheme }: DocsProps) {
  const page = docPage(place.page);
  // Once the page is drawn: to the part asked for, or to its top, with the reader's place (the focus) at its heading.
  useEffect(() => {
    if (!place.moved) return;
    const heading = document.getElementById(place.part ?? 'docs-title');
    if (place.part) heading?.scrollIntoView();
    else window.scrollTo(0, 0);
    heading?.focus({ preventScroll: true });
  }, [place]);
  const { picture } = page;
  return (
    <div className="landing docs">
      <Bar at={page.id} go={onGo} dark={dark} onToggleTheme={onToggleTheme} />
      <div className="docs-in">
        <nav className="docs-side" aria-label="Docs">
          <Tree at={page.id} go={onGo} />
        </nav>
        <main className="docs-article">
          <p className="docs-crumbs">
            {docGroup(page.id)}
            <Glyph d={CHEVRON} />
            <span>{page.title}</span>
          </p>
          <Outline key={page.id} page={page} go={onGo} />
          <h1 id="docs-title" tabIndex={-1}>
            {page.title}
          </h1>
          {picture && (
            <img
              className="docs-picture"
              src={FILES[`../../assets/landing/${picture.file.replace('*', dark ? 'dark' : 'light')}`]}
              alt={picture.alt}
              width={picture.width}
              height={picture.height}
              data-sheet={picture.file.startsWith('import/') || undefined}
            />
          )}
          {page.parts.map((p, i) => (
            <section key={`${page.id}-${i}`}>
              {p.heading && (
                <h2 id={partId(p)} tabIndex={-1}>
                  {p.heading}
                </h2>
              )}
              {p.body}
            </section>
          ))}
          <Around at={page.id} go={onGo} />
        </main>
      </div>
      <footer className="landing-foot">
        <div className="landing-wrap landing-foot-in">
          <div className="landing-foot-brand">
            <a className="landing-brand" href="/">
              <img className="brand-icon" src={ours} alt="" width={30} height={30} />
              <span>Dollar Duty</span>
            </a>
            <p>
              An independent project: not made by, affiliated with or endorsed by YNAB or Dropbox. YNAB is a trademark
              of its owner.
            </p>
          </div>
          <nav className="landing-foot-links" aria-label="Footer">
            <h3>Explore</h3>
            <a href="/">Home</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
