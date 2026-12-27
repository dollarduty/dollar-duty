// The drag that dismisses a sheet (src/ui/kit/sheet-drag.ts): when a release dismisses, and how the sheet follows.
// And the slide that follows it: it leaves at the finger's speed, never pausing first.
import { describe, expect, it } from 'vitest';
import { dismisses, exitMotion, offsetFor, pullStarts, velocityOf } from '../../src/ui/kit/sheet-drag';

describe('dragging a sheet down', () => {
  it('dismisses past 30% of its height, or on a flick, and never when pulled up', () => {
    expect(dismisses(300, 0, 800)).toBe(true);
    expect(dismisses(200, 0.1, 800)).toBe(false);
    expect(dismisses(40, 0.9, 800)).toBe(true);
    expect(dismisses(-300, 2, 800)).toBe(false);
  });

  it('dismisses a slower throw that would carry the sheet past half its height, and not one heading back up', () => {
    expect(dismisses(200, 0.45, 800)).toBe(true);
    expect(dismisses(200, -0.3, 800)).toBe(false);
  });

  it('follows the finger down and resists it up', () => {
    expect(offsetFor(120)).toBe(120);
    expect(offsetFor(-100)).toBe(-20);
  });
});

describe('how fast the finger left', () => {
  it('reads a flick as fast even when the lift lands where the last move was', () => {
    const moves = [0, 8, 16, 24, 32, 40].map((at) => ({ y: at * 3, at }));
    expect(velocityOf([...moves, { y: 120, at: 44 }], 44)).toBeGreaterThan(2);
  });

  it('reads a finger that stopped before lifting as still, however fast it went before', () => {
    const moves = [0, 8, 16, 24].map((at) => ({ y: at * 10, at }));
    expect(velocityOf([...moves, { y: 240, at: 300 }], 300)).toBe(0);
  });
});

describe('the slide away after a drag', () => {
  it('carries on at the speed of a flick, so it never pauses before it goes', () => {
    const { duration, easing } = exitMotion(200, 800, 5);
    expect(easing).toBe('linear');
    expect(duration).toBe(120);
  });

  it('starts at a slow release’s speed and speeds up to finish in time', () => {
    const { duration, easing } = exitMotion(300, 800, 0.5);
    expect(duration).toBe(250);
    const [x1, y1] = easing.match(/[\d.]+/g)?.map(Number) ?? [];
    expect(((y1 / x1) * 500) / 250).toBeCloseTo(0.5);
  });

  it('closes from rest (✕, Escape) as before', () => {
    expect(exitMotion(0, 800, 0)).toEqual({ duration: 250, easing: 'cubic-bezier(0.42, 0, 1, 1)' });
  });
});

describe('pulling a sheet down from its content', () => {
  it('waits for the finger to move, then drags only when it went mostly down', () => {
    expect(pullStarts(2, 4)).toBeNull();
    expect(pullStarts(3, 20)).toBe(true);
    expect(pullStarts(0, -20)).toBe(false);
    expect(pullStarts(20, 10)).toBe(false);
  });
});
