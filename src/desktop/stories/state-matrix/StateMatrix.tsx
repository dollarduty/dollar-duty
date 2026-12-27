// The state matrix: every control in the desktop's frame, in every state it can be in, side by side, in light and
// dark. Each forced cell is drawn by the app's own rules (force-states.ts); under it are the changes the browser
// computes from rest, named by the look.css role they resolve to. Above each surface, the drift: how many different
// hovers, focus rings, corners, heights and motions one family of controls uses where there should be one. Since the
// state spec (kit.css, State layer) every row should read "one way": a row that doesn't is a control that drifted.
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type ForcedState, FORCED_STATES, forceStates } from './force-states';
import {
  COLUMNS,
  type Column,
  FAMILIES,
  type Family,
  SPECIMENS,
  SURFACES,
  type Specimen,
  type Surface,
} from './specimens';
import './state-matrix.css';

type Scheme = 'light' | 'dark';

interface Look {
  bg: string;
  image: string;
  color: string;
  radius: string;
  height: number;
  outline: string;
  outlineColor: string;
  shadow: string;
  weight: string;
  underline: string;
  transform: string;
  /** The kit's state layer (kit.css), '' where the control doesn't take one. */
  layer: string;
  transition: string;
}

interface Change {
  what: string;
  value: string;
  swatch?: string;
}

const isForced = (c: Column): c is ForcedState => (FORCED_STATES as string[]).includes(c);
const key = (s: Specimen, c: Column) => `${s.id}:${c}`;
const PRIMITIVE = /^--d-[a-z]{1,2}-\d+$/;

function lookOf(el: Element): Look {
  const cs = getComputedStyle(el);
  const outline =
    cs.outlineStyle === 'none' || cs.outlineWidth === '0px' ? 'none' : `${cs.outlineWidth} offset ${cs.outlineOffset}`;
  return {
    bg: cs.backgroundColor,
    image: cs.backgroundImage,
    color: cs.color,
    radius: cs.borderTopLeftRadius,
    height: Math.round(el.getBoundingClientRect().height),
    outline,
    outlineColor: outline === 'none' ? '' : cs.outlineColor,
    shadow: cs.boxShadow,
    weight: cs.fontWeight,
    underline: cs.borderBottomStyle === 'none' ? 'none' : cs.borderBottomColor,
    transform: cs.transform,
    // A registered property always has a value (0%): it is the layer only where the control draws one.
    layer: cs.backgroundImage.includes('gradient') ? cs.getPropertyValue('--d-layer').trim() : '',
    transition: motionOf(cs),
  };
}

/** How a control's highlight moves: whether its background (or its state layer) fades, and for how long. */
function motionOf(cs: CSSStyleDeclaration): string {
  const props = cs.transitionProperty.split(',').map((p) => p.trim());
  const times = cs.transitionDuration.split(',').map((t) => parseFloat(t) * 1000);
  const at = (test: (p: string) => boolean) => props.findIndex(test);
  // The highlight's own property first: the layer, else a fill, else (a tab) the text.
  const found = [
    at((p) => p === '--d-layer'),
    at((p) => p === 'all' || p.startsWith('background')),
    at((p) => p === 'color'),
  ].find((n) => n >= 0);
  const i = found ?? -1;
  const ms = i < 0 ? 0 : (times[i] ?? times[0]);
  if (!ms) return 'snaps';
  return props[i] === '--d-layer' || props[i] === 'color' ? `in at once, out ${ms}ms` : `fades ${ms}ms`;
}

/** Every --d-* role, by the colour it resolves to inside `frame` (so light-dark() picks the frame's side). */
function rolesIn(frame: HTMLElement): Map<string, string[]> {
  const names = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of Array.from(rules)) {
      if (r instanceof CSSStyleRule && r.selectorText.trim() === ':root') {
        for (let i = 0; i < r.style.length; i++) if (r.style[i].startsWith('--d-')) names.add(r.style[i]);
      }
    }
  }
  // A role is a colour when its value, as the frame resolves it, is one; a size or a shadow is left out.
  const scope = getComputedStyle(frame);
  const probe = document.createElement('span');
  frame.append(probe);
  const map = new Map<string, string[]>();
  for (const n of names) {
    const value = scope.getPropertyValue(n).trim();
    if (!value || !CSS.supports('color', value)) continue;
    probe.style.color = value;
    const c = getComputedStyle(probe).color;
    map.set(c, [...(map.get(c) ?? []), n]);
  }
  probe.remove();
  for (const [c, list] of map)
    map.set(
      c,
      list.sort((a, b) => Number(PRIMITIVE.test(a)) - Number(PRIMITIVE.test(b))),
    );
  return map;
}

function colourName(c: string, roles: Map<string, string[]>): string {
  if (/^rgba\(0, 0, 0, 0\)$|transparent/.test(c)) return 'none';
  const names = roles.get(c);
  if (!names) return c.replace(/(\d\.\d{3})\d+/g, '$1');
  const semantic = names.filter((n) => !PRIMITIVE.test(n));
  return (semantic.length ? semantic.slice(0, 2) : names.slice(0, 1)).join(' = ');
}

function changes(rest: Look, now: Look, roles: Map<string, string[]>): Change[] {
  const out: Change[] = [];
  if (now.bg !== rest.bg) out.push({ what: 'fill', value: colourName(now.bg, roles), swatch: now.bg });
  const layered = now.layer !== rest.layer;
  if (layered) out.push({ what: 'layer', value: now.layer });
  if (!layered && !now.layer && now.image !== rest.image)
    out.push({
      what: 'overlay',
      value:
        now.image === 'none'
          ? 'none'
          : /color-mix\([^)]*?(\d+%)/.exec(now.image)?.[1]
            ? `currentColor ${/(\d+%)/.exec(now.image)?.[1]}`
            : 'gradient',
    });
  if (now.color !== rest.color) out.push({ what: 'text', value: colourName(now.color, roles), swatch: now.color });
  if (now.outline !== rest.outline || now.outlineColor !== rest.outlineColor)
    out.push({
      what: 'outline',
      value: now.outline === 'none' ? 'none' : `${now.outline} ${colourName(now.outlineColor, roles)}`,
      swatch: now.outlineColor || undefined,
    });
  if (now.shadow !== rest.shadow)
    out.push({
      what: 'shadow',
      value:
        now.shadow === 'none'
          ? 'none'
          : /inset/.test(now.shadow)
            ? `inset ${/(\d+px) 0px 0px 0px/.exec(now.shadow)?.[1] ?? ''} edge`
            : 'ring',
    });
  if (now.weight !== rest.weight) out.push({ what: 'weight', value: now.weight });
  if (now.underline !== rest.underline)
    out.push({ what: 'underline', value: colourName(now.underline, roles), swatch: now.underline });
  if (now.transform !== rest.transform)
    out.push({
      what: 'moves',
      value: now.transform === 'none' ? 'back' : /matrix\(0\.9/.test(now.transform) ? 'shrinks' : 'nudges',
    });
  return out;
}

/** A state's change, less its text colour: that is compared as where the text ends up (Drift's "Text under the pointer"). */
const signature = (cs: Change[]) => {
  const kept = cs.filter((c) => c.what !== 'text');
  return kept.length ? kept.map((c) => `${c.what} ${c.value}`).join(' + ') : 'no change';
};

interface Measured {
  looks: Map<string, Look>;
  roles: Map<string, string[]>;
}

function Cell({
  spec,
  col,
  setRef,
}: {
  spec: Specimen;
  col: Column;
  setRef: (k: string, el: HTMLDivElement | null) => void;
}) {
  if (!spec.has.includes(col)) return <div className="sm-cell sm-none">—</div>;
  const forced = col !== 'rest';
  return (
    <div className="sm-cell" data-forced={forced || undefined} inert={forced} ref={(el) => setRef(key(spec, col), el)}>
      <div
        className={`sm-on sm-on-${spec.surface} ${spec.surface === 'titlebar' ? 'dd-titlebar' : spec.surface === 'menu' ? 'k-popover' : spec.surface === 'sidebar' ? 'dd-side' : ''}`}
      >
        {spec.render({ disabled: col === 'disabled' })}
      </div>
    </div>
  );
}

function Notes({ spec, col, m }: { spec: Specimen; col: Column; m: Measured | null }) {
  if (!m || !spec.has.includes(col)) return null;
  const rest = m.looks.get(key(spec, 'rest'));
  const now = m.looks.get(key(spec, col));
  if (!rest || !now) return null;
  if (col === 'rest')
    return (
      <ul className="sm-notes">
        <li>{rest.height}px tall</li>
        <li>corner {rest.radius}</li>
        <li>{rest.transition}</li>
      </ul>
    );
  const cs = changes(rest, now, m.roles);
  if (!cs.length) return <p className="sm-missing">No change: this state isn't drawn</p>;
  return (
    <ul className="sm-notes">
      {cs.map((c) => (
        <li key={c.what}>
          {c.swatch && <span className="sm-swatch" style={{ background: c.swatch }} />}
          <b>{c.what}</b> {c.value}
        </li>
      ))}
    </ul>
  );
}

type Dim = 'hover' | 'text' | 'pressed' | 'focus' | 'open' | 'corner' | 'height' | 'motion';

/** What each family's members must agree on. Rows differ in height by container, and a pill and a tab differ in shape and hover by design. */
const CHECKS: Record<Family, Dim[]> = {
  quiet: ['hover', 'text', 'pressed', 'focus', 'open', 'corner', 'height', 'motion'],
  row: ['hover', 'pressed', 'focus', 'corner', 'motion'],
  bordered: ['hover', 'pressed', 'focus', 'corner', 'height', 'motion'],
  toggle: ['focus', 'motion'],
};

const DIM_NAMES: Record<Dim, string> = {
  hover: 'Hover',
  text: 'Text under the pointer',
  pressed: 'Pressed',
  focus: 'Keyboard focus',
  open: 'Open',
  corner: 'Corner',
  height: 'Height',
  motion: 'Motion',
};

/** The ways one surface's controls of a family differ where they should agree, each with the controls that use it. */
function Drift({ surface, m }: { surface: Surface; m: Measured }) {
  const specs = SPECIMENS.filter((s) => s.surface === surface);
  const families = FAMILIES.filter((f) => specs.some((s) => s.family === f.id));
  const look = (s: Specimen, c: Column) => m.looks.get(key(s, c));
  const pick = (dim: Dim, s: Specimen): string | null => {
    const rest = look(s, 'rest');
    if (!rest || !CHECKS[s.family].includes(dim)) return null;
    if (dim === 'corner') return rest.radius;
    if (dim === 'height') return `${rest.height}px`;
    if (dim === 'motion') return rest.transition;
    if (dim === 'text') {
      const now = look(s, 'hover');
      return s.tinted || !now ? null : colourName(now.color, m.roles);
    }
    if (!s.has.includes(dim)) return null;
    const now = look(s, dim);
    return now ? signature(changes(rest, now, m.roles)) : null;
  };
  const rows = (Object.keys(DIM_NAMES) as Dim[]).flatMap((dim) => {
    const ways = families.flatMap((f) => {
      const byWay = new Map<string, string[]>();
      for (const s of specs.filter((x) => x.family === f.id)) {
        const v = pick(dim, s);
        if (v !== null) byWay.set(v, [...(byWay.get(v) ?? []), s.name]);
      }
      return byWay.size ? [{ family: f, byWay }] : [];
    });
    return ways.length ? [{ dim, ways, drift: ways.some((w) => w.byWay.size > 1) }] : [];
  });
  return (
    <table className="sm-drift">
      <tbody>
        {rows.map((r) => (
          <tr key={r.dim} data-drift={r.drift || undefined}>
            <th scope="row">
              {DIM_NAMES[r.dim]}
              <span className="sm-count">
                {r.drift ? `${Math.max(...r.ways.map((w) => w.byWay.size))} ways` : 'one way'}
              </span>
            </th>
            <td>
              {r.ways.map(({ family, byWay }) =>
                [...byWay].map(([way, who]) => (
                  <div key={`${family.id}:${way}`} className="sm-way">
                    {families.length > 1 && <i>{family.name}</i>}
                    <code>{way}</code> <span>{who.join(', ')}</span>
                  </div>
                )),
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Frame({ scheme, tick }: { scheme: Scheme; tick: number }) {
  const frame = useRef<HTMLDivElement>(null);
  const cells = useRef(new Map<string, HTMLDivElement>());
  const [m, setM] = useState<Measured | null>(null);
  const setRef = useCallback((k: string, el: HTMLDivElement | null) => {
    if (el) cells.current.set(k, el);
    else cells.current.delete(k);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is how Measure again (and fonts loading) asks for a fresh reading
  useLayoutEffect(() => {
    forceStates();
    const targets = new Map<string, Element>();
    for (const s of SPECIMENS) {
      for (const c of COLUMNS) {
        const cell = cells.current.get(key(s, c.id));
        const el = cell?.querySelector(s.target ?? 'button, a, [role^="menuitem"]');
        if (!el) continue;
        if (isForced(c.id)) el.classList.add(`sm-${c.id}`);
        targets.set(key(s, c.id), el);
      }
    }
    const raf = requestAnimationFrame(() => {
      // biome-ignore lint/style/noNonNullAssertion: mounted
      const roles = rolesIn(frame.current!);
      setM({ roles, looks: new Map([...targets].map(([k, el]) => [k, lookOf(el)])) });
    });
    return () => cancelAnimationFrame(raf);
  }, [tick]);

  return (
    <section className="sm-frame" data-scheme={scheme} ref={frame} aria-label={scheme === 'light' ? 'Light' : 'Dark'}>
      <h2 className="sm-frame-tag">{scheme === 'light' ? 'Light' : 'Dark'}</h2>
      {SURFACES.map((surf) => (
        <div key={surf.id} className="sm-surface">
          <h3>{surf.name}</h3>
          {m && <Drift surface={surf.id} m={m} />}
          <table className="sm-grid" aria-label={`${surf.name} states`}>
            <thead>
              <tr className="sm-head">
                <th scope="col" className="sm-name">
                  Control
                </th>
                {COLUMNS.map((c) => (
                  <th scope="col" key={c.id} title={c.note}>
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SPECIMENS.filter((s) => s.surface === surf.id).map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="sm-name">
                    <b>{s.name}</b>
                    <span>{s.source}</span>
                  </th>
                  {COLUMNS.map((c) => (
                    <td key={c.id}>
                      <Cell spec={s} col={c.id} setRef={setRef} />
                      <Notes spec={s} col={c.id} m={m} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

export function StateMatrix(): ReactNode {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    void document.fonts?.ready.then(() => setTick((t) => t + 1));
  }, []);
  return (
    <div className="sm-root">
      <header className="sm-top">
        <div>
          <h1>State matrix</h1>
          <p>
            Every control in the frame, in every state, drawn by the app's own CSS. A forced cell is the real rule with
            its state written as a class; the notes are what the browser computes against Rest. A highlighted row in a
            surface's summary is a place one family of its controls disagrees.
          </p>
        </div>
        <div className="sm-tools">
          <button type="button" className="k-btn k-btn-normal" onClick={() => setTick((t) => t + 1)}>
            Measure again
          </button>
        </div>
      </header>
      <Frame scheme="light" tick={tick} />
      <Frame scheme="dark" tick={tick} />
    </div>
  );
}
