// A small in-page test runner for checking the UI in a real browser (Safari in the iOS Simulator,
// or any desktop browser): open the app with `?demo&e2e` in development.
// Tests find things the way a person does, by visible text and accessible names, so the same tests
// run against old and new versions of a screen.

type Test = { name: string; fn: () => Promise<void> };
const tests: Test[] = [];

export function test(name: string, fn: () => Promise<void>) {
  tests.push({ name, fn });
}

let cleanup: (() => Promise<void>) | null = null;
/** Runs after every test, passed or not, to put the app back where the next test expects it. */
export function afterEach(fn: () => Promise<void>) {
  cleanup = fn;
}

export class AssertionError extends Error {}

let diagnose: (() => string) | null = null;
/** Extra state to add to timeout messages, to see why a wait failed. */
export function onTimeoutDescribe(fn: () => string) {
  diagnose = fn;
}

export function expectEqual<T>(actual: T, expected: T, what = 'value') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new AssertionError(`${what}: expected ${e}, got ${a}`);
}

export function expectTrue(value: unknown, what: string) {
  if (!value) throw new AssertionError(what);
}

/** Where a check's time went: asleep (fixed pauses and poll gaps), and searching the page (find calls). */
const spent = { sleep: 0, find: 0, polls: 0 };
export const sleep = (ms: number) => {
  spent.sleep += ms;
  return new Promise((r) => setTimeout(r, ms));
};

/**
 * A hidden page doesn't run animations, so nothing that waits for one would finish. When the page
 * isn't on screen, jump time-based animations to their end; scroll-linked ones are left alone.
 */
function fastForwardIfHidden() {
  if (document.visibilityState !== 'hidden') return;
  for (const a of document.getAnimations()) {
    if (a.timeline !== document.timeline || a.playState !== 'running') continue;
    try {
      a.finish();
    } catch {
      // An endless animation can't finish; leave it.
    }
  }
}

export async function waitFor<T>(find: () => T | null | undefined | false, what: string, timeout = 4000): Promise<T> {
  const start = performance.now();
  for (;;) {
    fastForwardIfHidden();
    const t = performance.now();
    const found = find();
    spent.find += performance.now() - t;
    spent.polls++;
    if (found) return found;
    if (performance.now() - start > timeout)
      throw new AssertionError(`Timed out waiting for ${what}${diagnose ? ` [${diagnose()}]` : ''}`);
    await sleep(30);
  }
}

/** Rendered, not hidden, not inside an inert or aria-hidden part of the page, and not pushed off to the side. */
export function isShown(el: Element): boolean {
  if (el.closest('[inert], [aria-hidden="true"], [hidden]')) return false;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  // Off to the left or right means another page of a navigation stack; scrolled out of view vertically still counts.
  if (r.right <= 1 || r.left >= innerWidth - 1) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

/** Elements inside open shadow roots too, since the new components use them. */
function allElements(root: ParentNode = document): Element[] {
  const out: Element[] = [];
  const walk = (node: ParentNode) => {
    for (const el of Array.from(node.querySelectorAll('*'))) {
      out.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  return out;
}

export function accessibleName(el: Element): string {
  const label = el.getAttribute('aria-label');
  if (label) return label.trim();
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy)
    return labelledBy
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  return visibleText(el);
}

/** Text as laid out, so "To" and "Visa" in separate lines read "To Visa". */
export function visibleText(el: Element): string {
  return ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
}

// Strings match the whole name, ignoring a leading "+" icon drawn as text.
const matches = (text: string, want: string | RegExp) =>
  typeof want === 'string' ? text.replace(/^\+ /, '') === want : want.test(text);

/** While a modal layer (a sheet or dialog) is up, only it can be reached, as with a finger. */
function scope(): ParentNode {
  const layers = allElements().filter((el) => el.matches('[aria-modal="true"], dialog:modal, .sheet') && isShown(el));
  const top = layers[layers.length - 1];
  if (!top) return document;
  // A dialog inside a component's shadow root holds the component's slotted content.
  const root = top.getRootNode();
  return root instanceof ShadowRoot ? root.host : top;
}

const CLICKABLE =
  'button, [role="button"], [role="menuitemradio"], [role="menuitem"], [role="option"], [role="tab"], a[href], summary';

/** A visible button (or button-like element) by accessible name. A toast's own Close is left out: in these checks "Close" is always a sheet's. */
export function findButton(name: string | RegExp): HTMLElement | null {
  return (
    (
      allElements(scope()).filter(
        (el) =>
          el.matches(CLICKABLE) && !el.matches('.toast-close') && isShown(el) && matches(accessibleName(el), name),
      ) as HTMLElement[]
    )[0] ?? null
  );
}

export async function button(name: string | RegExp) {
  return waitFor(() => findButton(name), `button ${name}`);
}

/**
 * A control in the dock: a tab, or the + beside them. The dock tucks away as a list scrolls down (screen.tsx) and
 * comes back at the top, so a check scrolls back up first, as a person would.
 */
export async function dockButton(name: string | RegExp) {
  if (document.querySelector('.dock.away')) {
    for (const el of allElements()) if (el.scrollTop > 0) el.scrollTop = 0;
    await waitFor(() => !document.querySelector('.dock.away'), 'the tab bar to come back');
  }
  return button(name);
}

/** A visible form control by its label, aria-label or placeholder. */
export function findField(name: string | RegExp): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const fields = allElements(scope()).filter((el) => el.matches('input, select, textarea')) as (
    | HTMLInputElement
    | HTMLSelectElement
  )[];
  return (
    fields.find((f) => {
      const names = [
        f.getAttribute('aria-label') ?? '',
        f.getAttribute('placeholder') ?? '',
        f.closest('label') ? accessibleName(f.closest('label')!) : '',
      ];
      const box = f.closest('label') ?? f;
      return names.some((n) => n && matches(n.trim(), name)) && (isShown(f) || isShown(box));
    }) ?? null
  );
}

export async function field(name: string | RegExp) {
  return waitFor(() => findField(name), `field ${name}`);
}

/** The smallest visible element whose text matches. */
export function findText(want: string | RegExp): HTMLElement | null {
  const hits = allElements(scope()).filter((el) => isShown(el) && matches(visibleText(el), want));
  return (hits.filter((el) => !hits.some((other) => other !== el && el.contains(other)))[0] as HTMLElement) ?? null;
}

export async function text(want: string | RegExp) {
  return waitFor(() => findText(want), `text ${want}`);
}

export async function tap(target: HTMLElement | string | RegExp) {
  const el = typeof target === 'object' && !(target instanceof RegExp) ? target : await button(target);
  el.scrollIntoView?.({ block: 'nearest' });
  const opts = { bubbles: true, cancelable: true, composed: true };
  el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerType: 'touch', isPrimary: true }));
  el.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerType: 'touch', isPrimary: true }));
  el.click();
  await sleep(30);
}

export async function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.focus();
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
  // A screen that is still settling can re-render the field; type again until the value sticks.
  for (let i = 0; i < 5; i++) {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(60);
    if (input.isConnected && input.value === value) return;
  }
  throw new AssertionError(`Could not type "${value}"`);
}

export async function choose(select: HTMLSelectElement, label: string) {
  const option = Array.from(select.options).find((o) => o.textContent?.trim() === label || o.value === label);
  if (!option) throw new AssertionError(`No option ${label}`);
  select.value = option.value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(60);
}

export async function toggle(input: HTMLInputElement) {
  input.click();
  await sleep(60);
}

export async function gone(find: () => Element | null, what: string, timeout = 4000) {
  await waitFor(() => !find(), `${what} to go away`, timeout);
}

export async function run(label: string) {
  const results: {
    name: string;
    ok: boolean;
    error?: string;
    ms: number;
    sleepMs?: number;
    findMs?: number;
    polls?: number;
  }[] = [];
  for (const t of tests) {
    const start = performance.now();
    spent.sleep = spent.find = spent.polls = 0;
    const where = () => ({ sleepMs: Math.round(spent.sleep), findMs: Math.round(spent.find), polls: spent.polls });
    try {
      await t.fn();
      results.push({ name: t.name, ok: true, ms: Math.round(performance.now() - start), ...where() });
    } catch (e) {
      results.push({
        name: t.name,
        ok: false,
        error: `${String((e as Error).message ?? e)}${e instanceof AssertionError && diagnose && !String(e.message).includes('[') ? ` [${diagnose()}]` : ''}`,
        ms: Math.round(performance.now() - start),
        ...where(),
      });
    }
    try {
      await cleanup?.();
    } catch (e) {
      results.push({ name: `(cleanup after ${t.name})`, ok: false, error: String((e as Error).message ?? e), ms: 0 });
    }
  }
  const passed = results.filter((r) => r.ok).length;
  const summary = { label, passed, failed: results.length - passed, results };
  (window as unknown as { __e2e: unknown }).__e2e = summary;
  console.log('[e2e]', JSON.stringify(summary, null, 1));
  const box = document.createElement('pre');
  box.id = 'e2e-results';
  box.style.cssText =
    'position:fixed;inset:auto 8px 8px 8px;z-index:99999;max-height:45vh;overflow:auto;margin:0;padding:10px;border-radius:12px;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;color:#fff;background:' +
    (summary.failed ? '#b3261e' : '#1f7a3a');
  box.textContent = `${label}: ${passed}/${results.length} passed\n${results.map((r) => `${r.ok ? '✓' : '✗'} ${r.name}${r.error ? `\n    ${r.error}` : ''}`).join('\n')}`;
  document.body.append(box);
  return summary;
}

// ---- What waits to upload, as the screen shows it ----

/** How many things wait to upload, as the Activity tab's badge counts them (0 when the badge is not shown). */
export function waitingCount(): number {
  return Number(document.querySelector<HTMLElement>('.tabbar .badge')?.textContent?.trim() || 0);
}

/** Turns on Calculator Keys (Settings), off by default: without it the number pads have no + or − to type a sum with. */
export async function useCalculatorKeys() {
  await tap(await button('More'));
  await tap(await button(/^Settings/));
  const keys = (await field('Calculator Keys')) as HTMLInputElement;
  if (!keys.checked) await toggle(keys);
  await tap(await button('Close'));
  await gone(() => findButton('Close'), 'the settings');
}
