// Him, drawn: the mascot of the app icon and the iPhone's launch image, with a face and a light that move. The still
// drawing is tools/icon/closeup.ts, which src may not import; test/shell/launch.test.ts holds the two to one look.
import { FIXED } from '../../../theme/palette';

const { shine } = FIXED;

const ICON = 1024;

/** Moves, turns (degrees) and sizes a shape. */
interface Place {
  angle?: number;
  scale: number;
  x: number;
  y: number;
}

export interface Shape {
  at?: Place;
  d: string;
  fill: string;
  /** Top to bottom, in place of the fill. */
  gradient?: { from: string; to: string; y0: number; y1: number };
  opacity?: number;
  /** Set for a line, which has no fill. */
  stroke?: { colour: string; round?: boolean; width: number };
}


/** A mouth that can move: a curve's two handles and its end, from its left corner, and how far the lower lip drops. */
export interface Lips {
  curve: readonly [number, number, number, number, number, number];
  /** 0 is shut. */
  open: number;
  /** How much of the opening his teeth fill, from 0. */
  teeth: number;
}

export interface CloseupSettings {
  /** How far his eyelids are down: 0 or unset is open, 1 shut. */
  blink?: number;
  colours: { hat: string; ink: string; money: string; note: string; white: string };
  /** Each pupil this far towards the nose. */
  cross?: number;
  eyeGap: number;
  eyeSize: number;
  /** -1 is hard left, 1 hard right. */
  glanceX: number;
  /** Where the note ends, down from the middle. The icon's own edge unless set. */
  foot?: number;
  /** -1 is up, 1 down. */
  glanceY: number;
  /** 0 is none. */
  gradient: number;
  /** How far the hat is off his head. */
  lift?: number;
  /** Each eye's own upper lid, left then right; `blink` is both. */
  lids?: readonly [number, number];
  lips: Lips;
  /** How far down the brim comes over the eyes: 0 touches their tops, 1 their middles. */
  low: number;
  noteWidth: number;
  /** The pupil's width, as a share of the eye's. */
  pupil: number;
  /** How far the light and dark tones are from the plain colour; 0 is flat. */
  shading: number;
  /** How far his lower lids are up, as when he laughs: 0 is not at all, 1 halfway, 2 shut. */
  squint?: number;
  /** How bright the light on his hat is. */
  sun: number;
}

const HALF = ICON / 2;
const EYE_Y = 92;
const BRIM = 74;
/** How much lower the brim's middle is than its ends. */
const BOW = 26;
const SHADOW = 40;
/** Where the sun is when it isn't moving. */
const REST = -0.85;

const n = (value: number) => Number(value.toFixed(1));
const n2 = (value: number) => Number(value.toFixed(3));
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** `from` moved towards `to`, both #RRGGBB. */
export function mix(from: string, to: string, amount: number): string {
  const channel = (i: number) => {
    const [a, b] = [from, to].map((hex) => Number.parseInt(hex.slice(i, i + 2), 16));
    return Math.round(a + (b - a) * clamp(amount, 0, 1)).toString(16).padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase();
}

/** The colour in shadow: darker, its strongest channel least, so orange turns to rust and not to mud. */
function deep(colour: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16));
  const strongest = Math.max(r, g, b);
  return `#${[r, g, b].map((v) => Math.round(v * (v === strongest ? 0.58 : 0.36)).toString(16).padStart(2, '0')).join('')}`;
}

function box(x: number, y: number, width: number, height: number, radius: number): string {
  const r = n(Math.min(radius, width / 2, height / 2));
  const arc = (to: string) => `A${r} ${r} 0 0 1 ${to}`;
  const [x1, y1] = [x + width, y + height];
  return `M${n(x + r)} ${n(y)}H${n(x1 - r)}${arc(`${n(x1)} ${n(y + r)}`)}V${n(y1 - r)}${arc(`${n(x1 - r)} ${n(y1)}`)}H${n(x + r)}${arc(`${n(x)} ${n(y1 - r)}`)}V${n(y + r)}${arc(`${n(x + r)} ${n(y)}`)}Z`;
}

const dollarSign = (x: number, y: number, size: number) => {
  const at = (px: number, py: number) => `${n(x + px * size)} ${n(y + py * size)}`;
  return `M${at(0.27, -0.2)}C${at(0.2, -0.36)} ${at(-0.27, -0.4)} ${at(-0.27, -0.17)}C${at(-0.27, 0.06)} ${at(0.27, -0.06)} ${at(0.27, 0.17)}C${at(0.27, 0.4)} ${at(-0.2, 0.36)} ${at(-0.28, 0.2)}M${at(0, -0.5)}L${at(0, 0.5)}`;
};

export const ease = (t: number) => t * t * (3 - 2 * t);
/** How much the shaded sides move with the light: 0 is not at all, 1 fully. */
const FOLLOW = 0.4;
/** Where the light is, from -1 on the left to 1 on the right: round him in a half circle, there and back. */
const sunAt = (progress: number) => REST * Math.cos(progress * 2 * Math.PI);

const hatOf = (s: CloseupSettings) => {
  const eyeH = s.eyeSize * 1.06;
  const brimY = EYE_Y - eyeH / 2 + (s.low * eyeH) / 2;
  const base = brimY - BRIM + 6;
  const d = s.noteWidth / 2 - 34;
  return { base, brimY, crown: Math.min(base + HALF - 40, 350), d, ridge: d * 0.29 };
};
/** How wide the dome is at `t`, from 0 at the brim to 1 on top, as a share of its foot; and how high. */
const domeHalf = (t: number) => (1 - t) ** 3 + 3 * (1 - t) ** 2 * t + 3 * (1 - t) * t ** 2 * 0.58;
const domeHeight = (t: number) => 3 * (1 - t) ** 2 * t * 0.72 + 3 * (1 - t) * t ** 2 + t ** 3;

/** The hat's outline from above: its height at any x across the dome, ridge included, and the dome's half width. */
export function hatOutline(s: CloseupSettings): { half: number; top: (x: number) => number } {
  const { base, crown, d, ridge } = hatOf(s);
  return {
    half: d,
    top: (x) => {
      const reach = Math.min(1, Math.abs(x) / d);
      let [low, high] = [0, 1];
      for (let i = 0; i < 24; i++) {
        const t = (low + high) / 2;
        if (domeHalf(t) > reach) low = t;
        else high = t;
      }
      const dome = base - domeHeight(low) * crown;
      if (Math.abs(x) >= ridge) return dome;
      // The ridge's corners are round.
      const into = Math.max(0, Math.abs(x) - (ridge - 52));
      return Math.min(dome, base - crown - 26 + 52 - Math.sqrt(52 ** 2 - into ** 2));
    },
  };
}

/** Everything from back to front, on an icon centred on 0,0. */
export function drawCloseup(s: CloseupSettings, progress = 0): Shape[] {
  const sun = sunAt(progress);
  /** Which side is shaded: 1 is the right, as with the sun on the left. */
  const side = 1 - FOLLOW * (1 - clamp(sun / -0.7, -1, 1));

  /** The launch image stands still, with the icon's own shine and shade: 0 is just that, 1 the light that moves. */
  const moved = clamp((sun - REST) / 0.2, 0, 1);

  const shapes: Shape[] = [];
  const { hat, ink, money, note, white } = s.colours;
  const light = (colour: string, amount: number) => mix(colour, shine.edge, amount * s.shading);
  const dark = (colour: string, amount: number) => mix(colour, deep(colour), amount * 1.5 * s.shading);
  const lit = (colour: string, amount: number) => (amount > 0 ? light(colour, 0.42 * amount) : dark(colour, -0.3 * amount));
  const add = (d: string, fill: string) => shapes.push({ d, fill });
  /** A big area, lighter at its top than its foot. */
  const area = (d: string, fill: string, y0: number, y1: number) =>
    shapes.push({ d, fill, ...(s.gradient > 0 && { gradient: { from: mix(fill, shine.glow, 0.32 * s.gradient), to: mix(fill, deep(fill), 0.5 * s.gradient), y0: n(y0), y1: n(y1) } }) });
  const line = (d: string, colour: string, width: number, round = false) => shapes.push({ d, fill: 'none', stroke: { colour, width: n(width), ...(round && { round }) } });

  const w = s.noteWidth / 2;
  const [eyeW, eyeH] = [s.eyeSize, s.eyeSize * 1.06];
  const radius = eyeW * 0.3;
  const eyeTop = EYE_Y - eyeH / 2;
  const brimW = w + 62;
  /** The brim's lower edge at its middle, and anywhere along it. */
  const { base, brimY, crown, d, ridge } = hatOf(s);
  const lift = s.lift ?? 0;
  const end = s.foot ?? HALF;
  const brimAt = (x: number) => brimY - BOW * (x / brimW) ** 2;
  const between = (x0: number, x1: number, top: (x: number) => number, foot: (x: number) => number) => {
    const xs = Array.from({ length: 49 }, (_, i) => x0 + ((x1 - x0) * (1 - Math.cos((Math.PI * i) / 48))) / 2);
    return `M${[...xs.map((x) => `${n(x)} ${n(top(x))}`), ...xs.reverse().map((x) => `${n(x)} ${n(Math.max(top(x), foot(x)))}`)].join('L')}Z`;
  };

  // The note: a lit left edge, a shaded right one, and the paler panel a banknote has inside its frame.
  const noteTop = brimY - BRIM;
  area(`M${n(-w)} ${n(noteTop)}H${n(w)}V${end}H${n(-w)}Z`, note, brimY, end);
  add(`M${n(-w)} ${n(noteTop)}H${n(-w + 22 + 4 * moved)}V${end}H${n(-w)}Z`, lit(note, side));
  add(`M${n(w - 30)} ${n(noteTop)}H${n(w)}V${end}H${n(w - 30)}Z`, lit(note, -side));
  const panel = w - 58;
  area(`M${n(-panel)} ${n(noteTop)}H${n(panel)}V${n(end - 104)}A48 48 0 0 0 ${n(panel - 48)} ${end - 56}H${n(48 - panel)}A48 48 0 0 0 ${n(-panel)} ${n(end - 104)}Z`, light(note, 0.3), brimY, end);
  add(between(-w, w, (x) => brimAt(x) - lift - 4, (x) => brimAt(x) - lift + SHADOW), dark(note, 0.34));

  for (const hand of [-1, 1]) {
    const x = (hand * (s.eyeGap + eyeW)) / 2;
    const left = x - eyeW / 2;
    add(box(left - 14, eyeTop - 14, eyeW + 28, eyeH + 34, radius + 14), dark(note, 0.34));
    add(box(left, eyeTop, eyeW, eyeH, radius), white);
    // The corner cuts in this far, that near the eye's side.
    const cut = (px: number) => {
      const into = Math.max(0, radius - Math.min(px - left, left + eyeW - px));
      return radius - Math.sqrt(Math.max(0, radius ** 2 - into ** 2));
    };
    const shade = between(left, left + eyeW, (px) => Math.max(eyeTop + cut(px), brimAt(px) - lift - 4), (px) => Math.min(eyeTop + eyeH - cut(px), brimAt(px) - lift + SHADOW));

    // The pupil moves in what the brim leaves of the white.
    const [pw, ph] = [eyeW * s.pupil, Math.min(eyeW * s.pupil * 1.3, eyeH * 0.8)];
    const seen = Math.max(eyeTop, brimY);
    const foot = eyeTop + eyeH;
    const margin = eyeW * 0.07;
    const px = x + clamp(s.glanceX - hand * (s.cross ?? 0), -1, 1) * Math.max(0, (eyeW - pw) / 2 - margin);
    const [highest, middle] = [eyeTop + ph / 2 + margin, (seen + foot) / 2];
    // Looking up, the pupil goes on under the brim, as far as the eye itself does.
    const py = clamp(middle + s.glanceY * (s.glanceY < 0 ? Math.max(0, middle - highest) : Math.max(0, (foot - seen - ph) / 2 - margin)), highest, foot - ph / 2 - margin);
    add(shade, mix(white, ink, 0.2 * s.shading));
    add(box(px - pw / 2, py - ph / 2, pw, ph, pw * 0.36), ink);
    add(box(px - pw * 0.34, py + ph * 0.12, pw * 0.68, ph * 0.28, pw * 0.2), mix(ink, shine.eye, 0.42 * s.shading));
    add(box(px - pw * 0.36, py - ph * 0.3, pw * 0.42, pw * 0.42, pw * 0.13), white);
    add(box(px + pw * 0.14, py + ph * 0.1, pw * 0.18, pw * 0.18, pw * 0.06), white);
    if (s.squint) {
      const rise = eyeH * 0.5 * clamp(s.squint, 0, 2);
      const lower = (at: number) => foot - cut(at);
      const edge = (at: number) => Math.min(lower(at), foot - rise * (1 - 0.45 * ((at - x) / (eyeW / 2)) ** 2));
      add(between(left, left + eyeW, edge, lower), light(note, 0.12));
      add(between(left, left + eyeW, edge, (at) => Math.min(lower(at), edge(at) + 12)), dark(note, 0.5));
    }
    const shutBy = Math.max(s.blink ?? 0, s.lids?.[hand < 0 ? 0 : 1] ?? 0);
    if (shutBy > 0) {
      const [open, shut] = [Math.max(eyeTop, brimY - lift - BOW), foot];
      const lid = open + (shut - open) * clamp(shutBy, 0, 1);
      // The lid's edge sags in the middle, as over a round eye.
      const edge = (at: number) => Math.min(foot - cut(at), lid + eyeW * 0.1 * (1 - ((at - x) / (eyeW / 2)) ** 2));
      const upper = (at: number) => eyeTop + cut(at);
      add(between(left, left + eyeW, upper, edge), light(note, 0.12));
      add(between(left, left + eyeW, (at) => Math.max(upper(at), edge(at) - 14), edge), dark(note, 0.5));
    }
  }

  const mouthY = EYE_Y + eyeH / 2 + 78;
  const lipColour = mix(note, ink, 0.82);
  const [ax, ay, bx, by, x, y] = s.lips.curve;
  const start = `M${n(-x / 2 + 3 + s.glanceX * 26)} ${n(mouthY)}c${s.lips.curve.map(n).join(' ')}`;
  if (s.lips.open > 0.02) {
    /** The opening down to a share of its depth. */
    const gap = (depth: number) => `${start}c${n(bx - x)} ${n(by - y + depth)} ${n(ax - x)} ${n(ay - y + depth)} ${n(-x)} ${n(-y)}Z`;
    const depth = s.lips.open * 92;
    add(gap(depth), lipColour);
    if (s.lips.teeth > 0) add(gap(depth * 0.5 * s.lips.teeth), white);
    line(gap(depth), lipColour, 22, true);
  } else line(start, lipColour, 26, true);
  const hatFrom = shapes.length;

  // The hat: dome, its shaded sides, a ridge, the sun's reflection, then the brim over all of it.
  const dome = (dx: number, h: number) => `C${n(-dx)} ${n(base - h * 0.72)} ${n(-dx * 0.58)} ${n(base - h)} 0 ${n(base - h)}`;
  area(`M${n(-d)} ${n(base)}${dome(d, crown)}C${n(d * 0.58)} ${n(base - crown)} ${n(d)} ${n(base - crown * 0.72)} ${n(d)} ${n(base)}Z`, hat, base - crown, base);
  /** A point on the dome's surface: `across` from -1 at its left edge to 1 at its right, `up` from 0 at the brim to 1 on top. */
  const onDome = (across: number, up: number) => {
    const [a, t] = [clamp(across, -1, 1), clamp(up, 0, 1)];
    return `${n(a * domeHalf(t) * d)} ${n(base - domeHeight(t) * crown)}`;
  };
  const steps = Array.from({ length: 21 }, (_, i) => i / 20);
  /** The dome's surface between two lines that run from its brim to its top. */
  const slice = (from: number, to: number, foot = 0, top = 1) => {
    const ups = steps.map((t) => foot + (top - foot) * t);
    return `M${[...ups.map((up) => onDome(from, up)), ...ups.reverse().map((up) => onDome(to, up))].join('L')}Z`;
  };
  const shaded = (amount: number) => 1 - 0.24 * clamp((amount + 1) / 2, 0, 1) ** 0.6;
  if (moved < 1) {
    const shade = `M0 ${n(base - crown)}C${n(d * 0.58)} ${n(base - crown)} ${n(d)} ${n(base - crown * 0.72)} ${n(d)} ${n(base)}H${n(d * 0.76)}C${n(d * 0.78)} ${n(base - crown * 0.45)} ${n(d * 0.5)} ${n(base - crown * 0.88)} 0 ${n(base - crown)}Z`;
    const shine = `M${n(-d * 0.8)} ${n(base - crown * 0.36)}C${n(-d * 0.74)} ${n(base - crown * 0.58)} ${n(-d * 0.64)} ${n(base - crown * 0.7)} ${n(-d * 0.5)} ${n(base - crown * 0.8)}`;
    shapes.push({ d: shade, fill: dark(hat, 0.24), opacity: n2(1 - moved) });
    shapes.push({ d: shine, fill: 'none', opacity: n2(1 - moved), stroke: { colour: light(hat, 0.55), round: true, width: 34 } });
  }
  if (moved > 0 && side > -0.98) shapes.push({ d: slice(shaded(side), 1), fill: dark(hat, 0.24), opacity: n2(moved) });
  if (side < 0.98) add(slice(-1, -shaded(-side)), dark(hat, 0.24));
  add(box(-ridge + 16 * side, base - crown - 22, ridge * 2, crown + 60, 52), dark(hat, 0.3));
  area(box(-ridge, base - crown - 26, ridge * 2, crown + 60, 52), light(hat, 0.16), base - crown, base);
  add(box(-ridge + 26, base - crown - 10, ridge * 2 - 52, 20, 10), light(hat, 0.6));
  // The light lies on the dome's surface, so it narrows by itself as it nears either edge.
  if (moved > 0) shapes.push({
    d: `M${steps.map((t) => onDome(sun, 0.17 + 0.36 * t)).join('L')}`,
    fill: 'none',
    opacity: n2(s.sun * moved),
    stroke: { colour: shine.gleam, round: true, width: n(34 * Math.sqrt(Math.max(0.12, 1 - sun ** 2 * 0.8))) },
  });
  const size = crown * 0.66;
  const signY = base - crown * 0.44;
  line(dollarSign(7 * side, signY + 9, size), dark(hat, 0.42), size * 0.17);
  line(dollarSign(0, signY, size), money, size * 0.17);
  const strip = (from: number, to: number, inset = 0) => between(-brimW + inset, brimW - inset, (x) => brimAt(x) - from, (x) => brimAt(x) - to);
  area(strip(BRIM, 0), light(hat, 0.1), brimY - BRIM, brimY);
  add(strip(BRIM, BRIM - 16), light(hat, 0.5));
  add(strip(20, 0), dark(hat, 0.34));
  // The same light on the brim, below the one on the dome. The launch image has none, so it comes as the light moves off.
  const glint = s.sun * 0.9 * moved;
  const [from, to] = [sun - 0.16, sun + 0.16].map((x) => clamp(x, -1, 1) * brimW) as [number, number];
  if (glint > 0) shapes.push({ d: between(from, to, (x) => brimAt(x) - BRIM, (x) => brimAt(x) - BRIM + 16), fill: shine.gleam, opacity: n2(glint) });
  if (lift) for (const shape of shapes.slice(hatFrom)) shape.at = { scale: 1, x: 0, y: n(-lift) };
  return shapes;
}
