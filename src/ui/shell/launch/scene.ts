// The launch picture as SVG text: him, his crew and the name. The page draws its first frame with it before the app loads
// (still.ts) and the app draws every frame after with it (launch-screen.tsx), so one takes over from the other unseen.
import { CREW } from './crew';
import { type Face, PAINT, REST, settingsOf, type Theme } from './faces';
import { drawCloseup, type Shape } from './mascot';
import { WORDMARK } from './wordmark';

/** How far the middle of his face is up from the bottom edge, where the picture is 1024 wide. */
const RISE = 465;
export const GUY_BOX = `-512 -700 1024 ${700 + RISE}`;
export const NAME_BOX = `0 0 ${WORDMARK.width} 200`;
const WORKER = 1.84;

function svgOf(shapes: Shape[]): string {
  const ramps = shapes.map(({ gradient: g }, i) =>
    g
      ? `<linearGradient id="launch-g${i}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${g.y0}" y2="${g.y1}"><stop stop-color="${g.from}"/><stop offset="1" stop-color="${g.to}"/></linearGradient>`
      : '',
  );
  const paths = shapes.map(
    ({ at, d, fill, gradient, opacity = 1, stroke }, i) =>
      `<path d="${d}" fill="${gradient ? `url(#launch-g${i})` : fill}"${opacity === 1 ? '' : ` opacity="${opacity}"`}${at ? ` transform="translate(${at.x} ${at.y})"` : ''}${stroke ? ` stroke="${stroke.colour}" stroke-width="${stroke.width}" stroke-linejoin="round" stroke-linecap="${stroke.round ? 'round' : 'butt'}"` : ''}/>`,
  );
  return `<defs>${ramps.join('')}</defs>${paths.join('')}`;
}

/** Him, with `face` on; `turn` is how far round the light is, from 0 to 1. */
export const guySvg = (theme: Theme, face: Face = REST, blink = 0, turn = 0) =>
  svgOf(drawCloseup(settingsOf(theme, face, blink), turn));

/** The whole picture, each worker in a group of its own to hop in. */
export function sceneSvg(theme: Theme): string {
  const { duty, ink } = PAINT[theme];
  const crew = CREW.map(
    ({ angle, fine, hat, lines, x, y }) =>
      `<g class="launch-worker"><g transform="translate(${x} ${y}) rotate(${angle}) scale(${WORKER})" fill="none" stroke="${ink}" stroke-linecap="round" stroke-width="${(4 / WORKER).toFixed(2)}"><path d="${lines}"/><path d="${fine}" stroke-width="${(2.48 / WORKER).toFixed(2)}" opacity=".75"/><path d="${hat}" fill="${duty}" stroke="none"/></g></g>`,
  );
  return `<g class="launch-him">${guySvg(theme)}</g>${crew.join('')}`;
}

export const nameSvg = (theme: Theme) =>
  `<path d="${WORDMARK.dollar}" fill="${PAINT[theme].dollar}"/><path d="${WORDMARK.duty}" fill="${PAINT[theme].duty}"/>`;
