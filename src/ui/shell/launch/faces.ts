// His face while a budget opens. Each mood is what his face and crew do `t` seconds into it;
// bored, surprised or hopeful, but never sad or worried. The first frame of `watch` is the iPhone's launch image, so the app can take over from it unseen.
import { FIXED } from '../../../theme/palette';
import type { CloseupSettings, Lips } from './mascot';

/** How he goes. `slip` is no goodbye at all; `nod` is the everyday one; the rest are rare, or earned. */
export type Goodbye = 'slip' | 'nod' | 'wink' | 'tip' | 'brow' | 'cheer' | 'phew' | 'shrug' | 'gasp';
/** What he does through a slow sync. */
export type Wait = 'doze' | 'puff' | 'count';
export type Mood = 'watch' | Wait | 'eager' | 'hopeful' | Goodbye | 'tickle' | 'dizzy';

export interface Face {
  cross: number;
  glanceX: number;
  glanceY: number;
  /** How high each of the crew is off the hat, left to right. */
  hops: readonly number[];
  lids: readonly [number, number];
  lift: number;
  lips: Lips;
  pupil: number;
  squint: number;
}

const CURVES = {
  flat: [37, 0, 75, 0, 112, 0],
  grin: [30, 26, 130, 26, 160, 0],
  o: [6, -34, 56, -34, 62, 0],
  smile: [24, 40, 88, 40, 112, 0],
  smirk: [40, 14, 84, 8, 118, -22],
  wobble: [34, -34, 78, 26, 112, -4],
} as const;
const lips = (curve: keyof typeof CURVES, open = 0, teeth = 0): Lips => ({ curve: CURVES[curve], open, teeth });

const NO_HOPS = [0, 0, 0, 0, 0];
/** As the launch image has him. */
export const REST: Face = {
  cross: 0,
  glanceX: 0.25,
  glanceY: -0.75,
  hops: NO_HOPS,
  lids: [0, 0],
  lift: 0,
  lips: lips('smirk'),
  pupil: 0.48,
  squint: 0,
};

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};
/** One face on its way to another. */
export function blend(a: Face, b: Face, k: number): Face {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const m = (x: number, y: number) => mix(x, y, k);
  return {
    cross: m(a.cross, b.cross),
    glanceX: m(a.glanceX, b.glanceX),
    glanceY: m(a.glanceY, b.glanceY),
    hops: a.hops.map((h, i) => m(h, b.hops[i] ?? 0)),
    lids: [m(a.lids[0], b.lids[0]), m(a.lids[1], b.lids[1])],
    lift: m(a.lift, b.lift),
    lips: {
      curve: a.lips.curve.map((v, i) => m(v, b.lips.curve[i] ?? 0)) as unknown as Lips['curve'],
      open: m(a.lips.open, b.lips.open),
      teeth: m(a.lips.teeth, b.lips.teeth),
    },
    pupil: m(a.pupil, b.pupil),
    squint: m(a.squint, b.squint),
  };
}

const face = (part: Partial<Face>): Face => ({ ...REST, ...part });
/** Poses held one after another: [when it starts, the pose, how long he takes to reach it]. */
type Beat = readonly [number, Face, number];
function act(beats: readonly Beat[], t: number): Face {
  let now = beats[0]?.[1] ?? REST;
  for (const [from, pose, takes] of beats) {
    if (t < from) break;
    now = blend(now, pose, smooth((t - from) / takes));
  }
  return now;
}
/** Up and down again: 0 at both ends. */
const hop = (t: number, takes: number) => (t > 0 && t < takes ? Math.sin((t / takes) * Math.PI) : 0);
const everyone = (t: number, height: number) => NO_HOPS.map((_, i) => hop(t - i * 0.05, 0.42) * height);

const at = face({ glanceX: 0, glanceY: 0.1, lids: [0.34, 0.34], lips: lips('flat') });
const asleep = face({ glanceX: 0, glanceY: 0.6, lids: [1, 1], lips: lips('o', 0.25) });
const startled = face({ glanceX: 0, glanceY: 0, lift: 66, lips: lips('o', 0.75), pupil: 0.27 });
const caught = { lids: [0, 0], lips: lips('flat'), pupil: 0.42 } as const;
const DOZE: readonly Beat[] = [
  [0, at, 0.35],
  // He rolls his eyes.
  [1.3, face({ ...at, glanceX: -0.9, glanceY: -0.3, lids: [0.2, 0.2] }), 0.25],
  [1.6, face({ ...at, glanceX: 0, glanceY: -1, lids: [0.1, 0.1] }), 0.3],
  [1.9, face({ ...at, glanceX: 0.9, glanceY: -0.3, lids: [0.2, 0.2] }), 0.3],
  [2.3, at, 0.3],
  // He nods off, catches himself once, and goes.
  [3.2, face({ ...at, lids: [0.8, 0.8] }), 0.8],
  [4.1, face({ ...at, lids: [0.4, 0.45] }), 0.15],
  [4.6, asleep, 0.9],
  // He wakes with a start, and checks whether anybody saw.
  [6.4, startled, 0.09],
  [6.95, face({ ...startled, lift: 0 }), 0.16],
  [7.3, face({ ...caught, glanceX: -0.9, glanceY: 0 }), 0.2],
  [8, face({ ...caught, glanceX: 0.9, glanceY: 0 }), 0.2],
  [8.7, face({ ...caught, glanceX: 0, glanceY: 0 }), 0.2],
  [9.6, at, 0.4],
];

const PUFF: readonly Beat[] = [
  [0, at, 0.35],
  // A look at the words, a long breath in, and out so hard that his hat lifts.
  [1.5, face({ glanceX: 0, glanceY: -1, lids: [0.15, 0.15], lips: lips('flat') }), 0.3],
  [2.8, face({ glanceX: 0, glanceY: -0.6, lids: [0.6, 0.6], lips: lips('flat') }), 0.8],
  [3.9, face({ glanceX: 0, glanceY: -1, lids: [0, 0], lift: 26, lips: lips('o', 0.35), pupil: 0.42 }), 0.18],
  [4.9, at, 0.4],
  [6.2, face({ ...at, glanceX: 0.8, glanceY: 0.2 }), 0.3],
  [7.4, at, 0.3],
];
const COUNT: readonly Beat[] = [
  [0, at, 0.35],
  // He counts the crew, loses his place at the fourth, and has to start again.
  ...[-0.95, -0.48, 0, 0.48].map(
    (x, i): Beat => [1.4 + i * 0.7, face({ glanceX: x, glanceY: -1, lips: lips('o', i % 2 ? 0.08 : 0.3) }), 0.15],
  ),
  [4.3, face({ cross: 0.35, glanceX: 0, glanceY: -0.6, lips: lips('flat') }), 0.2],
  [5.4, face({ glanceX: 0, glanceY: 0.1, lids: [1, 1], lips: lips('flat') }), 0.25],
  [6.1, at, 0.3],
];
const WAITS: Record<Wait, { beats: readonly Beat[]; lasts: number }> = {
  doze: { beats: DOZE, lasts: 10 },
  puff: { beats: PUFF, lasts: 9 },
  count: { beats: COUNT, lasts: 7.5 },
};

/** How far across the hat each worker is. */
const SPOTS = [-0.95, -0.48, 0, 0.48, 0.95];
const LOOK = 1;
const you = face({ glanceX: 0, glanceY: 0, lips: lips('smile') });

/** `open` is which open of the app this is: he starts from another worker each time. */
export function faceAt(mood: Mood, t: number, open = 0): Face {
  switch (mood) {
    case 'watch': {
      // Up at one worker, who hops, then the next. Most syncs end within two.
      const since = t - 0.25;
      if (since <= 0) return REST;
      const nth = Math.floor(since / LOOK);
      const into = since - nth * LOOK;
      /** Two along each time, so neighbours don't take turns. */
      const turn = nth * 2 + open * 3;
      const [from, to] = [nth === 0 ? REST.glanceX : (SPOTS[(turn - 2) % 5] ?? 0), SPOTS[turn % 5] ?? 0];
      const fond = smooth(since / 1.6);
      const watching = blend(REST, face({ glanceY: -1 }), fond);
      return {
        ...watching,
        glanceX: mix(from, to, smooth(into / 0.16)),
        hops: SPOTS.map((_, i) => (i === turn % 5 ? hop(into - 0.08, 0.4) * 34 : 0)),
      };
    }
    case 'doze':
    case 'puff':
    case 'count': {
      const { beats, lasts } = WAITS[mood];
      const loop = t % lasts;
      // Woken, the crew leave the hat with him.
      return { ...act(beats, loop), hops: mood === 'doze' ? everyone(loop - 6.42, 90) : NO_HOPS };
    }
    case 'eager': {
      // Three lines of the words above, smiling; then something in them he likes, and one of the crew hops at it.
      const loop = t % 6;
      const line = loop % 1.5;
      const x = line < 1.2 ? mix(-0.8, 0.8, line / 1.2) : mix(0.8, -0.8, smooth((line - 1.2) / 0.2));
      const reading = face({ glanceX: x, glanceY: -1, lips: lips('smile'), pupil: 0.52 });
      const pleased = face({ glanceX: 0, glanceY: -0.8, lift: 16, lips: lips('grin', 0.5, 0.9), pupil: 0.6 });
      const who = (Math.floor(t / 6) * 2 + 1) % 5;
      return {
        ...blend(reading, pleased, smooth((loop - 4.4) / 0.18) - smooth((loop - 5.7) / 0.25)),
        hops: NO_HOPS.map((_, i) => (i === who ? hop(loop - 4.55, 0.45) * 60 : 0)),
      };
    }
    case 'hopeful': {
      // Oh. Then: shall we give it another go?
      const oh = face({ glanceX: 0, glanceY: 0, lips: lips('o', 0.35), pupil: 0.4 });
      const hoping = face({ glanceX: 0, glanceY: 0, pupil: 0.54, squint: 0.12 });
      const asking = face({ glanceX: 0.1, glanceY: -1, pupil: 0.54 });
      const loop = Math.max(0, t - 0.7) % 4;
      return t < 0.7
        ? oh
        : blend(
            blend(oh, hoping, smooth((t - 0.7) / 0.25)),
            asking,
            smooth((loop - 1.2) / 0.2) - smooth((loop - 2.4) / 0.2),
          );
    }
    case 'gasp':
      return { ...startled, hops: everyone(t, 60) };
    case 'slip':
      return REST;
    case 'nod':
      // His eyes come down to you, and a soft blink.
      return { ...you, lids: [hop(t - 0.1, 0.24), hop(t - 0.1, 0.24)] };
    case 'wink':
      return { ...you, lids: [0, 1], squint: 0.4 };
    case 'tip':
      return { ...you, lift: hop(t, 0.42) * 60, squint: 0.2 };
    case 'brow':
      return { ...you, lids: [0.45, 0], lips: lips('smirk') };
    case 'cheer':
      return { ...you, hops: everyone(t, 80), lips: lips('grin', 0.95, 0.8), squint: 0.5 };
    case 'phew':
      return blend(
        face({ glanceX: 0, glanceY: 0, lids: [0.9, 0.9], lips: lips('o', 0.3) }),
        { ...you, lips: lips('grin', 0.6, 0.9), squint: 0.4 },
        smooth((t - 0.22) / 0.14),
      );
    case 'shrug':
      return face({ glanceX: 0.8, glanceY: 0.1, lids: [0.2, 0.2], lips: lips('smirk') });
    case 'tickle':
      return face({
        glanceX: Math.sin(t * 26) * 0.35,
        glanceY: 0,
        hops: everyone(t, 70),
        lift: Math.abs(Math.sin(t * 13)) * 26,
        lips: lips('grin', 0.7 + 0.25 * Math.sin(t * 26), 0.8),
        squint: 1.75,
      });
    case 'dizzy':
      return face({
        cross: 0.8,
        glanceX: Math.cos(t * 9) * 0.3,
        glanceY: Math.sin(t * 9) * 0.6,
        lids: [0.12, 0.3],
        lips: lips('wobble'),
        pupil: 0.3,
        hops: everyone(t % 0.9, 30),
      });
  }
}

/** With Reduce Motion he holds one pose for each mood: this far into it. */
const HELD: Partial<Record<Mood, number>> = { doze: 1, puff: 1, count: 1, eager: 0.75, hopeful: 1.2, phew: 1 };
export const heldFace = (mood: Mood): Face => ({ ...faceAt(mood, HELD[mood] ?? 0), hops: NO_HOPS, lift: 0 });

/** A blink now and then, on top of whatever his lids are doing. Never in the first second. */
export const blinkAt = (t: number) => {
  const into = (t % 3.7) - 3.3;
  return hop(into, 0.17);
};

const SURPRISES: readonly Goodbye[] = ['wink', 'tip', 'cheer', 'brow'];
const scatter = (n: number) => {
  let h = Math.imul(n + 7, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
};
/** A surprise goodbye comes once in this many opens. */
const EVERY = 12;
/**
 * The everyday goodbye for this open. Once in every twelve, at no fixed place, it is a surprise instead: never the same
 * as the last. What is seen many times a day stays quiet, or it wears thin.
 */
export function goodbyeFor(open: number): Goodbye {
  const round = Math.floor(open / EVERY);
  const spot = 1 + (scatter(round) % (EVERY - 2));
  return open % EVERY === spot ? (SURPRISES[round % SURPRISES.length] ?? 'wink') : 'nod';
}
export const waitFor = (open: number): Wait => (['doze', 'count', 'puff'] as const)[open % 3] ?? 'doze';

const SIZES = { eyeGap: 40, eyeSize: 372, foot: 625, gradient: 0.37, low: 0.34, noteWidth: 1040 } as const;
/** The launch image's colours, and the icon's: artwork, so shades of the palette's bases, not the page's tokens. */
const { light, dark } = FIXED.launch;
export const PAINT = {
  light: { ...light, guy: { ...SIZES, colours: light.guy, shading: 1, sun: 0.52 } },
  dark: { ...dark, guy: { ...SIZES, colours: dark.guy, shading: 0.7, sun: 0.36 } },
} as const;
export type Theme = keyof typeof PAINT;

export const settingsOf = (
  theme: Theme,
  { cross, glanceX, glanceY, lids, lift, lips: mouth, pupil, squint }: Face,
  blink: number,
): CloseupSettings => ({ ...PAINT[theme].guy, blink, cross, glanceX, glanceY, lids, lift, lips: mouth, pupil, squint });
