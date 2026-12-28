// The landing page: the first screen with no budget open, laid out after actualbudget.org. One component for every
// screen: it reflows on its own width (container queries in src/styles/landing/landing.css), so the same markup is the
// phone page at 390 and the desktop page at 1440.
//
// Its pictures are made, never drawn by hand: they are photographs of the real app on the demo
// budget, in light and dark (src/assets/landing; CONTRIBUTING.md, "What isn't here"). The other apps' icons (src/assets/apps) are their own, there to
// say which app is meant and nothing more. Run it again after the app's look changes and the page shows the app as it is.
//
//   1. Sticky nav: mark + name, links, theme switch. Under 900px: hamburger, name, theme switch.
//   2. Hero: headline, lead, Open or create a budget and Try the demo, what it costs, the setup prompt for
//      an AI assistant, then the app on a desktop and a phone, with an agent looking over the top (peek.tsx). Behind it
//      all, dollars at work: a background, one for a desktop's width and one for a phone's.
//   Below the hero, one rule: words are on paper, the app is on a panel of the hero's navy (`.landing-stage`), and a
//   small drawing stands only where it says what the words beside it say (sketch.tsx). The page ends on the navy it began on, with the crew walking home.
//   3. What you'll do with it: four workflows in a sideways row, each played in the app's own screens (workflows.tsx).
//   4. "I have…": what you have now picks the one start shown, the app's own screen for it beside what comes across
//      (starts.tsx).
//   5. Two zig-zag rows, one look: where the budget is kept; whose numbers to keep, YNAB 4's or new YNAB's, each with its
//      screen. One column on a phone. Then the desktop's reports, each drawing itself in turn (reports.tsx).
//   6. Features, then questions, each opening in place, then the two buttons once more and the footer.
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import actual from '../../assets/apps/actual.png';
import dropbox from '../../assets/apps/dropbox.png';
import nynab from '../../assets/apps/nynab.png';
import ynab4 from '../../assets/apps/ynab4.png';
import ours from '../../assets/brand/icon.svg';
import sizes from '../../assets/landing/shots.json';
import { CopyPrompt } from './copy-prompt';
import { Headline } from './headline';
import { FeedbackButton, FeedbackForm, type LandingFeedback, useFeedback } from './landing-feedback';
import { Peek } from './peek';
import { Reports } from './reports';
import { Sketch, type SketchName } from './sketch';
import { Picks, Starts } from './starts';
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
const Picture = ({ pic, lazy }: { pic: Pic; lazy?: boolean }) => (
  <>
    {(['light', 'dark'] as const).map((k) => (
      <img
        key={k}
        className={`landing-pic landing-pic-${k}`}
        src={pic[k]}
        alt={pic.alt}
        width={pic.w}
        height={pic.h}
        loading={lazy ? 'lazy' : 'eager'}
        decoding="async"
      />
    ))}
  </>
);

/** A screenshot in a device frame, or a `crop` of a phone's screen with none. `kind` also picks where it shows (landing.css). */
function Shot({ kind, pic, lazy }: { kind: 'desktop' | 'phone' | 'wide' | 'crop'; pic: Pic; lazy?: boolean }) {
  if (kind === 'phone') {
    return (
      <figure className="landing-shot landing-shot-phone">
        <div className="landing-phone-screen">
          <Picture pic={pic} lazy={lazy} />
        </div>
      </figure>
    );
  }
  return (
    <figure className={`landing-shot landing-shot-${kind}`}>
      {kind !== 'crop' && (
        <div className="landing-win-bar" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
      <Picture pic={pic} lazy={lazy} />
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

// Whose numbers a budget follows is chosen once, as it is made or imported (engine/budget/model/rules.ts), so neither is sold as
// the only way.
const CARRY = 'Dining out, overspent in October, with an arrow that keeps it in the category';
const carry = {
  wide: shot('carry-desktop', `${CARRY}, and November beside it`),
  phone: shot('carry-phone', 'Dining out, overspent, with an arrow that keeps it in the category'),
};
// Actual's numbers are YNAB4's: overspending comes off next month unless a category rolls it over, with an arrow, and a
// card is an account like any other (vendor/actual, "Rollover overspending"). So its budgets come in on YNAB4's
// (engine/import/actual-convert.ts), and its picture is the same one.
const NUMBERS = [
  {
    id: 'ynab4',
    title: 'YNAB4',
    icon: ynab4,
    line: 'The red arrow: a category can stay overspent until you pay it back.',
    ...carry,
  },
  {
    id: 'nynab',
    title: 'nYNAB',
    icon: nynab,
    line: 'Overspending comes out of next month’s Ready to Assign, and each card’s payment is set aside as you spend.',
    wide: shot(
      'nynab-desktop',
      'October and November with Ready to Assign, and a Credit Card Payments group above the categories',
    ),
    phone: shot('nynab-phone', 'Ready to Assign, and the money set aside for the Visa under Credit Card Payments'),
  },
  {
    id: 'actual',
    title: 'Actual Budget',
    icon: actual,
    line: 'The same arrow: a category can roll its overspending over. Cards need no payment category.',
    ...carry,
  },
];
/** The numbers a person already knows, YNAB4's, nYNAB's or Actual's: one app's screen at a time. */
function Numbers() {
  const [id, setId] = useState('ynab4');
  const n = NUMBERS.find((x) => x.id === id) ?? NUMBERS[0];
  return (
    <div className="landing-wrap landing-row">
      <div className="landing-row-text">
        <Sketch of="numbers" />
        <h2>Keep the numbers you know</h2>
        <p>
          Not every app counts overspending and cards the same way. Bring your budget in and keep the way you’re used
          to.
        </p>
        <fieldset className="landing-have" aria-label="Whose numbers">
          <Picks of={NUMBERS} id={id} onPick={setId} />
        </fieldset>
        <p className="landing-numbers" aria-live="polite">
          {n.line}
        </p>
      </div>
      <div className="landing-stage">
        <div className="landing-show-shot" key={id}>
          <Shot kind="wide" pic={n.wide} lazy />
          <Shot kind="crop" pic={n.phone} lazy />
        </div>
      </div>
    </div>
  );
}

/** The setup prompt as plain text, to read before handing it over. */
const PROMPT_PAGE = '/setup-prompt.txt';

// The alt texts name what each screen shows, never its figures: the figures are the demo budget's and change with it.
const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'Is it free?',
    a: 'Yes. Dollar Duty is free, with no Dollar Duty account.',
  },
  {
    q: 'Is it open source?',
    a: (
      <>
        Not yet. It may be one day, if enough people use it and want the code. The command line is already{' '}
        <a href="https://www.npmjs.com/package/dollar-duty">on npm</a>, under the MIT license.
      </>
    ),
  },
  {
    q: 'Is it ready for my real budget?',
    a: 'Dollar Duty is in beta: it works, but it’s new and made by one person in their spare time. Beside YNAB4 it only adds its own files, and YNAB4 keeps its own backups. Try it on a copy of your budget first, and tell us if anything looks wrong.',
  },
  {
    q: 'What if Dollar Duty goes away?',
    a: 'Your budget stays in your Dropbox, and YNAB4 can still open it. If it uses nYNAB’s numbers, YNAB4 shows different ones. You can export your transactions as CSV or QIF, and your budget as CSV, whenever you like.',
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
    q: 'Does it work with nYNAB?',
    a: 'You can import a plan from nYNAB with an access token or a .json file.',
  },
  {
    q: 'Can I move from Actual Budget?',
    a: 'Yes. Export your budget from Actual’s settings and import the .zip file.',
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
  {
    q: 'Where does my data go?',
    a: 'Your device and your own Dropbox. No Dollar Duty server receives or stores your budget.',
  },
  {
    q: 'Does it work offline?',
    a: 'Yes. Transactions you enter wait on your device and upload when you’re back online, and the app shell is cached for offline use.',
  },
];

const HERO = [
  shot(
    'budget-desktop',
    'Dollar Duty on a desktop: the month’s budget, its categories in groups, and one category’s target beside them',
  ),
  shot('budget-phone', 'Dollar Duty on a phone: the Budget tab, with the month’s Available to Budget'),
];

const FEATURES: { sketch: SketchName; title: string; body: string }[] = [
  {
    sketch: 'devices',
    title: 'Phone and desktop',
    body: 'One app for both, in light or dark. Add it to your Home Screen and it opens like any other app.',
  },
  { sketch: 'target', title: 'Targets', body: 'Say what a category needs and see what’s still short.' },
  { sketch: 'scheduled', title: 'Scheduled transactions', body: 'Enter bills before they’re due.' },
  { sketch: 'months', title: 'Several months at once', body: 'On a computer, see as many side by side as fit.' },
  { sketch: 'reports', title: 'Reports', body: 'See where the money went, by category, group or payee.' },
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

function Features({ at }: { at: At }) {
  return (
    <section className="landing-features" id={at('features')}>
      <div className="landing-wrap">
        <h2 className="landing-start-title">Everything for the daily budget</h2>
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
  // After Dropbox signed the device out, every way in reconnects: opening could make a second, starter budget.
  const start = (cls: string, label: string, reconnect: string) => (
    <button
      type="button"
      className={`landing-btn landing-btn-primary ${cls}`}
      disabled={!canConnect}
      onClick={signedOutByDropbox ? onReconnect : onOpen}
    >
      {signedOutByDropbox ? reconnect : label}
    </button>
  );
  const demo = (
    <a className="landing-btn landing-btn-lg landing-btn-soft" href={demoHref}>
      Try the demo
    </a>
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
                Know what’s left before you spend it. A free budget for your phone and computer, kept in your own
                Dropbox.
              </p>
            )}
            <div className="landing-actions">
              {start('landing-btn-lg', 'Open or create a budget', 'Connect Dropbox')}
              {demo}
            </div>
            {/* Signed out by Dropbox, the budget is already made: there is nothing to set up. */}
            {!signedOutByDropbox && (
              <p className="landing-assistant">
                Have an AI assistant? <CopyPrompt line />
              </p>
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
                <span className="landing-btn landing-btn-lg landing-btn-soft">Try the demo</span>
              </a>
            </div>
          </div>
        </section>

        <Workflows />

        <section className="landing-start landing-from" aria-labelledby={at('start')}>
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
            <div className="landing-row-text">
              <Sketch of="private" />
              <h2>Your budget is none of our business</h2>
              <p>It lives in your own Dropbox. No Dollar Duty server ever sees it.</p>
            </div>
            <div className="landing-stage">
              <div className="landing-trip">
                <Devices />
                <Way both />
                <Dropbox />
              </div>
            </div>
          </div>
          <Numbers />
          <Reports />
        </section>

        <Features at={at} />

        <Questions at={at} />

        <section className="landing-close" ref={close} aria-labelledby={at('close')}>
          <div className="landing-wrap">
            <h2 id={at('close')} className="landing-start-title">
              Give this month’s dollars something to do
            </h2>
            <div className="landing-actions">
              {start('landing-btn-lg', 'Open or create a budget', 'Connect Dropbox')}
              {demo}
            </div>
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
