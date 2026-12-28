// The landing page: the first screen with no budget open, laid out after actualbudget.org. One component for every
// screen: it reflows on its own width (container queries in src/styles/landing/landing.css), so the same markup is the
// phone page at 390 and the desktop page at 1440.
//
// Its pictures are made, never drawn by hand: they are photographs of the real app on the demo
// budget, in light and dark (src/assets/landing; CONTRIBUTING.md, "What isn't here"). The other apps' icons (src/assets/apps) are their own, there to
// say which app is meant and nothing more. Run it again after the app's look changes and the page shows the app as it is.
//
//   1. Sticky nav: mark + name, links, theme switch. Under 900px: hamburger, name, theme switch.
//   2. Hero: headline, lead, the apps it works with or takes over from, Try the demo and Open or create a budget, what
//      opening one asks for, the setup prompt for an AI assistant, then the app on a desktop and a phone, with an agent
//      looking over the top (peek.tsx). Behind it all, dollars at work: a background, one for a desktop's width and one
//      for a phone's. The demo leads: it asks for nothing, and opening a budget asks for a person's Dropbox.
//   Below the hero, one rule: words are on paper, the app is on a panel of the hero's navy (`.landing-stage`), and a
//   small drawing stands only where it says what the words beside it say (sketch.tsx). Behind the words, a trail runs from
//   one part to the next, and every other part is faintly tinted (ground.tsx). The page ends on the navy it began on, with the crew walking home.
//   3. What you'll do with it: four workflows in a sideways row, each played in the app's own screens (workflows.tsx).
//   4. "I have…": what you have now picks the one start shown, the app's own screen for it beside what comes across
//      (starts.tsx).
//   5. Where the budget is kept, then the desktop's reports, each drawing itself in turn (reports.tsx).
//   6. The few things the page hasn't shown by then, questions, each opening in place, then the two buttons once more
//      and the footer. Whose numbers a budget keeps is the docs' to explain (docs-pages.tsx, "overspending").
import { Fragment, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import actual from '../../assets/apps/actual.png';
import dropbox from '../../assets/apps/dropbox.png';
import nynab from '../../assets/apps/nynab.png';
import ynab4 from '../../assets/apps/ynab4.png';
import ours from '../../assets/brand/icon.svg';
import sizes from '../../assets/landing/shots.json';
import { CopyPrompt } from './copy-prompt';
import { Ground } from './ground';
import { Headline } from './headline';
import { FeedbackButton, FeedbackForm, type LandingFeedback, useFeedback } from './landing-feedback';
import { Peek } from './peek';
import { Reports } from './reports';
import { Sketch, type SketchName } from './sketch';
import { Starts } from './starts';
import { Workflows } from './workflows';

const FILES = import.meta.glob<string>('../../assets/landing/*.png', { eager: true, import: 'default', query: '?url' });

/** One picture in both themes; the stylesheet shows the one that matches the page's. */
interface Pic {
  light: string;
  dark: string;
  w: number;
  h: number;
  /** What the picture shows; empty for a decorative one. */
  alt: string;
}

const file = (name: string) => {
  const url = FILES[`../../assets/landing/${name}`];
  if (!url) throw new Error(`landing: src/assets/landing/${name} is missing`);
  return url;
};
const shot = (name: keyof typeof sizes, alt: string): Pic => ({
  light: file(`${name}-light.png`),
  dark: file(`${name}-dark.png`),
  ...sizes[name],
  alt,
});

/** Both themes' copies; the hidden one is display: none, so a screen reader meets the picture once. */
const Picture = ({ pic }: { pic: Pic }) => (
  <>
    {(['light', 'dark'] as const).map((k) => (
      <img
        key={k}
        className={`landing-pic landing-pic-${k}`}
        src={pic[k]}
        alt={pic.alt}
        width={pic.w}
        height={pic.h}
        decoding="async"
      />
    ))}
  </>
);

/** A screenshot in a device frame. `kind` also picks where it shows (landing.css). */
function Shot({ kind, pic }: { kind: 'desktop' | 'phone'; pic: Pic }) {
  if (kind === 'phone') {
    return (
      <figure className="landing-shot landing-shot-phone">
        <div className="landing-phone-screen">
          <Picture pic={pic} />
        </div>
      </figure>
    );
  }
  return (
    <figure className={`landing-shot landing-shot-${kind}`}>
      <div className="landing-win-bar" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <Picture pic={pic} />
    </figure>
  );
}

/** The app's own icon (brand-icon.css has its dark one); decorative, as the name always follows it. */
const Mark = () => <img className="brand-icon" src={ours} alt="" width={30} height={30} />;

const ICONS = {
  moon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
};

/** One end of a trip: an icon over its name. */
const Stop = ({ name, children }: { name: string; children: ReactNode }) => (
  <span className="landing-stop">
    <span className="landing-stop-pic">{children}</span>
    {name}
  </span>
);
const Dropbox = () => (
  <Stop name="Your Dropbox">
    <img src={dropbox} alt="" width={180} height={180} />
  </Stop>
);
const Devices = () => (
  <Stop name="Your devices">
    <svg className="landing-drawing" viewBox="0 0 76 76" aria-hidden="true">
      <path d="M8 18h50v32H8zM2 58h42" />
      <path className="is-front" d="M50 32h20v36H50z" />
      <path d="M57 62h6" />
    </svg>
  </Stop>
);
const Tip = () => (
  <svg viewBox="0 0 10 16" aria-hidden="true">
    <path d="M2 2l6 6-6 6" />
  </svg>
);
/** The dotted arrow from one stop to the next; `both` when the budget goes back and forth. */
const Way = ({ both }: { both?: boolean }) => (
  <span className="landing-way" aria-hidden="true">
    {both && <Tip />}
    <i />
    <Tip />
  </span>
);

/** The apps a budget can come from, said in the hero: each goes to its own start, further down. */
const WORKS_WITH = [
  { says: 'Works with', apps: [{ id: 'ynab4', title: 'YNAB4', icon: ynab4 }] },
  {
    says: 'Imports from',
    apps: [
      { id: 'nynab', title: 'nYNAB', icon: nynab },
      { id: 'actual', title: 'Actual Budget', icon: actual },
    ],
  },
];

const WorksWith = ({ href, onPick }: { href: string; onPick: (id: string) => void }) => (
  <p className="landing-works">
    {WORKS_WITH.map(({ says, apps }) => (
      <span key={says}>
        {says}{' '}
        {apps.map((app, n) => (
          <Fragment key={app.id}>
            {n > 0 && ' and '}
            <a href={href} onClick={() => onPick(app.id)}>
              <img src={app.icon} alt="" width={180} height={180} />
              {app.title}
            </a>
          </Fragment>
        ))}{' '}
      </span>
    ))}
  </p>
);

/** The setup prompt as plain text, to read before handing it over. */
const PROMPT_PAGE = '/setup-prompt.txt';

// What the page above hasn't said, the doubts that stop a person first.
const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'Is it ready for my real budget?',
    a: 'Dollar Duty is in beta: it works, but it’s new and made by one person in their spare time. Beside YNAB4 it only adds its own files, and YNAB4 keeps its own backups. Try it on a copy of your budget first, and tell us if anything looks wrong.',
  },
  {
    q: 'Is it free and open source?',
    a: (
      <>
        Yes, both. Dollar Duty is free, with no Dollar Duty account. The app and its command line are{' '}
        <a href="https://github.com/dollarduty/dollar-duty">on GitHub</a>, under the GNU Affero General Public License,
        version 3 or later.
      </>
    ),
  },
  {
    q: 'What if Dollar Duty goes away?',
    a: 'Your budget stays in your Dropbox, and YNAB4 can still open it. If it uses nYNAB’s numbers, YNAB4 shows different ones. You can export your transactions as CSV or QIF, and your budget as CSV, whenever you like.',
  },
  {
    q: 'Will my numbers change?',
    a: (
      <>
        A YNAB4 budget keeps its numbers. One from Actual takes YNAB4’s, which count overspending the same way. A plan
        from nYNAB keeps nYNAB’s; if they can’t be kept exactly, you’re told before anything is imported.{' '}
        <a href="/docs/overspending">How each counts overspending and cards</a>.
      </>
    ),
  },
  {
    q: 'What if YNAB4 and Dollar Duty edit at the same time?',
    a: 'Each device writes its own changes, and Dollar Duty merges them item by item when it syncs, so edits to different things are all kept. If two devices change the same item at once, a delete wins over an edit; otherwise one version is kept, the same on every device.',
  },
  {
    q: 'Can I open a YNAB4 budget that isn’t in Dropbox?',
    a: 'Not yet. Put its folder in your Dropbox first; a folder only on your computer can’t be opened.',
  },
  {
    q: 'Does it connect to my bank?',
    a: (
      <>
        In the US and Canada, yes, through SimpleFIN Bridge, which charges a small yearly fee of its own. Anywhere, you
        can import CSV, QIF, OFX and QFX files into any account. The easiest way I’ve found: if you’re comfortable
        sharing them, give your AI assistant your bank statements and ask it to update the budget.{' '}
        <a href={PROMPT_PAGE}>Start with this prompt</a>.
      </>
    ),
  },
  {
    q: 'Can an AI assistant keep my budget?',
    a: (
      <>
        Yes, one that can run commands, such as Claude Code, Codex, or Gemini in Task mode with network access on. Give
        it <a href={PROMPT_PAGE}>this prompt</a>.
      </>
    ),
  },
];

// The alt texts name what each screen shows, never its figures: the figures are the demo budget's and change with it.
const HERO = [
  shot(
    'budget-desktop',
    'Dollar Duty on a desktop: the month’s budget, its categories in groups, and one category’s target beside them',
  ),
  shot('budget-phone', 'Dollar Duty on a phone: the Budget tab, with the month’s Available to Budget'),
];

/** Only what the films, the starts and the reports above haven't shown. */
const FEATURES: { sketch: SketchName; title: string; body: string }[] = [
  {
    sketch: 'devices',
    title: 'With you, online or not',
    body: 'Add it to your Home Screen like any other app. Transactions you add offline upload when you’re back online.',
  },
  { sketch: 'scheduled', title: 'Scheduled transactions', body: 'Enter bills before they’re due.' },
  {
    sketch: 'undo',
    title: 'Undo and redo',
    body: 'Change or delete any transaction, and step back if you didn’t mean to.',
  },
];

export interface LandingProps {
  /** Leaves for Dropbox's sign-in page, to open the person's budget there or make them one. */
  onOpen: () => void;
  /** Leaves for Dropbox's sign-in page again, after Dropbox ended the session: nothing is made. */
  onReconnect: () => void;
  /** False while there is no Dropbox app key to sign in with (a build without one, until `keyField` has one). */
  canConnect?: boolean;
  /** Where to type a Dropbox app key, for a build without one. */
  keyField?: ReactNode;
  /** One-time iPhone/iPad Home Screen warning, raised as a dialog over the page after asking to open a budget. */
  homeScreenHint?: ReactNode;
  /** Dropbox ended this device’s access and signed it out: the hero says so, and its button connects again. */
  signedOutByDropbox?: boolean;
  /** The demo budget's page. */
  demoHref: string;
  /** Starts with the phone menu open (for its story). */
  menuOpen?: boolean;
  /** Whether the page is dark now, for the light/dark switch. */
  dark?: boolean;
  /** Flips the page between light and dark; without it there is no switch. */
  onToggleTheme?: () => void;
  /** The footer's Feedback form; without it there is no Feedback link. */
  feedback?: LandingFeedback;
}

/** What the landing screen says when Dropbox ended this device’s session and signed it out. */
export const DROPBOX_SIGNED_OUT =
  'Dropbox signed you out. Connect again to carry on; changes waiting on this device are kept.';

interface NavLink {
  label: string;
  href: string;
  onClick?: () => void;
}

/** Whether the bar lies over the hero or the page's end, both navy, and is tinted to match; between them, the page's own colour. */
function useOverNavy(bar: RefObject<HTMLElement | null>, navies: RefObject<HTMLElement | null>[]) {
  const [overHero, setOverHero] = useState(true);
  const sections = useRef(navies);
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return;
    const under = new Set<Element>();
    let io: IntersectionObserver | undefined;
    // The bar changes over as an edge passes the middle of its row, whether or not the menu is open: only a line there is watched.
    const watch = () => {
      io?.disconnect();
      under.clear();
      const line = Math.round((bar.current?.firstElementChild?.getBoundingClientRect().height ?? 0) / 2);
      io = new IntersectionObserver(
        (seen) => {
          for (const s of seen) {
            if (s.isIntersecting) under.add(s.target);
            else under.delete(s.target);
          }
          setOverHero(under.size > 0);
        },
        { rootMargin: `${-line}px 0px ${line + 1 - innerHeight}px 0px` },
      );
      for (const navy of sections.current) if (navy.current) io.observe(navy.current);
    };
    watch();
    addEventListener('resize', watch);
    return () => {
      removeEventListener('resize', watch);
      io?.disconnect();
    };
  }, [bar]);
  return overHero;
}

type At = (name: string) => string;

function LandingBar({
  ref,
  at,
  nav,
  overHero,
  menuOpen,
  dark,
  onToggleTheme,
}: {
  ref: RefObject<HTMLElement | null>;
  at: At;
  nav: NavLink[];
  overHero: boolean;
  menuOpen: boolean;
  dark: boolean;
  onToggleTheme?: () => void;
}) {
  const [open, setOpen] = useState(menuOpen);
  // The switch names, and draws, the look it switches to. It sits at the right edge of the bar at every width.
  const themeLabel = dark ? 'Light appearance' : 'Dark appearance';
  const themeGlyph = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[dark ? 'sun' : 'moon']} />
    </svg>
  );
  return (
    <header className="landing-nav" ref={ref} data-over-hero={overHero || undefined}>
      <div className="landing-nav-in">
        <button
          type="button"
          className="landing-burger"
          aria-expanded={open}
          aria-controls={at('menu')}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="landing-sr">Menu</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={open ? 'M6 6l12 12M18 6 6 18' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </button>
        <a className="landing-brand" href={`#${at('top')}`}>
          <Mark />
          <span>Dollar Duty</span>
          <span className="landing-beta">Beta</span>
        </a>
        <nav className="landing-links" aria-label="Main">
          {nav.map((n) => (
            <a key={n.label} href={n.href} onClick={n.onClick}>
              {n.label}
            </a>
          ))}
        </nav>
        {onToggleTheme && (
          <button
            type="button"
            className="landing-theme"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={onToggleTheme}
          >
            {themeGlyph}
          </button>
        )}
      </div>
      {open && (
        <nav id={at('menu')} className="landing-menu" aria-label="Main (menu)">
          {nav.map((n) => (
            <a
              key={n.label}
              href={n.href}
              onClick={() => {
                setOpen(false);
                n.onClick?.();
              }}
            >
              {n.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

function Features() {
  return (
    <section className="landing-features">
      <Ground of="features" tint />
      <div className="landing-wrap">
        <h2 className="landing-start-title">The everyday things, too</h2>
        <ul className="landing-grid">
          {FEATURES.map((f) => (
            <li key={f.title}>
              <Sketch of={f.sketch} />
              <div>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Questions({ at }: { at: At }) {
  return (
    <section className="landing-start landing-faq" aria-labelledby={at('faq')}>
      <Ground of="questions" />
      <div className="landing-wrap">
        <h2 id={at('faq')} className="landing-start-title">
          Questions
        </h2>
        <div className="landing-questions">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>
                <h3>{f.q}</h3>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/** The two ways in. The demo leads, but for someone Dropbox signed out, who has a budget to go back to: every way in
 *  reconnects them, as opening could make a second, starter budget. */
function Actions({
  signedOut,
  onConnect,
  canConnect,
  demoHref,
}: {
  signedOut: boolean;
  onConnect: () => void;
  canConnect: boolean;
  demoHref: string;
}) {
  const [demoKind, connectKind] = signedOut ? ['soft', 'primary'] : ['primary', 'soft'];
  const demo = (
    <a className={`landing-btn landing-btn-lg landing-btn-${demoKind}`} href={demoHref}>
      Try the demo
    </a>
  );
  return (
    <div className="landing-actions">
      {!signedOut && demo}
      <button
        type="button"
        className={`landing-btn landing-btn-lg landing-btn-${connectKind}`}
        disabled={!canConnect}
        onClick={onConnect}
      >
        {signedOut ? 'Connect Dropbox' : 'Open or create a budget'}
      </button>
      {signedOut && demo}
    </div>
  );
}

export function Landing({
  onOpen,
  onReconnect,
  canConnect = true,
  keyField,
  homeScreenHint,
  signedOutByDropbox = false,
  demoHref,
  menuOpen = false,
  dark = false,
  onToggleTheme,
  feedback,
}: LandingProps) {
  // What the person says they have, in "I have…"; the AI assistants link picks its own.
  const [have, setHave] = useState('ynab4');
  const bar = useRef<HTMLElement>(null);
  const hero = useRef<HTMLElement>(null);
  const close = useRef<HTMLElement>(null);
  const foot = useRef<HTMLElement>(null);
  // Ids are per instance, so the stories can show several copies of the page in one canvas.
  const uid = useId();
  const at = (name: string) => `${uid}-${name}`;
  const overHero = useOverNavy(bar, [hero, close, foot]);
  const feedbackState = useFeedback(feedback);
  // Another page's link to a part of this one (the docs' bar: /#features). Its ids are this copy's own, so the page goes there itself.
  useEffect(() => {
    const name = { '#features': 'features', '#how': 'how', '#assistants': 'start' }[location.hash];
    if (!name) return;
    if (name === 'start') setHave('agent');
    document.getElementById(at(name))?.scrollIntoView();
  }, []);
  const nav: NavLink[] = [
    { label: 'Features', href: `#${at('features')}` },
    { label: 'How it works', href: `#${at('how')}` },
    { label: 'AI assistants', href: `#${at('start')}`, onClick: () => setHave('agent') },
    { label: 'Docs', href: '/docs' },
    { label: 'Demo', href: demoHref },
  ];
  const actions = (
    <Actions
      signedOut={signedOutByDropbox}
      onConnect={signedOutByDropbox ? onReconnect : onOpen}
      canConnect={canConnect}
      demoHref={demoHref}
    />
  );
  return (
    <div className="landing">
      <LandingBar
        ref={bar}
        at={at}
        nav={nav}
        overHero={overHero}
        menuOpen={menuOpen}
        dark={dark}
        onToggleTheme={onToggleTheme}
      />

      <main>
        <section className="landing-hero" ref={hero} id={at('top')}>
          <div className="landing-wrap landing-hero-words">
            {/* Read out whole; drawn with the mascot's own hat on the o. */}
            <Headline />
            {signedOutByDropbox ? (
              <p className="landing-lead" role="status">
                {DROPBOX_SIGNED_OUT}
              </p>
            ) : (
              <p className="landing-lead">
                Know what’s left before you spend it. A free budget app for phone and computer, kept in your own
                Dropbox.
              </p>
            )}
            {!signedOutByDropbox && <WorksWith href={`#${at('start')}`} onPick={setHave} />}
            {actions}
            {/* Signed out by Dropbox, the budget is already made: there is nothing to set up. */}
            {!signedOutByDropbox && (
              <>
                <p className="landing-asks">
                  You’ll sign in with Dropbox to open a budget. This is a beta, so try a copy of yours first.
                </p>
                <p className="landing-assistant">
                  Have an AI assistant? <CopyPrompt line />
                </p>
              </>
            )}
            {keyField && <div className="landing-key">{keyField}</div>}
          </div>
          <div className="landing-wrap landing-hero-shot">
            <div className="landing-hero-pair">
              <Shot kind="desktop" pic={HERO[0]} />
              <Shot kind="phone" pic={HERO[1]} />
              <Peek />
              {/* The mouse's second way to the demo: the button above is the one a keyboard and a screen reader meet. */}
              {/* biome-ignore lint/a11y/useAnchorContent: tabIndex -1 keeps the keyboard off it, and the same link is above */}
              <a className="landing-over" href={demoHref} tabIndex={-1} aria-hidden="true">
                <span className="landing-btn landing-btn-lg landing-btn-primary">Try the demo</span>
              </a>
            </div>
          </div>
        </section>

        <Workflows id={at('features')} />

        <section className="landing-start landing-from" aria-labelledby={at('start')}>
          <Ground of="start" tint />
          <div className="landing-wrap landing-from-in">
            <div className="landing-from-head">
              <Sketch of="moving" />
              <h2 id={at('start')} className="landing-start-title">
                Start with the budget you have
              </h2>
            </div>
            <Starts id={have} onPick={setHave} />
          </div>
        </section>

        <section className="landing-rows" id={at('how')} aria-label="How it works">
          <div className="landing-wrap landing-row is-flip">
            <Ground of="private" />
            <div className="landing-row-text">
              <Sketch of="private" />
              <h2>Your budget is none of our business</h2>
              <p>
                It lives in your own Dropbox. No Dollar Duty server ever sees it. <a href="/privacy">More on privacy</a>
                .
              </p>
            </div>
            <div className="landing-stage">
              <div className="landing-trip">
                <Devices />
                <Way both />
                <Dropbox />
              </div>
            </div>
          </div>
          <Reports />
        </section>

        <Features />

        <Questions at={at} />

        <section className="landing-close" ref={close} aria-labelledby={at('close')}>
          <div className="landing-wrap">
            <h2 id={at('close')} className="landing-start-title">
              Give this month’s dollars something to do
            </h2>
            {actions}
          </div>
        </section>
      </main>

      <footer className="landing-foot" ref={foot}>
        <div className="landing-wrap landing-foot-in">
          <div className="landing-foot-brand">
            <a className="landing-brand" href={`#${at('top')}`}>
              <Mark />
              <span>Dollar Duty</span>
            </a>
            <p>
              An independent project: not made by, affiliated with or endorsed by YNAB or Dropbox. YNAB is a trademark
              of its owner.
            </p>
          </div>
          <nav className="landing-foot-links" aria-label="Footer">
            <h3>Explore</h3>
            {nav.map((n) => (
              <a key={n.label} href={n.href} onClick={n.onClick}>
                {n.label}
              </a>
            ))}
            <a href="/privacy">Privacy</a>
            {feedback && <FeedbackButton state={feedbackState} formId={at('feedback')} />}
          </nav>
        </div>
        {feedback && feedbackState.feedbackOpen && (
          <div className="landing-wrap">
            <FeedbackForm id={at('feedback')} feedback={feedback} state={feedbackState} />
          </div>
        )}
      </footer>
      {homeScreenHint}
    </div>
  );
}
