// @vitest-environment happy-dom
// What is chosen glides from the old choice to the new (src/desktop/ui/sliding.ts): where it sets off from, what a second
// choice in mid-glide does, and that nothing it drew is left once it lands. The boxes are laid out by hand, as happy-dom
// lays nothing out, and the glide is a stand-in whose progress the test sets.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { slidePressed, slideShown } from '../../src/desktop/ui/sliding';

interface Glide {
  el: HTMLElement;
  frames: Keyframe[];
  progress: number;
  cancelled: boolean;
  onfinish: (() => void) | null;
}
let glides: Glide[];
let undo: (() => void) | undefined;
const realAnimate = HTMLElement.prototype.animate;

beforeEach(() => {
  glides = [];
  document.documentElement.style.setProperty('--d-dur-slide', '320ms');
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    const glide: Glide = { el: this, frames, progress: 0, cancelled: false, onfinish: null };
    glides.push(glide);
    return Object.assign(glide, {
      effect: { getComputedTiming: () => ({ progress: glide.progress }) },
      cancel: () => {
        glide.cancelled = true;
      },
    }) as unknown as Animation;
  } as typeof realAnimate;
});
afterEach(() => {
  undo?.();
  undo = undefined;
  HTMLElement.prototype.animate = realAnimate;
  document.documentElement.removeAttribute('style');
  document.body.replaceChildren();
});

/** A row of buttons, each `width` wide and side by side. */
function row(widths: number[]): { box: HTMLElement; buttons: HTMLElement[] } {
  const box = document.body.appendChild(document.createElement('div'));
  let left = 0;
  const buttons = widths.map((width) => {
    const el = box.appendChild(document.createElement('button'));
    const at = new DOMRect(left, 0, width, 28);
    el.getBoundingClientRect = () => at;
    left += width;
    return el;
  });
  return { box, buttons };
}
const press = async (buttons: HTMLElement[], at: number) => {
  buttons.forEach((b, i) => {
    b.setAttribute('aria-pressed', String(i === at));
  });
  await Promise.resolve();
};
const show = async (buttons: HTMLElement[], from: number, to: number) => {
  buttons.forEach((b, i) => {
    b.toggleAttribute('data-shown', i >= from && i <= to);
  });
  await Promise.resolve();
};
const drawn = (box: HTMLElement) => box.outerHTML.match(/data-sliding|data-slid|--slide-/g) ?? [];

describe('a choice glides to the new one', () => {
  it('from where the old one is, at the old one’s width', async () => {
    const { box, buttons } = row([50, 80, 50]);
    await press(buttons, 0);
    undo = slidePressed(box);
    await press(buttons, 1);
    expect(glides).toHaveLength(1);
    expect(glides[0].el).toBe(buttons[1]);
    expect(glides[0].frames[0]).toEqual({ translate: '-50px 0px', width: '50px' });
  });

  it('as a move alone between choices of one size', async () => {
    const { box, buttons } = row([50, 50, 50]);
    await press(buttons, 2);
    undo = slidePressed(box);
    await press(buttons, 0);
    expect(glides[0].frames[0]).toEqual({ translate: '100px 0px' });
  });

  it('and sets off from where it had got to when chosen again on the way', async () => {
    const { box, buttons } = row([50, 50, 50]);
    await press(buttons, 0);
    undo = slidePressed(box);
    await press(buttons, 2);
    glides[0].progress = 0.5;
    await press(buttons, 0);
    expect(glides[0].cancelled).toBe(true);
    expect(glides[1].frames[0]).toEqual({ translate: '50px 0px' });
  });

  it('and leaves nothing it drew once it lands', async () => {
    const { box, buttons } = row([50, 50]);
    await press(buttons, 0);
    undo = slidePressed(box);
    await press(buttons, 1);
    expect(drawn(box)).not.toEqual([]);
    glides[0].onfinish?.();
    expect(drawn(box)).toEqual([]);
  });

  it('a run of months moves as one piece', async () => {
    const { box, buttons } = row([40, 40, 40, 40]);
    await show(buttons, 0, 1);
    undo = slideShown(box);
    await show(buttons, 2, 3);
    expect(glides).toHaveLength(1);
    expect(glides[0].frames[0]).toEqual({ translate: '-80px 0px' });
    expect(buttons[2].style.getPropertyValue('--slide-width')).toBe('80px');
  });
});

describe('a choice is drawn at once', () => {
  it('when nothing was chosen before', async () => {
    const { box, buttons } = row([50, 50]);
    undo = slidePressed(box);
    await press(buttons, 1);
    expect(glides).toEqual([]);
  });

  it('when the old choice is gone, as last year’s months are', async () => {
    const { box, buttons } = row([50, 50]);
    await press(buttons, 0);
    undo = slidePressed(box);
    buttons[0].remove();
    await press(buttons, 1);
    expect(glides).toEqual([]);
  });

  it('with Reduce Motion, which makes the glide 1ms (look.css)', async () => {
    document.documentElement.style.setProperty('--d-dur-slide', '1ms');
    const { box, buttons } = row([50, 50]);
    await press(buttons, 0);
    undo = slidePressed(box);
    await press(buttons, 1);
    expect(glides).toEqual([]);
    expect(drawn(box)).toEqual([]);
  });
});
