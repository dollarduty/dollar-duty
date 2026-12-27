// Adding Dollar Duty to a phone's Home Screen or installing it as an app. A Home Screen app and an installed Chrome
// app keep their own storage, so connecting in the browser and then installing means a second Dropbox sign-in and a
// second YNAB 4 device. The guide is offered on iPhone/iPad Safari and Android Chrome outside standalone display mode;
// other browsers and desktops are untouched.
import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Settings } from '../../../engine/prefs';
import { useDevice } from '../../context';
import { usePopoverFocus } from '../../kit/popover-focus';

export interface InstallEnvironment {
  userAgent: string;
  maxTouchPoints: number;
  /** navigator.standalone, set by iOS Safari in a Home Screen app. */
  standalone: boolean;
  /** A standalone display mode (an installed app, with or without its own toolbar). */
  displayStandalone: boolean;
}

/** Which phone's install guide to show: iOS Safari's Home Screen steps, or Android Chrome's app steps. */
export type InstallPlatform = 'ios' | 'android';

/** Whether this is iOS Safari itself, not another iOS browser sharing WebKit or a Mac. */
export function isIosSafari(userAgent: string, maxTouchPoints: number): boolean {
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (!ios) return false;
  // Chrome, Firefox, Edge, Opera, DuckDuckGo and the Google app on iOS all put their own tag in the UA.
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//.test(userAgent)) return false;
  return /Safari\//.test(userAgent);
}

/** Whether this is Chrome on Android itself, not another Android browser or a WebView. */
export function isAndroidChrome(userAgent: string): boolean {
  if (!/Android\b/.test(userAgent) || !/Chrome\/\d/.test(userAgent)) return false;
  return !/EdgA|OPR|SamsungBrowser|Firefox|FxiOS|DuckDuckGo|; wv\)/.test(userAgent);
}

/** Which phone's install guide to show here, or null in an installed app, on a desktop or in a browser without one. */
export function installPlatform(env: InstallEnvironment): InstallPlatform | null {
  if (env.standalone || env.displayStandalone) return null;
  if (isIosSafari(env.userAgent, env.maxTouchPoints)) return 'ios';
  if (isAndroidChrome(env.userAgent)) return 'android';
  return null;
}

/** Show the Home Screen steps on iPhone/iPad Safari unless the app is already running from the Home Screen. */
export function needsHomeScreenHint(env: InstallEnvironment): boolean {
  return installPlatform(env) === 'ios';
}

/** This browser's detection inputs, read when called. */
export function browserInstallEnvironment(): InstallEnvironment {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { standalone?: boolean });
  let displayStandalone = false;
  try {
    if (typeof matchMedia === 'function') {
      displayStandalone = [
        '(display-mode: standalone)',
        '(display-mode: minimal-ui)',
        '(display-mode: fullscreen)',
      ].some((query) => matchMedia(query).matches);
    }
  } catch {
    displayStandalone = false;
  }
  return {
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    standalone: nav?.standalone === true,
    displayStandalone,
  };
}

export function installPlatformNow(): InstallPlatform | null {
  return installPlatform(browserInstallEnvironment());
}

/** Kept on this phone: the Home Screen warning is shown once per device; Settings always has the guide. */
const HINT = { name: 'home-screen-hint', defaults: { dismissed: false } };

/** Whether this browser is running as an installed app (a Home Screen app or standalone Chrome), where the warning must stay away. */
export function inInstalledApp(env = browserInstallEnvironment()): boolean {
  return env.standalone || env.displayStandalone;
}

/** Whether tapping Open or create a budget in the phone view should raise the Home Screen warning first. Any phone browser outside an installed app gets it, not only iPhone Safari (the connect demo runs in the phone view on a desktop too). */
export function homeScreenHintPending(settings: Settings): boolean {
  return !inInstalledApp() && !settings.section(HINT.name, HINT.defaults).get().dismissed;
}

function ShareGlyph() {
  return (
    <svg className="install-share-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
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

export interface HomeScreenHintProps {
  /** Closes the warning without connecting, so the person can add the app first. */
  onClose: () => void;
  /** Ignores the warning and carries on to connect in this browser. */
  onContinue: () => void;
}

/** The landing page's one-time Home Screen warning, raised as a dialog after Open or create a budget in the phone view. */
export function HomeScreenHint({ onClose, onContinue }: HomeScreenHintProps) {
  const { settings } = useDevice();
  const [shown, setShown] = useState(() => homeScreenHintPending(settings));
  if (!shown) return null;
  return (
    <HomeScreenDialog settings={settings} onClose={onClose} onContinue={onContinue} onDone={() => setShown(false)} />
  );
}

function HomeScreenDialog({
  settings,
  onClose,
  onContinue,
  onDone,
}: HomeScreenHintProps & { settings: Settings; onDone: () => void }) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const seen = () => settings.section(HINT.name, HINT.defaults).set({ dismissed: true });
  const close = () => {
    seen();
    onDone();
    onClose();
  };
  const proceed = () => {
    seen();
    onDone();
    onContinue();
  };
  usePopoverFocus(box, true, close);
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: a tap outside closes the warning; Got it and Escape are the keyboard path
    // biome-ignore lint/a11y/useKeyWithClickEvents: a tap outside closes the warning; Got it and Escape are the keyboard path
    <div
      className="landing-install"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="landing-install-card" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={box}>
        <h2 id={titleId} className="landing-install-title">
          Add to Home Screen first
        </h2>
        <p className="landing-install-body">
          Tap Share <ShareGlyph />, then <strong>Add to Home Screen</strong>. Open Dollar Duty from its icon and connect
          Dropbox there.
        </p>
        <p className="landing-install-why">
          The Home Screen app keeps its own sign-in, so adding it first avoids a second sign-in and a second device.
        </p>
        <div className="landing-install-actions">
          <button type="button" className="landing-btn landing-btn-primary landing-btn-lg" onClick={close}>
            Got it
          </button>
          <button type="button" className="landing-btn landing-btn-soft landing-btn-lg" onClick={proceed}>
            Continue anyway
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
