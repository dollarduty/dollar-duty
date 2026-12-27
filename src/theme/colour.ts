// Colour maths for the palette (src/theme/derive.ts) and the contrast tests (test/support/contrast.ts): one copy of
// OKLCH, sRGB, WCAG 2's ratio and APCA. Plain functions, no imports, so the app, the generator and the tests share them.

/** sRGB 0–255 per channel, alpha 0–1. */
export type Rgba = [number, number, number, number];
/** OKLCH: lightness 0–1, chroma, hue in degrees, alpha 0–1. */
export type Oklch = [number, number, number, number];

/** oklch(L% C H) or oklch(L% C H / a), as [L 0–1, C, H, alpha]; null if `value` is something else. */
export function oklch(value: string): Oklch | null {
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?)\s*)?\)$/.exec(
    value.trim().toLowerCase(),
  );
  if (!m) return null;
  const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1);
  return [Number(m[1]) / (m[2] ? 100 : 1), Number(m[3]), Number(m[4]), alpha];
}

/** OKLCH to linear sRGB (Björn Ottosson's matrices); a channel outside 0–1 is outside sRGB's gamut. */
export function linearSrgb([L, C, H]: [number, number, number, number?]): [number, number, number] {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const encode = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const decode = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A plain colour as written: #rgb, #rrggbb, #rrggbbaa, rgb(), rgba() or oklch(); null for anything else. */
export function parseColour(value: string): Rgba | null {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
    return [r, g, b, full.length === 8 ? Number.parseInt(full.slice(6, 8), 16) / 255 : 1];
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+)\s*)?\)$/.exec(v);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3]), fn[4] === undefined ? 1 : Number(fn[4])];
  const ok = oklch(v);
  if (ok) return oklchToRgba(ok);
  return null;
}

/** OKLCH to sRGB 0–255, each channel clamped into gamut. */
export function oklchToRgba(c: Oklch): Rgba {
  const [r, g, b] = linearSrgb(c).map((x) => 255 * encode(Math.min(1, Math.max(0, x))));
  return [r, g, b, c[3]];
}

/** sRGB 0–255 to OKLCH (the inverse of oklchToRgba inside the gamut). A grey's hue is 0. */
export function rgbaToOklch([r, g, b, a]: Rgba): Oklch {
  const [R, G, B] = [r, g, b].map((c) => decode(c / 255));
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, Bb);
  const H = C < 1e-4 ? 0 : ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360;
  return [L, C, H, a];
}

/** Whether an OKLCH colour is inside sRGB. */
export function inGamut(c: Oklch, eps = 1e-4): boolean {
  return linearSrgb(c).every((x) => x >= -eps && x <= 1 + eps);
}

/** The colour at its lightness and hue with the most chroma up to its own that sRGB can show. */
export function clip([L, C, H, a]: Oklch): Oklch {
  if (inGamut([L, C, H, a], 0)) return [L, C, H, a];
  let lo = 0;
  let hi = C;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut([L, mid, H, a], 0)) lo = mid;
    else hi = mid;
  }
  return [L, lo, H, a];
}

/** #rrggbb, or rgba(r, g, b, a) when translucent. */
export function css([r, g, b, a]: Rgba): string {
  const R = Math.round(r);
  const G = Math.round(g);
  const B = Math.round(b);
  if (a < 1) return `rgba(${R}, ${G}, ${B}, ${+a.toFixed(3)})`;
  return `#${[R, G, B].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** oklch(L% C H), rounded as look.css writes its steps. */
export function cssOklch([L, C, H, a]: Oklch): string {
  const body = `${+(L * 100).toFixed(1)}% ${+C.toFixed(3)} ${+H.toFixed(1)}`;
  return a < 1 ? `oklch(${body} / ${+a.toFixed(3)})` : `oklch(${body})`;
}

/** `top` laid over the opaque `under`. */
export const over = (top: Rgba, under: Rgba): Rgba =>
  [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as Rgba;

function luminance([r, g, b]: Rgba): number {
  const [R, G, B] = [r, g, b].map((c) => decode(c / 255));
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/** WCAG 2's contrast ratio, 1–21. */
export function ratio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * APCA's lightness contrast (APCA-W3 0.0.98G-4g, the constants WCAG 3's draft uses) of opaque `text` on opaque `bg`:
 * about 0–106 for dark text on light, 0 to −108 for light on dark. Its sign says which; compare its size.
 */
export function apca(text: Rgba, bg: Rgba): number {
  const y = ([r, g, b]: Rgba): number => {
    const v = 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
    // biome-ignore lint/suspicious/noApproximativeNumericConstant: APCA's black clamp exponent, not √2
    return v > 0.022 ? v : v + (0.022 - v) ** 1.414;
  };
  const yt = y(text);
  const yb = y(bg);
  if (Math.abs(yb - yt) < 0.0005) return 0;
  if (yb > yt) {
    const c = (yb ** 0.56 - yt ** 0.57) * 1.14;
    return c < 0.1 ? 0 : (c - 0.027) * 100;
  }
  const c = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return c > -0.1 ? 0 : (c + 0.027) * 100;
}
