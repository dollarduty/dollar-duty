// The tab bar tucks away as the content scrolls down, and comes back on a fast scroll up, at the top or at the bottom. The rule is a pure
// state machine over scroll samples (where it scrolled to, when, and on which scroller), so the speeds are given, not waited for.
import { describe, expect, it } from 'vitest';
import {
  SHOW_SPEED,
  atBottom,
  barAtRest,
  hasRoomToScroll,
  scrollMotion,
  startBarMotion,
} from '../../src/ui/shell/tab-bar-motion';

const list = {};
const page = {};

/** Feeds scroll samples [top, ms] from one scroller through the machine, in order. */
function run(samples: [number, number][], from: unknown = list) {
  return samples.reduce((m, [top, at]) => scrollMotion(m, from, top, at), startBarMotion);
}

describe('tab bar motion', () => {
  it('tucks away as the content scrolls down', () => {
    expect(
      run([
        [0, 0],
        [40, 16],
      ]).away,
    ).toBe(true);
  });

  it('stays away on a slow scroll back up', () => {
    // 4 px in 16 ms is 250 px/s, under the threshold.
    expect(
      run([
        [0, 0],
        [200, 16],
        [196, 32],
      ]).away,
    ).toBe(true);
  });

  it('comes back on a fast scroll up', () => {
    // 20 px in 16 ms is 1250 px/s.
    expect(
      run([
        [0, 0],
        [200, 16],
        [180, 32],
      ]).away,
    ).toBe(false);
  });

  it('a flick after a pause is judged by its own samples, not by the pause', () => {
    // The first sample of the flick comes a second after the last one: it only sets the baseline.
    // The next is 20 px in 16 ms, 1250 px/s, so the bar comes back.
    expect(
      run([
        [0, 0],
        [200, 16],
        [190, 1016],
        [170, 1032],
      ]).away,
    ).toBe(false);
    expect(
      run([
        [0, 0],
        [200, 16],
        [190, 1016],
      ]).away,
    ).toBe(true);
  });

  it('a slow scroll down after a pause still tucks the bar away', () => {
    expect(
      run([
        [0, 0],
        [100, 1000],
      ]).away,
    ).toBe(true);
  });

  it('measures the speed in px per second against SHOW_SPEED, exclusive', () => {
    expect(SHOW_SPEED).toBe(750);
    // 15 px in 20 ms is exactly 750 px/s: still away. 16 px in 20 ms is 800 px/s: back.
    expect(
      run([
        [0, 0],
        [200, 16],
        [185, 36],
      ]).away,
    ).toBe(true);
    expect(
      run([
        [0, 0],
        [200, 16],
        [184, 36],
      ]).away,
    ).toBe(false);
  });

  it('is back at the top, however slowly it got there', () => {
    expect(
      run([
        [0, 0],
        [200, 16],
        [0, 2000],
      ]).away,
    ).toBe(false);
  });

  it('a slow scroll up while the bar shows keeps it showing', () => {
    expect(
      run([
        [100, 0],
        [90, 1000],
      ]).away,
    ).toBe(false);
  });

  it('the first sample of a scroller has no speed to judge, so it changes nothing', () => {
    expect(run([[200, 0]]).away).toBe(false);
  });

  it('a scroller that changes baselines without judging, and keeps the bar as it was', () => {
    const hidden = run([
      [0, 0],
      [200, 16],
    ]);
    expect(scrollMotion(hidden, page, 150, 32).away).toBe(true);
  });

  it('a sample at the same time as the last only moves the baseline', () => {
    const hidden = run([
      [0, 0],
      [200, 16],
    ]);
    expect(scrollMotion(hidden, list, 100, 16).away).toBe(true);
  });
});

describe('tab bar at rest', () => {
  // The Budget list pads its bottom by 170px for the bar, so a list that fits on screen still has a 170px scroll range.
  it('a list that fits, with its bottom padding, has nothing to scroll to', () => {
    expect(hasRoomToScroll(600 + 170, 600, 170)).toBe(false);
    expect(hasRoomToScroll(600 + 170 + 1, 600, 170)).toBe(false);
  });

  it('a list taller than the screen has room to scroll', () => {
    expect(hasRoomToScroll(1000, 600, 170)).toBe(true);
  });

  it('stays away while there is room and the list is scrolled down', () => {
    const hidden = run([
      [0, 0],
      [200, 16],
    ]);
    expect(barAtRest(hidden, 150, true, false).away).toBe(true);
  });

  it('comes back when the list has nothing to scroll to, however far it is scrolled', () => {
    // A collapsed group clamps the list to its padding: 170px down, with nothing below it to see.
    const hidden = run([
      [0, 0],
      [200, 16],
    ]);
    expect(barAtRest(hidden, 170, false, false).away).toBe(false);
  });

  it('comes back at the top', () => {
    const hidden = run([
      [0, 0],
      [200, 16],
    ]);
    expect(barAtRest(hidden, 0, true, false).away).toBe(false);
  });

  it('comes back at the bottom, however it got there', () => {
    const hidden = run([
      [0, 0],
      [200, 16],
    ]);
    expect(barAtRest(hidden, 400, true, true).away).toBe(false);
  });
});

describe('at the bottom', () => {
  // A scroller 1000px tall in a 600px window can scroll 400px down.
  it('is at the bottom when scrolled as far as it goes', () => {
    expect(atBottom(400, 1000, 600)).toBe(true);
  });

  it('is at the bottom past the end, as iOS bounces', () => {
    expect(atBottom(430, 1000, 600)).toBe(true);
  });

  it('allows a pixel short, for fractional scroll positions', () => {
    expect(atBottom(399.5, 1000, 600)).toBe(true);
    expect(atBottom(398, 1000, 600)).toBe(false);
  });

  it('a scroller with nothing to scroll to is not at the bottom: it is at the top', () => {
    expect(atBottom(0, 600, 600)).toBe(false);
  });
});

describe('tab bar scrolled to the bottom', () => {
  it('scrolling down onto the bottom brings the bar back', () => {
    const m = run([
      [0, 0],
      [200, 16],
      [400, 32],
    ]);
    expect(m.away).toBe(true);
    expect(barAtRest(m, 400, true, atBottom(400, 1000, 600)).away).toBe(false);
  });

  it('a slow scroll back up from the bottom keeps it showing', () => {
    const atEnd = barAtRest(
      run([
        [0, 0],
        [200, 16],
        [400, 32],
      ]),
      400,
      true,
      true,
    );
    expect(scrollMotion(atEnd, list, 396, 48).away).toBe(false);
  });
});
