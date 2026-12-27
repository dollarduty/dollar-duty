// The launch picture's first frame, written into index.html as it is built (build/first-paint.ts). iOS drops its own
// launch image at the page's first paint, before any module has run; without this he would blink out until the app draws
// him again. index.html's inline script shows it only to a signed-in phone he fits, and the app takes it away.
import { PAINT } from './faces';
import { GUY_BOX, NAME_BOX, nameSvg, sceneSvg } from './scene';

const COLOUR = /#[0-9A-Fa-f]{6}\b/g;

/** Every page carries this, so its lines are a tenth of a unit fine: far under a pixel. */
const shorter = (svg: string) =>
  svg.replace(/ d="[^"]+"/g, (d) => d.replace(/-?\d*\.\d\d+/g, (x) => String(Number(Number(x).toFixed(1)))));

/** The drawing once, with a variable for each colour: the two themes are the same lines in other colours. */
function themed(
  draw: (theme: 'light' | 'dark') => string,
  prefix: string,
): { svg: string; light: string; dark: string } {
  const [day, night] = [shorter(draw('light')), shorter(draw('dark'))];
  const nights = night.match(COLOUR) ?? [];
  const vars = new Map<string, { name: string; light: string; dark: string }>();
  let i = 0;
  // An attribute can't hold a variable, so each colour goes over to a style.
  const svg = day.replace(/(fill|stroke|stop-color)="(#[0-9A-Fa-f]{6})"/g, (_all, attribute: string, light: string) => {
    const dark = nights[i++] ?? light;
    const key = light + dark;
    const known = vars.get(key) ?? { name: `--${prefix}${vars.size}`, light, dark };
    vars.set(key, known);
    return `style="${attribute}:var(${known.name})"`;
  });
  const list = (theme: 'light' | 'dark') => [...vars.values()].map((v) => `${v.name}:${v[theme]}`).join(';');
  return { svg, light: list('light'), dark: list('dark') };
}

export function stillHtml(css: string): string {
  const guy = themed(sceneSvg, 'g');
  const name = themed(nameSvg, 'n');
  const colours = (theme: 'light' | 'dark') => `${guy[theme]};${name[theme]};--launch-paper:${PAINT[theme].paper}`;
  // One style attribute each: a line with both a fill and a stroke keeps its fill as it is ("none").
  return (
    `<style>${css}#launch-still{${colours('light')}}:root[data-theme=dark] #launch-still{${colours('dark')}}</style>` +
    `<div class="launch" id="launch-still" aria-hidden="true" hidden><div class="launch-paper"></div>` +
    `<div class="launch-top"><svg class="launch-name" viewBox="${NAME_BOX}">${name.svg}</svg></div>` +
    `<svg class="launch-guy" viewBox="${GUY_BOX}">${guy.svg.replaceAll('launch-g', 'still-g')}</svg></div>`
  );
}
