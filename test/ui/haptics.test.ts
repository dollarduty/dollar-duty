// @vitest-environment happy-dom
// The hidden switch that gives iOS's haptic is hidden from everyone, so it must be out of the Tab order too: a keyboard
// landing on an invisible control is lost (axe aria-hidden-focus, found by the dark-mode axe run in Storybook).
import { describe, expect, it } from 'vitest';
import { tap } from '../../src/ui/kit/haptics';

describe('haptics', () => {
  it("the hidden switch can't be reached with Tab", () => {
    Object.defineProperty(navigator, 'vibrate', { value: undefined, configurable: true });
    tap();
    const box = document.querySelector<HTMLInputElement>('label[aria-hidden="true"] input[type="checkbox"]');
    expect(box).not.toBeNull();
    expect(box?.tabIndex).toBe(-1);
  });
});
