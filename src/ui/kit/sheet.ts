// <ios-sheet>: a page sheet at the large detent, on a native modal <dialog>. The browser supplies the top layer, the
// backdrop, focus trapping and Escape; this adds the slide-up on the system spring, the drag down that dismisses it (from
// its top, where the grabber and the bar are, or from anywhere once its content is scrolled to the top), the slide down that every close shares, and dims the status bar while it
// is up.
//
// With `detent="medium"` it comes up at half height, as UISheetPresentationController's medium detent; tapping the
// grabber, or dragging the bar up, takes it to the large detent, and tapping the grabber again brings it back.
//
// Events: `closed` once it is closed, by Escape, a drag down or close(). The page then removes it. It also announces, on its
// document, `ios-sheet-open` when it comes up and `ios-sheet-close` when it goes, so the status bar can dim.

import { goBack, onBack } from './back';
import { animateSpring, finished, springDuration } from './motion';
import { dragToDismiss, exitMotion, type Grip } from './sheet-drag';

/** How far from the sheet's top a drag may start: the grabber and the bar (ios-nav-stack's is 68px). */
const GRAB_ZONE = 72;

const css = `
:host { display: contents; }
dialog {
  position: fixed; inset: auto 0 0 0; margin: 0; padding: 0; border: 0; overflow: hidden;
  width: min(100%, var(--ios-sheet-width, 640px)); max-width: none; max-height: none; margin-inline: auto;
  height: 100%;
  border-radius: var(--ios-sheet-radius) var(--ios-sheet-radius) 0 0;
  background: var(--ios-sheet-bg); color: inherit;
  box-shadow: 0 0 24px color-mix(in srgb, var(--ios-black) 12%, transparent);
}
/* A full-height sheet keeps its content below the status bar and notch. */
:host(:not([detent='medium'])) dialog, :host([detent='medium'][expanded]) dialog { padding-top: var(--safe-top, env(safe-area-inset-top)); }
:host(:not([detent='medium'])) .grabber, :host([detent='medium'][expanded]) .grabber { top: calc(var(--safe-top, env(safe-area-inset-top)) + 5px); }
dialog:focus, dialog:focus-visible { outline: none; }
dialog[open] { display: flex; flex-direction: column; animation: up var(--ios-spring-duration) var(--ios-spring); }
dialog::backdrop { background: var(--ios-dim); }
.grabber {
  position: absolute; z-index: 4; top: 5px; left: 50%; width: 36px; height: 5px; margin-left: -18px;
  border-radius: 3px; background: var(--ios-tertiary-label); pointer-events: none;
}
@keyframes up { from { transform: translateY(100%); } }
:host([detent='medium']) dialog { height: 52%; transition: height var(--ios-spring-duration) var(--ios-spring); }
:host([detent='medium'][expanded]) dialog { height: 100%; }
.grab {
  all: unset; position: absolute; z-index: 5; top: 0; left: 50%; width: 88px; height: 20px; margin-left: -44px; cursor: pointer;
}
.grab:focus-visible { outline: 2px solid var(--ios-tint); outline-offset: -2px; border-radius: 6px; }
:host(:not([detent='medium'])) .grab { display: none; }
::slotted(*) { flex: 1 1 auto; min-height: 0; }
`;

/** Each page's sheets that are up, the top one last, and who is told as that changes. */
const up = new WeakMap<Document, { sheets: IosSheet[]; told: Set<() => void> }>();
const sheetsOf = (doc: Document) => {
  const known = up.get(doc) ?? { sheets: [], told: new Set<() => void>() };
  up.set(doc, known);
  return known;
};
/** The top sheet that is up and not on its way down, or null. A modal sheet covers the page and takes its taps, so what must show over it goes inside it. */
export const topSheet = (doc: Document): HTMLElement | null => sheetsOf(doc).sheets.at(-1) ?? null;
/** Calls `tell` whenever the top sheet may have changed; returns how to stop. */
export function watchTopSheet(doc: Document, tell: () => void): () => void {
  const { told } = sheetsOf(doc);
  told.add(tell);
  return () => void told.delete(tell);
}

export class IosSheet extends HTMLElement {
  private dialog!: HTMLDialogElement;
  private grab!: HTMLButtonElement;
  private finished = false;
  private closing = false;
  /** Takes the sheet off what Back closes. */
  private unlist: (() => void) | null = null;

  connectedCallback() {
    if (!this.shadowRoot) {
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${css}</style><dialog tabindex="-1"><div class="grabber" part="grabber"></div><button type="button" class="grab"></button><slot></slot></dialog>`;
      // biome-ignore lint/style/noNonNullAssertion: the template above has a dialog
      this.dialog = root.querySelector('dialog')!;
      this.dialog.addEventListener('close', () => this.finish());
      // Escape slides the sheet down like every other close, rather than dropping it. A cancel with no Escape is
      // Android's back button, which Chrome gives to the open dialog first: it closes what is on top (back.ts), which
      // may be a page or a question inside the sheet.
      let escaped = false;
      this.dialog.addEventListener('keydown', (e) => {
        escaped = e.key === 'Escape';
      });
      this.dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        if (escaped || !goBack()) this.requestClose();
        escaped = false;
      });
      // biome-ignore lint/style/noNonNullAssertion: the template above has the grab button
      this.grab = root.querySelector('.grab')!;
      this.grab.addEventListener('click', () => this.toggleAttribute('expanded'));
      // A medium sheet dragged up goes to the large detent (the drag's upward travel is already resisted, so a little is enough).
      dragToDismiss(
        this.dialog,
        (e) => this.grips(e),
        (dismiss, dy, velocity) =>
          dismiss
            ? this.requestClose(dy, velocity)
            : dy < -6 && this.getAttribute('detent') === 'medium' && !this.hasAttribute('expanded')
              ? this.expand(dy)
              : this.settle(dy),
      );
    }
    this.nameGrab();
    this.dialog.setAttribute('aria-label', this.getAttribute('label') ?? '');
    this.finished = false;
    this.closing = false;
    this.dialog.style.transform = '';
    for (const a of this.dialog.getAnimations?.() ?? []) a.cancel();
    this.ownerDocument.dispatchEvent(new Event('ios-sheet-open'));
    this.dialog.showModal();
    this.list(true);
    // showModal focuses the first control, which rings it (often the ✕) as if the keyboard had put it there. The sheet
    // takes focus instead, as a UIKit sheet does, so VoiceOver starts at its name and Tab at its first control. A sheet
    // that wants a field focused (a note, a balance) focuses it once it has rendered.
    if (!this.querySelector('[autofocus]')) this.dialog.focus({ preventScroll: true });
  }

  static observedAttributes = ['expanded', 'detent'];

  attributeChangedCallback() {
    if (this.grab) this.nameGrab();
  }

  /** Lists the sheet among those that are up, or takes it off. */
  private list(isUp: boolean) {
    const known = sheetsOf(this.ownerDocument);
    this.unlist?.();
    this.unlist = isUp ? onBack(() => this.requestClose()) : null;
    if (!isUp && !known.sheets.includes(this)) return;
    known.sheets = known.sheets.filter((s) => s !== this);
    if (isUp) known.sheets.push(this);
    for (const tell of [...known.told]) tell();
  }

  /** The grabber's name for a medium sheet, which says what a tap on it does. */
  private nameGrab() {
    this.grab.setAttribute('aria-label', this.hasAttribute('expanded') ? 'Shrink' : 'Expand');
  }

  private expand(from: number) {
    this.setAttribute('expanded', '');
    this.settle(from);
  }

  disconnectedCallback() {
    this.release();
    this.dialog.close();
  }

  /**
   * The person asked to close (dragged it down, pressed Escape, tapped a ✕): fires a cancelable `dismiss` first, so an
   * owner holding unsaved work can stop the close and ask. If it does, the sheet springs back to its place.
   */
  requestClose(from = 0, velocity = 0) {
    if (this.dispatchEvent(new Event('dismiss', { cancelable: true }))) this.close(from, velocity);
    else this.settle(from);
  }

  /** Slides the sheet down from `from` px below its place (where a drag left it), at the `velocity` it left at, then closes it. */
  close(from = 0, velocity = 0) {
    if (this.closing || !this.dialog.open) return this.finish();
    this.closing = true;
    this.list(false);
    const done = () => {
      this.dialog.close();
      this.finish();
    };
    if (typeof this.dialog.animate !== 'function' || springDuration() <= 1) return done();
    const { duration, easing } = exitMotion(from, this.dialog.getBoundingClientRect().height, velocity);
    const slide = this.dialog.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(100%)' }], {
      duration,
      easing,
      fill: 'forwards',
    });
    void finished(slide).then(done);
  }

  /**
   * How a pointer going down at `e` may drag the sheet: at once in its top, off the controls there; elsewhere as a pull
   * once it moves down, except in a text field or slider, where a drag edits.
   */
  private grips(e: PointerEvent): Grip {
    if (this.closing) return null;
    const target = e.composedPath()[0];
    const on = (selector: string) => target instanceof Element && target.closest(selector) !== null;
    // A panel over the sheet's content that is dragged away by itself (Move Money's list) moves alone.
    if (on('[data-drags-itself]')) return null;
    if (
      e.clientY -
        this.dialog.getBoundingClientRect().top -
        Number.parseFloat(getComputedStyle(this.dialog).paddingTop) >
      GRAB_ZONE
    )
      return on('input, select, textarea, [contenteditable]') ? null : 'pull';
    return on('button, a, input, select, textarea, [role="button"]') ? null : 'grab';
  }

  /** A drag that did not dismiss: back up to the sheet's place on the spring. */
  private settle(from: number) {
    this.dialog.style.transform = '';
    if (from && typeof this.dialog.animate === 'function')
      animateSpring(this.dialog, [{ transform: `translateY(${from}px)` }, { transform: 'none' }], { fill: 'none' });
  }

  /** Announces the sheet's going, once per sheet, so the status bar's open count balances. */
  private release() {
    if (this.finished) return;
    this.finished = true;
    this.list(false);
    this.ownerDocument.dispatchEvent(new Event('ios-sheet-close'));
  }

  private finish() {
    if (this.finished) return;
    this.release();
    this.dispatchEvent(new CustomEvent('closed', { bubbles: false }));
  }
}

/** Registers `<ios-sheet>`; once it is registered, calling again does nothing. */
export function defineSheet() {
  if (!customElements.get('ios-sheet')) customElements.define('ios-sheet', IosSheet);
}
