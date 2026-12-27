// The install guide: one sheet with the phone's own three steps, over the budget.
// iOS Safari and Android Chrome each get their own steps, icons and closing note; Settings shows the same page.
import { useRef } from 'react';
import appIcon from '../../../assets/brand/icon.svg';
import { CloseButton, type IosSheet, useElementEvent } from '../../kit';
import type { InstallPlatform } from './ios-install';

type StepArt = 'share' | 'add' | 'home' | 'chrome' | 'install';

interface Step {
  title: string;
  body: string;
  art: StepArt;
}

interface InstallCopy {
  browser: string;
  app: string;
  chip: string;
  heading: string;
  steps: Step[];
  note: string;
}

const IOS_STEPS: Step[] = [
  {
    title: 'Tap Share in Safari',
    body: 'With Dollar Duty open in Safari, tap the Share button in the toolbar.',
    art: 'share',
  },
  {
    title: 'Tap Add to Home Screen',
    body: 'Scroll the share sheet and choose Add to Home Screen, then tap Add.',
    art: 'add',
  },
  {
    title: 'Open from your Home Screen',
    body: 'Find the new Dollar Duty icon, open it and connect Dropbox there.',
    art: 'home',
  },
];

const ANDROID_STEPS: Step[] = [
  {
    title: 'Open the Chrome menu',
    body: 'With Dollar Duty open in Chrome, tap the ⋮ menu beside the address bar.',
    art: 'chrome',
  },
  {
    title: 'Choose Install app',
    body: 'Tap Install app (or Add to Home screen), then confirm with Install.',
    art: 'install',
  },
  {
    title: 'Open from your Home Screen',
    body: 'Find the new Dollar Duty icon, open it and sign in to Dropbox.',
    art: 'home',
  },
];

export const INSTALL_COPY: Record<InstallPlatform, InstallCopy> = {
  ios: {
    browser: 'Safari',
    app: 'Home Screen app',
    chip: 'iOS',
    heading: 'On this iPhone',
    steps: IOS_STEPS,
    note: 'A Home Screen app keeps its own sign-in and saved copy. Add it before you connect in Safari to avoid a second sign-in and a second device.',
  },
  android: {
    browser: 'Chrome',
    app: 'Installed app',
    chip: 'Android',
    heading: 'On this Android phone',
    steps: ANDROID_STEPS,
    note: 'The installed app keeps its own sign-in and saved copy. Install it before you connect in Chrome to avoid a second sign-in and a second device.',
  },
};

function ShareGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlusSquareGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 8v8M8 12h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function DotsVerticalGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="5.5" r="1.8" fill="currentColor" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <circle cx="12" cy="18.5" r="1.8" fill="currentColor" />
    </svg>
  );
}

function InstallGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M12 4v10m-4-4 4 4 4-4M5 20h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StepGlyph({ art }: { art: StepArt }) {
  if (art === 'home') return <img src={appIcon} alt="" width={38} height={38} />;
  const glyph =
    art === 'share' ? (
      <ShareGlyph />
    ) : art === 'add' ? (
      <PlusSquareGlyph />
    ) : art === 'chrome' ? (
      <DotsVerticalGlyph />
    ) : (
      <InstallGlyph />
    );
  return <span className="ios-install-step-glyph">{glyph}</span>;
}

/** The guide's content: the hero card, the phone's three steps and its closing note. */
export function InstallGuideContent({ platform }: { platform: InstallPlatform }) {
  const copy = INSTALL_COPY[platform];
  return (
    <>
      <div className="ios-install-hero">
        <img src={appIcon} alt="" width={62} height={62} />
        <div className="ios-install-hero-text">
          <h2>Dollar Duty</h2>
          <p>{`${copy.browser} · ${copy.app}`}</p>
        </div>
        <span className="ios-install-chip">{copy.chip}</span>
      </div>
      <section className="ios-section ios-install-section">
        <h3 className="ios-section-header">{copy.heading}</h3>
        <ol className="ios-install-steps">
          {copy.steps.map((step, i) => (
            <li key={step.title} className="ios-install-step">
              <span className="ios-install-step-num" aria-hidden="true">
                {i + 1}
              </span>
              <div className="ios-install-step-copy">
                <strong>{step.title}</strong>
                <p>{step.body}</p>
              </div>
              <StepGlyph art={step.art} />
            </li>
          ))}
        </ol>
        <p className="ios-section-footer">{copy.note}</p>
      </section>
    </>
  );
}

/** The Steps sheet, opened from the app bar's Install App row: the whole guide at once, with Done at the bottom. */
export function InstallGuideSheet({ platform, onClose }: { platform: InstallPlatform; onClose: () => void }) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  return (
    <ios-sheet ref={sheet} label="Install Dollar Duty">
      <ios-nav-stack>
        <CloseButton />
        <ios-page heading="Install Dollar Duty">
          <div className="ios-page-body ios-install-body">
            <InstallGuideContent platform={platform} />
            <button type="button" className="ios-install-done" onClick={() => sheet.current?.close()}>
              Done
            </button>
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
