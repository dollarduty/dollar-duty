// What is chosen glides from the old choice to the new one, so the eye is carried to it: a tray's card, a tab's
// underline, the month strip's run. Not the sidebar's page: its fill fades off the old link (chrome.css). Put
// `ref={slidePressed}` (or its kin below) on the box that holds the choices. A resting choice is drawn by its own CSS and nothing here: only while it moves does the chosen button hand
// its fill to a ghost behind the row (kit.css, [data-sliding]), which goes from the old place to the new. A choice made in
// mid-glide sets off from where the ghost is. Reduce Motion draws the new choice at once.
import { motionEase, motionMs } from './motion';

interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The box around `els`, a run of months or a single button; null when none is drawn (folded away, or a new year's strip). */
function around(els: readonly HTMLElement[]): Place | null {
  const boxes = els
    .filter((el) => el.isConnected)
    .map((el) => el.getBoundingClientRect())
    .filter((b) => b.width > 0 && b.height > 0);
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  return {
    left,
    top,
    width: Math.max(...boxes.map((b) => b.right)) - left,
    height: Math.max(...boxes.map((b) => b.bottom)) - top,
  };
}

/** `t` of the way from `a` to `b`. */
function between(a: Place, b: Place, t: number): Place {
  const mix = (key: keyof Place) => a[key] + (b[key] - a[key]) * t;
  return { left: mix('left'), top: mix('top'), width: mix('width'), height: mix('height') };
}

/** Where the ghost starts, as seen from where it ends. Its size is left out when it keeps it, so the glide is a move alone. */
export function ghostFrom(from: Place, to: Place): Keyframe {
  const frame: Keyframe = { translate: `${from.left - to.left}px ${from.top - to.top}px` };
  if (Math.abs(from.width - to.width) >= 1) frame.width = `${from.width}px`;
  if (Math.abs(from.height - to.height) >= 1) frame.height = `${from.height}px`;
  return frame;
}

const GHOST = [
  '--slide-left',
  '--slide-top',
  '--slide-width',
  '--slide-height',
  '--slide-fill',
  '--slide-shadow',
  '--slide-line',
  '--slide-radius',
];

/** Hands the chosen buttons' look to a ghost on the first of them, and gives back what undoes it. */
function drawGhost(box: HTMLElement, chosen: readonly HTMLElement[], to: Place): () => void {
  const [first] = chosen;
  const at = first.getBoundingClientRect();
  const look = getComputedStyle(first);
  // The ghost is placed from the button's padding box: inside its borders.
  const values = [
    `${to.left - at.left - first.clientLeft}px`,
    `${to.top - at.top - first.clientTop}px`,
    `${to.width}px`,
    `${to.height}px`,
    look.backgroundColor,
    look.boxShadow,
    `${look.borderBottomWidth} solid ${look.borderBottomColor}`,
    look.getPropertyValue('border-start-start-radius'),
  ];
  for (const [i, name] of GHOST.entries()) first.style.setProperty(name, values[i]);
  box.dataset.sliding = '';
  for (const el of chosen) el.dataset.slid = '';
  first.dataset.slid = 'ghost';
  return () => {
    for (const name of GHOST) first.style.removeProperty(name);
    delete box.dataset.sliding;
    for (const el of chosen) delete el.dataset.slid;
  };
}

/** A ref for a box of choices, whose chosen ones match `selector`. */
function sliding(selector: string) {
  return (box: HTMLElement | null): (() => void) | undefined => {
    if (!box) return;
    const find = () => [...box.querySelectorAll<HTMLElement>(selector)];
    let chosen = find();
    let glide: { from: Place; to: Place; run: Animation; end: () => void } | null = null;
    const follow = () => {
      const next = find();
      if (next.length === chosen.length && next.every((el, i) => el === chosen[i])) return;
      const moving = glide && between(glide.from, glide.to, glide.run.effect?.getComputedTiming().progress ?? 1);
      const from = around(chosen) && (moving ?? around(chosen));
      const to = around(next);
      glide?.end();
      chosen = next;
      const duration = motionMs('--d-dur-slide');
      if (!from || !to || duration <= 1 || typeof next[0].animate !== 'function') return;
      const undo = drawGhost(box, next, to);
      const run = next[0].animate([ghostFrom(from, to), {}], {
        duration,
        easing: motionEase('--d-ease-slide'),
        pseudoElement: '::before',
      });
      const end = () => {
        if (glide?.run !== run) return;
        glide = null;
        run.cancel();
        undo();
      };
      glide = { from, to, run, end };
      run.onfinish = end;
    };
    // Told of a redraw before it is painted, so the new choice is never seen in place first.
    const watch = new MutationObserver(follow);
    watch.observe(box, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-pressed', 'aria-current', 'data-shown'],
    });
    return () => {
      watch.disconnect();
      glide?.end();
    };
  };
}

/** Tabs and segmented switches: the pressed one. */
export const slidePressed = sliding("[aria-pressed='true']");
/** A window's sections: the one you are on. */
export const slideCurrent = sliding(":is([aria-current='page'], [aria-current='true'])");
/** The month strip: the run of months shown. */
export const slideShown = sliding('[data-shown]');
