// <ios-nav-stack>: a navigation stack for <ios-page> children. Only the top page shows; a pushed page slides in from the
// right on the system spring in CSS. The bar is shared: a Back button and the top page's `heading`, plus `leading` and
// `trailing` slotted buttons that show on the first page, and `deep-trailing` ones that show on any page pushed over it. A page with `large-title` shows its own large title at the top
// of its content, and the bar's small title fades in once that scrolls under the bar. `--ios-bar-top` sets the space above
// the bar (the status bar, on a full-screen stack).
//
// The stack never removes pages itself. Back fires `pop` with the page that was left (`event.detail.page`); the owner then
// removes it. Adding an <ios-page> pushes it.
//
// Back slides the top page off while the page under it comes back from a third of the way left, dimmed a little, as
// UINavigationController does. A drag from the left edge does the same, following the finger (the interactive pop gesture);
// on release it finishes or springs back. Right to left, all of it is mirrored: pages come in from the left and the drag starts
// at the right edge. The bar is the page under's from the moment Back is certain (a tap, or a drag let go past the point):
// its title and buttons are there while the pages slide. A push is the same in reverse: the page under slides a third of the way left
// and dims while the new one comes in over it, so both screens move together.
import { onBack } from './back';

/** How far, as a share of the stack's width, a slow drag from the edge must go to pop. */
const DISTANCE = 0.4;
/** A release faster than this (px/ms, rightwards) pops whatever the distance: a flick. */
const FLICK = 0.5;
/** The page under starts this share of the width to the left, and this bright. */
const PARALLAX = 0.3;
const DIM = 0.9;
/** How wide the strip at the left edge that starts the drag is. */
const EDGE = 20;

/**
 * Calls `then` once `page`'s own `name` animation ends or is cancelled. Animations inside the page (a spinner, a row's
 * highlight) bubble their `animationend` up to it, so those are ignored.
 */
export function whenEnds(page: HTMLElement, name: string, then: () => void) {
  const end = (e: Event) => {
    if (e.target !== page || (e as AnimationEvent).animationName !== name) return;
    page.removeEventListener('animationend', end);
    page.removeEventListener('animationcancel', end);
    then();
  };
  page.addEventListener('animationend', end);
  page.addEventListener('animationcancel', end);
}

/** Whether a release `dx` px right of where the drag began, at `velocity` px/ms, pops a stack `width` px wide. */
export function pops(dx: number, velocity: number, width: number): boolean {
  return dx > 0 && (dx > width * DISTANCE || velocity > FLICK);
}

/** How far a finger that moved `dx` px rightwards went back, the way a page leaves: leftwards in right-to-left. */
export function backward(dx: number, rtl: boolean): number {
  return rtl ? -dx : dx;
}

const css = `
/* --flow is 1 left to right and -1 right to left, so a page comes in from the trailing side and the one under it parks
   towards the leading side, mirrored as iOS mirrors them. */
:host { --flow: 1; }
:host(:dir(rtl)) { --flow: -1; }
:host { position: relative; display: block; overflow: hidden; --ios-bar-top: 10px; --ios-bar-h: calc(58px + var(--ios-bar-top)); }
.bar {
  position: absolute; z-index: 3; top: 0; left: 0; right: 0; height: var(--ios-bar-h);
  border-radius: var(--stack-radius, 0px) var(--stack-radius, 0px) 0 0;
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px;
  padding: var(--ios-bar-top) 16px 6px; box-sizing: border-box; pointer-events: none; -webkit-user-select: none; user-select: none;
  /* Tabs fade the page colour into the content; a sheet sets --bar-fill, --bar-blur and --bar-rule to frost it (components.css). */
  background: var(--bar-fill, linear-gradient(var(--page-bg, var(--ios-sheet-bg)) calc(100% - 6px), transparent));
  -webkit-backdrop-filter: var(--bar-blur, none); backdrop-filter: var(--bar-blur, none);
}
.bar::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 0.5px; background: var(--ios-separator); pointer-events: none;
  opacity: var(--bar-rule, 0);
}
.bar > * { pointer-events: auto; }
.lead, .trail { display: flex; align-items: center; gap: 8px; min-width: 0; }
.trail { justify-content: flex-end; }
.center { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; max-width: 72vw; }
.title {
  max-width: 60vw; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  font: 600 17px/22px -apple-system, system-ui, sans-serif; font: -apple-system-headline; color: var(--ios-label);
}
.back {
  display: none; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%;
  color: var(--ios-label); background: var(--ios-glass-fill); box-shadow: inset 0 0 0 0.5px var(--ios-separator);
  -webkit-backdrop-filter: blur(24px) saturate(1.8); backdrop-filter: blur(24px) saturate(1.8); cursor: pointer;
}
.back:active { transform: scale(0.94); }
.rtl-mirror:dir(rtl) { scale: -1 1; }
:host([deep]) .back { display: grid; }
:host([deep]) slot[name='leading'], :host([deep]) slot[name='trailing'], :host(:not([deep])) slot[name='deep-trailing'] { display: none; }
::slotted(ios-page) {
  position: absolute; inset: 0; display: block; box-sizing: border-box; overflow-x: hidden; overflow-y: auto;
  padding-top: var(--ios-bar-h); background: var(--page-bg, var(--ios-sheet-bg));
  border-radius: var(--stack-radius, 0px) var(--stack-radius, 0px) 0 0;
}
::slotted(ios-page:not(:first-of-type)) { box-shadow: calc(-1px * var(--flow)) 0 20px color-mix(in srgb, var(--ios-black) 8%, transparent); animation: push var(--ios-spring-duration) var(--ios-spring); }
::slotted(ios-page:not(:last-of-type)) { visibility: hidden; }
@keyframes push { from { transform: translateX(calc(100% * var(--flow))); } }
/* Back mirrors push: the top page slides off to the right while the page under it slides back from a third of the way left. */
:host([popping]) ::slotted(ios-page:last-of-type) { animation: pop var(--ios-spring-duration) var(--ios-spring) forwards; }
:host([popping]) ::slotted(ios-page:nth-last-of-type(2)) { visibility: visible; animation: reveal var(--ios-spring-duration) var(--ios-spring); }
@keyframes pop { to { transform: translateX(calc(100% * var(--flow))); } }
@keyframes reveal { from { transform: translateX(calc(-30% * var(--flow))); filter: brightness(0.9); } }
/* Push: the page that was on top stays in view, sliding a third of the way left and dimming under the new one. */
:host([pushing]) ::slotted(ios-page:nth-last-of-type(2)) { visibility: visible; animation: cover var(--ios-spring-duration) var(--ios-spring) forwards; }
@keyframes cover { to { transform: translateX(calc(-30% * var(--flow))); filter: brightness(0.9); } }
.edge { display: none; position: absolute; z-index: 4; inset-inline-start: 0; top: var(--ios-bar-h); bottom: 0; width: ${EDGE}px; touch-action: none; }
:host([deep]) .edge { display: block; }
@media (prefers-reduced-motion: reduce) {
  :host([popping]) ::slotted(ios-page), :host([pushing]) ::slotted(ios-page) { animation: none; }
}
`;

export class IosNavStack extends HTMLElement {
  private barTitle!: HTMLSpanElement;
  private pages: HTMLElement[] = [];
  private watched = new WeakSet<HTMLElement>();
  /** A page whose heading changes while it is on top renames the bar. */
  private renamed = new MutationObserver(() => this.showTitle(this.barPage));
  /** The page the bar speaks for: the top one, or while it leaves, the one under it. */
  private barPage: HTMLElement | undefined;
  /** Each page past the first, as Back closes it; taking one off the list. */
  private unlist: (() => void)[] = [];
  /** Ends a pop whose page the owner kept. */
  private settling: ReturnType<typeof setTimeout> | undefined;

  connectedCallback() {
    if (this.shadowRoot) return this.sync();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${css}</style>
      <div class="bar">
        <div class="lead"><button class="back" part="back" aria-label="Back"><svg class="rtl-mirror" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4.5 7.5 12l7.5 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><slot name="leading"></slot></div>
        <div class="center">
          <span class="title" aria-live="polite"></span>
          <slot name="caption"></slot>
        </div>
        <div class="trail"><slot name="trailing"></slot><slot name="deep-trailing"></slot></div>
      </div>
      <div class="edge"></div>
      <slot></slot>`;
    // biome-ignore lint/style/noNonNullAssertion: the template above has .title
    this.barTitle = root.querySelector('.title')!;
    root.querySelector('.back')?.addEventListener('click', () => this.pop());
    // biome-ignore lint/style/noNonNullAssertion: the template above has .edge
    this.dragFrom(root.querySelector('.edge')!);
    root.querySelector('slot:not([name])')?.addEventListener('slotchange', () => this.sync());
    this.sync();
  }

  disconnectedCallback() {
    for (const off of this.unlist.splice(0)) off();
  }

  get depth() {
    return this.pages.length;
  }

  /** Slides the top page away, then asks the owner to remove it. */
  pop() {
    if (this.pages.length < 2 || this.hasAttribute('popping')) return;
    const page = this.pages[this.pages.length - 1];
    this.removeAttribute('pushing');
    this.setAttribute('popping', '');
    this.showBar(this.pages.length - 1);
    // With no animation running (reduced motion, or no animation support) the page goes at once.
    if (!page.getAnimations?.().length) return this.leave(page);
    whenEnds(page, 'pop', () => this.leave(page));
  }

  /** Tells the owner the top page is off. It stays off until the owner has removed it, so it never flashes back. */
  private leave(page: HTMLElement) {
    this.dispatchEvent(new CustomEvent('pop', { bubbles: false, detail: { page } }));
    // Already over if the owner took the page off at once: a timer left running would end the next pop instead of this one.
    if (this.hasAttribute('popping')) this.settling = setTimeout(() => this.settle(), 300);
  }

  /** Ends a pop: the pages go back to where their styles put them (a page the owner kept is back on top). */
  private settle() {
    clearTimeout(this.settling);
    this.removeAttribute('popping');
    this.showBar(this.pages.length);
    for (const page of this.pages)
      for (const prop of ['transform', 'filter', 'visibility', 'transition', 'animation'])
        page.style.removeProperty(prop);
  }

  /** The drag from the left edge: both pages follow the finger, then finish the pop or spring back. */
  private dragFrom(edge: HTMLElement) {
    let drag: {
      id: number;
      x: number;
      at: number;
      last: { x: number; at: number };
      top: HTMLElement;
      under: HTMLElement;
      width: number;
      flow: number;
    } | null = null;
    const place = (dx: number) => {
      if (!drag) return;
      const share = Math.min(1, Math.max(0, dx / drag.width));
      drag.top.style.transform = `translateX(${dx * drag.flow}px)`;
      drag.under.style.transform = `translateX(${-PARALLAX * (1 - share) * 100 * drag.flow}%)`;
      drag.under.style.filter = `brightness(${DIM + (1 - DIM) * share})`;
    };
    const finish = (pop: boolean) => {
      if (!drag) return;
      const { top, under, flow } = drag;
      drag = null;
      if (pop) this.showBar(this.pages.length - 1);
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const move = reduced
        ? 'none'
        : 'transform var(--ios-spring-duration) var(--ios-spring), filter var(--ios-spring-duration) var(--ios-spring)';
      top.style.transition = under.style.transition = move;
      top.style.transform = pop ? `translateX(${100 * flow}%)` : 'translateX(0)';
      under.style.transform = pop ? 'translateX(0)' : `translateX(${-PARALLAX * 100 * flow}%)`;
      under.style.filter = `brightness(${pop ? 1 : DIM})`;
      const done = () => (pop ? this.leave(top) : this.settle());
      if (reduced) done();
      else top.addEventListener('transitionend', done, { once: true });
    };
    edge.addEventListener('pointerdown', (e) => {
      if (drag || this.hasAttribute('popping') || this.pages.length < 2 || !e.isPrimary || e.button !== 0) return;
      const [under, top] = this.pages.slice(-2);
      this.removeAttribute('pushing');
      this.setAttribute('popping', '');
      for (const page of [top, under]) page.style.animation = 'none';
      under.style.visibility = 'visible';
      drag = {
        id: e.pointerId,
        x: e.clientX,
        at: e.timeStamp,
        last: { x: e.clientX, at: e.timeStamp },
        top,
        under,
        width: this.offsetWidth,
        flow: getComputedStyle(this).direction === 'rtl' ? -1 : 1,
      };
      edge.setPointerCapture?.(e.pointerId);
      place(0);
    });
    edge.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.last = { x: e.clientX, at: e.timeStamp };
      place(Math.max(0, backward(e.clientX - drag.x, drag.flow < 0)));
    });
    const up = (cancelled: boolean) => (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = Math.max(0, backward(e.clientX - drag.x, drag.flow < 0));
      const velocity = backward(e.clientX - drag.last.x, drag.flow < 0) / Math.max(1, e.timeStamp - drag.last.at);
      finish(!cancelled && pops(dx, velocity, drag.width));
    };
    edge.addEventListener('pointerup', up(false));
    edge.addEventListener('pointercancel', up(true));
  }

  /** Reconciles with the <ios-page> children after the owner adds or removes one. */
  private sync() {
    if (this.hasAttribute('popping')) this.settle();
    const was = this.pages;
    this.pages = Array.from(this.children).filter((c) => c.localName === 'ios-page') as HTMLElement[];
    while (this.unlist.length < this.pages.length - 1) this.unlist.push(onBack(() => this.pop()));
    while (this.unlist.length > Math.max(0, this.pages.length - 1)) this.unlist.pop()?.();
    const top = this.pages[this.pages.length - 1];
    if (was.length && this.pages.length > was.length && !was.includes(top)) this.pushed(top);
    this.pages.forEach((p, i) => {
      p.inert = i !== this.pages.length - 1;
      if (!this.watched.has(p)) {
        this.watched.add(p);
        p.addEventListener('scroll', () => this.showTitle(p), { passive: true });
        this.renamed.observe(p, { attributes: true, attributeFilter: ['heading'] });
      }
    });
    this.showBar(this.pages.length);
  }

  /** The bar of the page that is `depth` pages deep: its title, and Back or the first page's own buttons. */
  private showBar(depth: number) {
    this.toggleAttribute('deep', depth > 1);
    this.barPage = this.pages[depth - 1];
    this.showTitle(this.barPage);
  }

  /** A page added on top: the page under it slides along until the new one is in. */
  private pushed(top: HTMLElement) {
    this.setAttribute('pushing', '');
    const done = () => {
      if (this.pages[this.pages.length - 1] === top) this.removeAttribute('pushing');
    };
    // getAnimations() makes the styles apply, so the push animation is there to wait for (none under reduced motion).
    if (!top.getAnimations?.().some((a) => (a as CSSAnimation).animationName === 'push')) return done();
    whenEnds(top, 'push', done);
  }

  /** The bar's small title: always for a plain page, and for a large-title page once its own title has scrolled under. */
  private showTitle(page: HTMLElement | undefined) {
    if (page !== this.barPage) return;
    this.barTitle.textContent = page?.getAttribute('heading') ?? '';
    this.barTitle.style.opacity = page?.hasAttribute('large-title')
      ? String(Math.min(1, Math.max(0, (page.scrollTop - 28) / 16)))
      : '1';
  }
}

/** Registers `<ios-nav-stack>`; once it is registered, calling again does nothing. */
export function defineNavStack() {
  if (!customElements.get('ios-nav-stack')) customElements.define('ios-nav-stack', IosNavStack);
}
