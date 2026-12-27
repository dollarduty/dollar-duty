// What a browser must have before Dollar Duty mounts, and the plain static page shown when it does not. A browser that
// blocks site data or an old Safari can fail before React renders anything, so the entry points check these first and
// draw this page without React. The upgrade wording comes from SyncUnsupportedError's source (engine/sync/lock.ts).
import { UPGRADE_TEXT } from '../../engine/sync';

export type MissingFeature = 'site-data' | 'web-locks' | 'resize-observer' | 'random-uuid' | 'structured-clone';

const MISSING_WORDS: Record<MissingFeature, string> = {
  'site-data': 'This browser is blocking site data, so Dollar Duty can’t keep your budget on this device.',
  'web-locks': 'This browser has no Web Locks, which Dollar Duty needs to sync your budget safely.',
  'resize-observer': 'This browser is too old to lay out the screen (it has no ResizeObserver).',
  'random-uuid': 'This browser is too old to make new IDs (it has no crypto.randomUUID).',
  'structured-clone': 'This browser is too old to read your budget (it has no structuredClone).',
};

const OLD_BROWSER: MissingFeature[] = ['web-locks', 'resize-observer', 'random-uuid', 'structured-clone'];

/**
 * Whether localStorage can be used. A browser that blocks site data throws on reading it; a full one throws only on
 * writing (QuotaExceededError), and still holds this device's changes, so it is usable: the app opens and says it is full.
 */
export function localStorageUsable(): boolean {
  let storage: Storage | undefined;
  try {
    storage = globalThis.localStorage;
    if (!storage) return false;
    storage.getItem('__dollar_duty_support_check__');
  } catch {
    return false;
  }
  const key = '__dollar_duty_support_check__';
  try {
    storage.setItem(key, '1');
    storage.removeItem(key);
    return true;
  } catch (e) {
    return e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
  }
}

function hasLocks(): boolean {
  try {
    const locks = (globalThis.navigator as { locks?: { request?: unknown } } | undefined)?.locks;
    return typeof locks?.request === 'function';
  } catch {
    return false;
  }
}

function hasRandomUUID(): boolean {
  try {
    return typeof globalThis.crypto?.randomUUID === 'function';
  } catch {
    return false;
  }
}

/** The hard requirements this browser lacks. indexedDB is optional: without it the app opens and syncs, without its cache. */
export function missingBrowserFeatures(): MissingFeature[] {
  const missing: MissingFeature[] = [];
  if (!localStorageUsable()) missing.push('site-data');
  if (!hasLocks()) missing.push('web-locks');
  if (typeof globalThis.ResizeObserver !== 'function') missing.push('resize-observer');
  if (!hasRandomUUID()) missing.push('random-uuid');
  if (typeof globalThis.structuredClone !== 'function') missing.push('structured-clone');
  return missing;
}

/** The static page's HTML. The same words on phone and desktop, and no app state or budget data is touched. */
export function unsupportedBrowserHtml(missing: MissingFeature[]): string {
  const items = missing.map((feature) => `<li>${MISSING_WORDS[feature]}</li>`).join('');
  const advice: string[] = [];
  if (missing.includes('site-data')) advice.push('Allow site data for this site or leave private browsing, then reload.');
  if (missing.some((feature) => OLD_BROWSER.includes(feature))) advice.push(`On a Mac, update Safari or use a current browser. ${UPGRADE_TEXT}`);
  const action = advice.length
    ? `<p style="margin: 0 0 8px;">${advice.join(' ')}</p>`
    : '';
  return `<main style="max-width: 32rem; margin: 15vh auto 0; padding: 0 24px; font-family: system-ui, -apple-system, sans-serif; font-size: 16px; line-height: 1.5;">
  <h1 style="font-size: 1.5rem; margin: 0 0 12px;">Dollar Duty can’t run in this browser</h1>
  <p style="margin: 0 0 8px;">This browser is missing something Dollar Duty needs:</p>
  <ul style="margin: 0 0 16px; padding-inline-start: 1.25em;">${items}</ul>
  ${action}
</main>`;
}

/** Draw the unsupported-browser page into the app's root element (plain DOM, no React). */
export function renderUnsupportedBrowser(target: HTMLElement | null, missing: MissingFeature[]): void {
  if (target) target.innerHTML = unsupportedBrowserHtml(missing);
}
