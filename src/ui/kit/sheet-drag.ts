// The drag that dismisses a sheet, as UISheetPresentationController's: the sheet follows the finger down, resists
// being pulled up, and on release either goes (far enough, or flicked) or springs back. The element only moves while
// the finger is down; what happens on release is the owner's.
//
// It starts two ways. In the bar it starts at once. Anywhere else it is a pull: it starts only if the finger's first
// movement is downward while everything under it is scrolled to the top, as a UIKit sheet's scroll view hands an
// overscroll to the sheet. A pull that goes up or sideways stays a scroll, and a tap stays a tap.

/** How far down, as a share of the sheet's height, a slow drag must go to dismiss. */
const DISTANCE = 0.3;
/** A release faster than this (px/ms, downward) dismisses whatever the distance: a flick. */
const FLICK = 0.5;
/** Pulled up, the sheet moves this share of the finger's travel: it is already at its largest detent. */
const RESIST = 0.2;
/** How far a pull's finger moves before it is judged a drag or a scroll. */
const SLOP = 8;
/** A release that would coast past this share of the sheet's height, at UIKit's deceleration, dismisses. */
const PROJECTED = 0.5;
/** UIScrollView's normal deceleration rate, per ms: how far a throw would coast (WWDC18, "Designing Fluid Interfaces"). */
const DECELERATION = 0.998;
/** How far back (ms) the finger's moves count toward how fast it left. */
const WINDOW = 80;
/** The slide away after a release, from rest: as long as UIKit's dismissal, and never longer. */
const CLOSE_MS = 250;
/** The quickest slide away, however hard the flick. */
const MIN_CLOSE_MS = 100;

/** Where a pointer went down: `grab` starts a drag at once, `pull` once it moves down, `null` never. */
export type Grip = 'grab' | 'pull' | null;

/** Where a release `dy` px down at `velocity` px/ms would come to rest if it coasted on. */
export const projected = (dy: number, velocity: number) => dy + (velocity * DECELERATION) / (1 - DECELERATION);

/** Whether a release `dy` px down at `velocity` px/ms dismisses a sheet `height` px tall. */
export function dismisses(dy: number, velocity: number, height: number): boolean {
  return dy > 0 && (dy > height * DISTANCE || velocity > FLICK || projected(dy, velocity) > height * PROJECTED);
}

/** Where the finger was, and when (ms). */
export type Sample = { y: number; at: number };

/**
 * How fast (px/ms, + down) the finger was going when it lifted at `now`, over its moves in the last few frames. One
 * move is not enough: iOS often lifts where the last move was, which reads a flick as still. A finger that stopped
 * before lifting has no recent moves and reads as still.
 */
export function velocityOf(samples: readonly Sample[], now: number): number {
  const recent = samples.filter((s) => now - s.at <= WINDOW);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  return last.at > first.at ? (last.y - first.y) / (last.at - first.at) : 0;
}

/**
 * The slide away of a sheet released `from` px below its place, `height` px tall, at `velocity` px/ms. A flick that would
 * finish in time carries on at the finger's speed; a slower release starts at its speed and speeds up to finish in
 * `CLOSE_MS`. Either way the sheet never stops after the finger lets go, as an ease-in from rest makes it.
 */
export function exitMotion(from: number, height: number, velocity: number): { duration: number; easing: string } {
  const remaining = Math.max(1, height - from);
  if (velocity > 0 && remaining / velocity <= CLOSE_MS)
    return { duration: Math.max(MIN_CLOSE_MS, Math.round(remaining / velocity)), easing: 'linear' };
  // An ease-in, cubic-bezier(0.42, 0, 1, 1), whose first control point is raised so it starts at the finger's speed.
  const slope = Math.min(1, Math.max(0, (velocity * CLOSE_MS) / remaining));
  return { duration: CLOSE_MS, easing: `cubic-bezier(0.42, ${+(0.42 * slope).toFixed(4)}, 1, 1)` };
}

/** Where the sheet sits for a finger `dy` px below where it went down: 1:1 downwards, resisting upwards. */
export const offsetFor = (dy: number) => (dy >= 0 ? dy : dy * RESIST);

/** Whether a pull of `dx`, `dy` px is decided: `true` a drag (down, mostly vertical), `false` a scroll, `null` not yet. */
export function pullStarts(dx: number, dy: number): boolean | null {
  if (Math.hypot(dx, dy) < SLOP) return null;
  return dy > 0 && dy > Math.abs(dx);
}

/** Whether nothing between the pointer's target and `sheet` is scrolled down, so a pull down is an overscroll. */
export function atTop(e: PointerEvent, sheet: HTMLElement): boolean {
  for (const node of e.composedPath()) {
    if (node === sheet) return true;
    if (node instanceof Element && node.scrollTop > 0) return false;
  }
  return true;
}

/**
 * Lets `sheet` be dragged down by a pointer that goes down where `grips` says. On release, `release(dismiss, dy)`
 * decides: dismiss, or spring back from `dy`. Returns the stop function.
 */
export function dragToDismiss(
  sheet: HTMLElement,
  grips: (e: PointerEvent) => Grip,
  release: (dismiss: boolean, dy: number, velocity: number) => void,
): () => void {
  let drag: { id: number; y: number; samples: Sample[] } | null = null;
  let pull: { id: number; x: number; y: number } | null = null;
  const start = (e: PointerEvent, y: number) => {
    drag = { id: e.pointerId, y, samples: [{ y: e.clientY, at: e.timeStamp }] };
    sheet.setPointerCapture?.(e.pointerId);
  };
  const down = (e: PointerEvent) => {
    // A pointer something inside has claimed (a reorder handle) is that thing's drag, not the sheet's.
    if (drag || pull || !e.isPrimary || e.button !== 0 || e.defaultPrevented) return;
    const grip = grips(e);
    if (grip === 'grab') start(e, e.clientY);
    else if (grip === 'pull' && atTop(e, sheet)) pull = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId === pull?.id) {
      // A row held until it lifted claims the moves that follow; the pull is over.
      if (e.defaultPrevented) {
        pull = null;
        return;
      }
      const starts = pullStarts(e.clientX - pull.x, e.clientY - pull.y);
      if (starts === null) return;
      const from = pull.y;
      pull = null;
      if (!starts) return;
      start(e, from);
      // The pointer that became a drag is not also a tap on whatever it went down on.
      sheet.addEventListener('click', swallow, { capture: true, once: true });
    }
    if (e.pointerId !== drag?.id) return;
    drag.samples.push({ y: e.clientY, at: e.timeStamp });
    if (drag.samples.length > 16) drag.samples.shift();
    sheet.style.transform = `translateY(${offsetFor(e.clientY - drag.y)}px)`;
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId === pull?.id) pull = null;
    if (e.pointerId !== drag?.id) return;
    const dy = e.clientY - drag.y;
    // A flick is judged by how the finger left, not by the whole drag.
    const velocity = velocityOf([...drag.samples, { y: e.clientY, at: e.timeStamp }], e.timeStamp);
    drag = null;
    release(
      e.type === 'pointerup' && dismisses(dy, velocity, sheet.getBoundingClientRect().height),
      offsetFor(dy),
      velocity,
    );
    // A click only follows a pointerup; if none comes, the swallow must not eat the next real tap.
    setTimeout(() => sheet.removeEventListener('click', swallow, { capture: true }));
  };
  // While dragging, and while an undecided pull is heading down, the touch belongs to the sheet: without this the page
  // under the finger takes it as a scroll (or an overscroll bounce), and the browser cancels the pointer. A pull heading
  // up is left to scroll.
  const hold = (e: TouchEvent) => {
    const heading = pull && (e.touches[0]?.clientY ?? pull.y) > pull.y;
    if ((drag || heading) && e.cancelable) e.preventDefault();
  };
  sheet.addEventListener('touchmove', hold, { passive: false });
  sheet.addEventListener('pointerdown', down);
  sheet.addEventListener('pointermove', move);
  sheet.addEventListener('pointerup', up);
  sheet.addEventListener('pointercancel', up);
  return () => {
    sheet.removeEventListener('click', swallow, { capture: true });
    sheet.removeEventListener('touchmove', hold);
    sheet.removeEventListener('pointerdown', down);
    sheet.removeEventListener('pointermove', move);
    sheet.removeEventListener('pointerup', up);
    sheet.removeEventListener('pointercancel', up);
  };
}

const swallow = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};
