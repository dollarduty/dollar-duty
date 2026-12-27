// The landing page, the first screen with no budget open. One responsive component: Desktop, Laptop and Phone show it in
// the toolbar's viewport; Side by side shows the desktop, tablet and phone layouts at once. Its pictures come from
// `npm run landing`. Appearance, Contrast and Direction in the toolbar apply to every story.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import places from '../../assets/landing/purchase/purchase.json';
import reportPlaces from '../../assets/landing/reports/reports.json';
import { WORKFLOWS } from './film';
import { MONEY } from './headline';
import { Landing, type LandingProps } from './landing';
import { SETUP_PROMPT } from './setup-prompt';
import './frames.css';

const meta = {
  title: 'Screens/Landing',
  component: Landing,
  args: { onOpen: () => {}, onReconnect: () => {}, demoHref: '?demo' },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<LandingProps>;
export default meta;
type Story = StoryObj<LandingProps>;

export const Desktop: Story = { globals: { viewport: { value: 'desktop', isRotated: false } } };

export const Laptop: Story = { globals: { viewport: { value: 'laptop', isRotated: false } } };

export const Phone: Story = { globals: { viewport: { value: 'iphone15', isRotated: false } } };

/** The bar has no Get started; the theme switch keeps its right edge at every width, and the menu has no second copy of it. */
export const NavTheme: Story = {
  args: { onToggleTheme: () => {} },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const header = page.querySelector('.landing-nav') as HTMLElement;
    const inner = header.querySelector('.landing-nav-in') as HTMLElement;
    for (const width of [320, 375, 640, 900, 1440]) {
      page.style.width = `${width}px`;
      const sw = header.querySelector<HTMLElement>('.landing-theme');
      if (!sw) throw new Error(`${width}: no theme switch in the bar`);
      const right = inner.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(inner).paddingRight);
      const at = sw.getBoundingClientRect();
      await expect(getComputedStyle(sw).display, `${width}`).toBe('grid');
      await expect(at.width, `${width}`).toBeGreaterThan(0);
      await expect(Math.abs(at.right - right), `${width}: right edge`).toBeLessThan(1);
      await expect(header.querySelector('.landing-nav-cta'), `${width}`).toBeNull();
      await expect(header.textContent, `${width}`).not.toMatch(/Get started/);
    }
    page.style.width = '';
    const burger = header.querySelector<HTMLButtonElement>('.landing-burger');
    if (!burger) throw new Error('no menu button');
    await userEvent.click(burger);
    await waitFor(() => expect(header.querySelector('.landing-menu')).not.toBeNull());
    await expect(header.querySelector('.landing-menu-theme')).toBeNull();
  },
};

/** The headline reads as one plain sentence, and the hat on its o covers neither letter beside it. */
export const Hat: Story = {
  globals: { viewport: { value: 'iphone15', isRotated: false } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { level: 1, name: 'Every dollar has a job.' })).toBeVisible();
    const o = canvasElement.querySelector('.landing-job-o') as HTMLElement;
    const hat = o.querySelector('img') as HTMLImageElement;
    await waitFor(() => expect(hat.complete && hat.naturalWidth > 0 && hat.getAnimations().every((a) => a.playState === 'finished')).toBe(true));
    const [head, worn] = [o.getBoundingClientRect(), hat.getBoundingClientRect()];
    await expect(worn.left).toBeGreaterThanOrEqual(head.left - 1);
    await expect(worn.right).toBeLessThanOrEqual(head.right + 1);
    await expect(worn.width).toBeGreaterThan(head.width / 2);
  },
};

/** "Dollar" becomes other money without moving the page: the headline is as tall with every word, at any width. */
export const MoneyWord: Story = {
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const h1 = within(canvasElement).getByRole('heading', { level: 1, name: 'Every dollar has a job.' });
    // A copy, so the words can be tried without waiting for each to come round.
    const copy = h1.cloneNode(true) as HTMLElement;
    h1.after(copy);
    const word = copy.querySelector('.landing-money') as HTMLElement;
    for (const width of [320, 390, 480, 540, 600, 640, 680, 720, 760, 800, 1024]) {
      page.style.width = `${width}px`;
      const tall = MONEY.map((m) => {
        word.textContent = m;
        return copy.offsetHeight;
      });
      await expect(new Set(tall).size, `${width}: ${tall}`).toBe(1);
      await expect(copy.scrollWidth, `${width}`).toBeLessThanOrEqual(copy.clientWidth);
    }
    copy.remove();
    page.style.width = '';
  },
};

/** The window drawn round the desktop's picture has a Mac's buttons: red, yellow, green from the left, in either direction. */
export const MacWindow: Story = {
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const hue = (dot: Element) => {
      const [r, g, b] = (getComputedStyle(dot).backgroundColor.match(/\d+/g) ?? []).map(Number);
      return r > 200 && g < 120 && b < 120 ? 'red' : r > 200 && g > 150 && b < 120 ? 'yellow' : g > 150 && r < 100 && b < 120 ? 'green' : `${r} ${g} ${b}`;
    };
    for (const dir of ['ltr', 'rtl']) {
      page.dir = dir;
      for (const bar of page.querySelectorAll('.landing-win-bar')) {
        const dots = [...bar.children].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        await expect(dots.map(hue), dir).toEqual(['red', 'yellow', 'green']);
      }
    }
  },
};

/** The agent looking over the app's picture stays on its top edge and inside its sides, clear of the words, at any width and in either direction. */
export const PeekStaysOnTheEdge: Story = {
  name: 'Agent on the edge',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const box = (selector: string) => (page.querySelector(selector) as HTMLElement).getBoundingClientRect();
    for (const dir of ['ltr', 'rtl']) {
      page.dir = dir;
      for (const width of [320, 390, 639, 640, 899, 900, 1024, 1280, 1920, 2560]) {
        page.style.width = `${width}px`;
        const at = `${dir} ${width}`;
        const picture = [...page.querySelectorAll('.landing-hero-pair .landing-shot')].map((s) => s.getBoundingClientRect()).find((r) => r.width > 0) as DOMRect;
        const peek = box('.landing-peek');
        // His fingers reach over the edge, and nothing else does.
        await expect(peek.bottom - picture.top, at).toBeGreaterThan(2);
        await expect(peek.bottom - picture.top, at).toBeLessThan(8);
        await expect(peek.left, at).toBeGreaterThan(picture.left);
        await expect(peek.right, at).toBeLessThan(picture.right);
        for (const words of ['.landing-actions']) {
          const w = box(words);
          const apart = w.width === 0 || w.bottom <= peek.top || w.right <= peek.left || w.left >= peek.right;
          await expect(apart, `${at} ${words}`).toBe(true);
        }
      }
    }
    page.style.width = '';
    page.removeAttribute('dir');
  },
};

/** The hero is darker in dark than in light, but not the page's own black; the agent on the edge is filled with it in both, so he never shows as a patch. */
export const HeroInBothThemes: Story = {
  name: 'Hero, both themes',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const was = root.dataset.theme;
    const look = (selector: string) => getComputedStyle(canvasElement.querySelector(selector) as HTMLElement);
    const light = (colour: string) => (colour.match(/\d+/g) ?? []).slice(0, 3).reduce((sum, n) => sum + Number(n), 0);
    const seen: Record<string, number> = {};
    for (const theme of ['light', 'dark']) {
      root.dataset.theme = theme;
      const hero = look('.landing-hero').backgroundColor;
      await expect(look('.landing-peek-body').fill, theme).toBe(hero);
      await expect(hero, theme).not.toBe(look('.landing').backgroundColor);
      seen[theme] = light(hero);
    }
    await expect(seen.dark).toBeLessThan(seen.light as number);
    if (was) root.dataset.theme = was;
    else delete root.dataset.theme;
  },
};

/** The bar is glass over the hero and past it, and its colours fade from the one to the other and back. */
export const BarOverTheHero: Story = {
  name: 'Top bar, over the hero and past it',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const find = (selector: string) => canvasElement.querySelector(selector) as HTMLElement;
    const bar = find('.landing-nav');
    const fill = () => getComputedStyle(bar).backgroundColor;
    const seeThrough = () => /\/ 0?\.\d+\)$/.test(fill());
    const view = canvasElement.ownerDocument.defaultView as Window;
    // Something of the hero is behind the glass before anything is scrolled.
    await expect(find('.landing-hero').getBoundingClientRect().top).toBeLessThanOrEqual(bar.getBoundingClientRect().top);
    await expect(seeThrough()).toBe(true);
    const hero = fill();
    const words = getComputedStyle(bar).color;
    const faded: string[] = [];
    bar.addEventListener('transitionrun', (e) => faded.push(e.propertyName));
    const past = find('.landing-hero').getBoundingClientRect().bottom + view.scrollY;
    view.scrollTo(0, past + 20);
    await waitFor(() => expect(faded).toEqual(expect.arrayContaining(['background-color', '--landing-text'])));
    await waitFor(() => expect(bar.getAnimations()).toHaveLength(0));
    await expect(fill()).not.toBe(hero);
    await expect(getComputedStyle(bar).color).not.toBe(words);
    // The small label takes the full text colour: what passes behind the glass can be dark.
    await expect(getComputedStyle(find('.landing-beta')).color).toBe(getComputedStyle(bar).color);
    await expect(seeThrough()).toBe(true);
    view.scrollTo(0, 0);
    await waitFor(() => expect(fill()).toBe(hero));
  },
};

/** The AI assistants link goes to "I have an AI assistant", its heading clear of the bar at the top. */
export const AssistantsLink: Story = {
  name: 'AI assistants link',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('.landing-nav') as HTMLElement;
    const link = within(bar).getByRole('link', { name: 'AI assistants' });
    const heading = within(canvasElement).getByRole('heading', { name: 'Start with the budget you have' });
    await expect(link.getAttribute('href')).toBe(`#${heading.id}`);
    // Following a link would take the test's own frame away, so the browser's part, the scroll, is done here.
    link.addEventListener('click', (e) => e.preventDefault(), { once: true });
    await userEvent.click(link);
    heading.scrollIntoView();
    await waitFor(() => expect(heading.getBoundingClientRect().top).toBeLessThan(200));
    await expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(bar.getBoundingClientRect().bottom);
    await expect(within(canvasElement).getByRole('button', { name: 'an AI assistant' })).toHaveAttribute('aria-pressed', 'true');
  },
};

/** The hat rests on the o of "job": on it, not over it or into it, however big the headline and whatever its font. */
export const HatOnTheO: Story = {
  name: 'Hat on the o',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const title = canvasElement.querySelector('h1') as HTMLElement;
    const o = canvasElement.querySelector('.landing-job-o') as HTMLElement;
    const hat = o.querySelector('img') as HTMLImageElement;
    const probe = document.createElement('span');
    probe.style.display = 'inline-block';
    await hat.decode();
    // Where it lies, without its tilt and its fall.
    hat.style.cssText = 'rotate: none; animation: none';
    for (const font of ['', 'Georgia', 'Verdana'])
      for (const width of ['320px', '390px', '560px', '768px', '']) {
        page.style.width = width;
        title.style.fontFamily = font;
        o.append(probe);
        const baseline = probe.getBoundingClientRect().bottom;
        probe.remove();
        const look = getComputedStyle(title);
        const pen = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
        pen.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
        const top = baseline - pen.measureText('o').actualBoundingBoxAscent;
        const box = hat.getBoundingClientRect();
        // The brim slopes: over the o its underside is 25 of the drawing's 218 above the drawing's foot (hat.svg).
        const into = (box.bottom - (box.height * 25) / 218 - top) / Number.parseFloat(look.fontSize);
        await expect(into, `${font} at ${width}: how far into the o, in em`).toBeGreaterThanOrEqual(0);
        await expect(into, `${font} at ${width}: how far into the o, in em`).toBeLessThan(0.06);
      }
    page.style.width = '';
    title.style.fontFamily = '';
    hat.style.cssText = '';
  },
};

/** The demo has one button in the hero, beside the one that opens a budget, on a phone and a desktop. */
export const OneDemoButton: Story = {
  name: 'One demo button',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const hero = canvasElement.querySelector('.landing-hero') as HTMLElement;
    for (const width of ['390px', '700px', '']) {
      page.style.width = width;
      const demo = within(hero).getByRole('link', { name: 'Try the demo' });
      await expect(demo).toBeVisible();
      const open = within(hero).getByRole('button', { name: 'Open or create a budget' });
      await expect(demo.parentElement).toBe(open.parentElement);
      await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
    }
    page.style.width = '';
  },
};

/** The setup prompt for an AI assistant: one button, on a phone too. */
export const SetupPrompt: Story = {
  name: 'Setup prompt',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'an AI assistant' }));
    const start = within(canvasElement.querySelector('.landing-begin') as HTMLElement);
    const copied: string[] = [];
    const real = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async (text) => void copied.push(text);
    const button = start.getByRole('button', { name: 'Copy setup prompt' });
    const place = () => (({ x, y, width, height }) => ({ x, y, width, height }))(button.getBoundingClientRect());
    button.scrollIntoView({ block: 'center' });
    const before = place();
    try {
      await userEvent.click(button);
      await expect(await start.findByRole('button', { name: 'Copied to clipboard' })).toBeVisible();
      await expect(place(), 'it neither moves nor changes size').toEqual(before);
      await expect(copied).toEqual([SETUP_PROMPT]);
    } finally {
      navigator.clipboard.writeText = real;
    }
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    page.style.width = '390px';
    await expect(start.getByRole('button', { name: /setup prompt|^Copied/ })).toBeVisible();
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
    page.style.width = '';
  },
};

/** The hero offers the setup prompt in a line under its two buttons: it copies, says so, and moves nothing above it. */
export const HeroPrompt: Story = {
  name: 'Setup prompt in the hero',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const hero = within(canvasElement.querySelector('.landing-hero') as HTMLElement);
    const copied: string[] = [];
    const real = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async (text) => void copied.push(text);
    try {
      const button = hero.getByRole('button', { name: 'Copy setup prompt' });
      const demo = hero.getByRole('link', { name: 'Try the demo' });
      for (const width of ['320px', '390px', '']) {
        page.style.width = width;
        await expect(button.getBoundingClientRect().top, width).toBeGreaterThan(demo.getBoundingClientRect().bottom);
        await expect(button.getBoundingClientRect().height, width).toBeGreaterThanOrEqual(44);
        await expect(page.scrollWidth, width).toBeLessThanOrEqual(page.clientWidth);
      }
      const tall = button.closest('p')?.getBoundingClientRect().height;
      await userEvent.click(button);
      await expect(await hero.findByRole('button', { name: 'Copied to clipboard' })).toBeVisible();
      await expect(button.closest('p')?.getBoundingClientRect().height).toBe(tall);
      await expect(copied).toEqual([SETUP_PROMPT]);
    } finally {
      navigator.clipboard.writeText = real;
      page.style.width = '';
    }
  },
};

/** On a desktop the app's picture follows the words closely: the agent looking over its top fits between, with little to spare. */
export const HeroGap: Story = {
  name: 'Picture close under the hero’s words',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const box = (s: string) => (canvasElement.querySelector(s) as HTMLElement).getBoundingClientRect();
    const top = box('.landing-shot-desktop').top;
    const gap = top - box('.landing-hero-words').bottom;
    const agent = top - box('.landing-peek').top;
    await expect(gap).toBeGreaterThanOrEqual(agent);
    await expect(gap).toBeLessThan(agent * 1.5);
  },
};

/** With a mouse, the hero's picture opens the demo, the phone over its corner too; a keyboard and a screen reader meet only the button. */
export const PictureToDemo: Story = {
  name: 'Picture opens the demo',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const hero = canvasElement.querySelector('.landing-hero') as HTMLElement;
    const demo = within(hero).getByRole('link', { name: 'Try the demo' });
    for (const s of ['.landing-shot-desktop', '.landing-shot-phone']) {
      const shot = hero.querySelector(s) as HTMLElement;
      shot.scrollIntoView({ block: 'center' });
      const { x, y, width, height } = shot.getBoundingClientRect();
      const link = canvasElement.ownerDocument.elementFromPoint(x + width / 2, y + height / 2)?.closest('a');
      await expect(link, s).not.toBeNull();
      await expect(link?.getAttribute('href'), s).toBe(demo.getAttribute('href'));
      await expect(link?.tabIndex, s).toBe(-1);
    }
  },
};

/** In dark, every other app's icon steps back alike; ours, which has a dark one, and all of them in light are as made. */
export const IconsInDark: Story = {
  name: 'Icons in dark',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const was = root.dataset.theme;
    const looks = (ours: boolean) => {
      const icons = [...canvasElement.querySelectorAll('.landing-stop-pic img, .landing-have img, .landing-from-badge')].filter((i) => i.classList.contains('brand-icon') === ours);
      return new Set(icons.map((i) => getComputedStyle(i).filter));
    };
    root.dataset.theme = 'light';
    await expect([...looks(false), ...looks(true)]).toEqual(['none', 'none']);
    root.dataset.theme = 'dark';
    await expect(looks(true)).toEqual(new Set(['none']));
    const [dim, ...others] = looks(false);
    await expect(others).toEqual([]);
    await expect(Number(/^brightness\(([\d.]+)\)$/.exec(dim)?.[1])).toBeLessThan(1);
    if (was) root.dataset.theme = was;
    else delete root.dataset.theme;
  },
};

/** The desktop's reports come round by themselves once in view, the pointer resting on the tab of the one shown. Pause holds one; a name goes to it. */
export const ReportsTour: Story = {
  name: 'Reports, one after another',
  globals: { viewport: { value: 'desktop', isRotated: false }, motion: 'full' },
  play: async ({ canvasElement }) => {
    const tour = canvasElement.querySelector('.landing-reports') as HTMLElement;
    const c = within(tour);
    const shown = () => [...tour.querySelectorAll<HTMLElement>('.landing-report')].filter((r) => getComputedStyle(r).visibility === 'visible').map((r) => r.dataset.report);
    await expect(shown()).toEqual(['spending']);
    tour.querySelector('.landing-reports-window')?.scrollIntoView({ block: 'center' });
    await waitFor(() => expect(shown()).toEqual(['trends']), { timeout: 8000 });
    await expect(c.getByRole('button', { name: 'Spending Trends' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(c.getByRole('button', { name: 'Pause' }));
    await userEvent.click(c.getByRole('button', { name: 'Net Worth' }));
    // The report before stays until this one's film has loaded and begun, which takes longer on a busy machine.
    await waitFor(() => expect(shown()).toEqual(['net-worth']), { timeout: 8000 });
    await expect(c.getByRole('img', { name: /Net Worth report/ })).toBeVisible();
    await wait(5000);
    await expect(shown()).toEqual(['net-worth']);
    // Its tab is some way along the window (reports.json); the pointer has gone there.
    const [w, p] = ['.landing-reports-window', '.landing-reports-pointer'].map((s) => (tour.querySelector(s) as HTMLElement).getBoundingClientRect());
    await expect((p.left - w.left) / w.width).toBeCloseTo(reportPlaces.tabs['net-worth'][0] / reportPlaces.w, 2);
  },
};

/** Dollar Duty's icon is one more app icon: the same size and corners as the ones beside it in the picks. */
export const IconsAlike: Story = {
  name: 'Icons alike',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const looks = (selector: string) => {
      const shown = [...canvasElement.querySelectorAll<HTMLElement>(selector)].filter((i) => i.getBoundingClientRect().width > 0);
      return shown.map((i) => `${i.getBoundingClientRect().width}x${i.getBoundingClientRect().height} ${getComputedStyle(i).borderRadius}`);
    };
    const picks = looks('.landing-have img');
    await expect(picks.length).toBeGreaterThan(4);
    await expect(new Set(picks).size).toBe(1);
  },
};

/** Every arrow's tip is level with its dotted line, and neither end runs into an icon. */
export const ArrowsAreLevel: Story = {
  globals: { viewport: { value: 'iphone15', isRotated: false } },
  play: async ({ canvasElement }) => {
    const ways = [...canvasElement.querySelectorAll('.landing-way')];
    await expect(ways.length).toBeGreaterThan(0);
    const middle = (e: Element) => (e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2;
    for (const way of ways) {
      const line = way.querySelector('i') as HTMLElement;
      const tips = [...way.querySelectorAll('svg')];
      await expect(tips.length).toBeGreaterThan(0);
      for (const tip of tips) await expect(Math.abs(middle(tip) - middle(line))).toBeLessThan(0.5);
      await expect(line.getBoundingClientRect().width).toBeGreaterThan(0);
      const pics = [...(way.parentElement as HTMLElement).querySelectorAll('.landing-stop-pic')].map((pic) => pic.getBoundingClientRect());
      const box = way.getBoundingClientRect();
      for (const pic of pics) await expect(box.right <= pic.left || box.left >= pic.right).toBe(true);
    }
  },
};

/** The two rows look like one kind: the same heading, no card, picture and words changing sides, and more room between two rows than inside one. */
export const RowsAlike: Story = {
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const rows = [...canvasElement.querySelectorAll('.landing-rows > .landing-row')];
    await expect(rows.length).toBe(2);
    const look = (r: Element) => {
      const h = getComputedStyle(r.querySelector('h2') as Element);
      const box = getComputedStyle(r);
      return [h.fontSize, h.fontWeight, box.backgroundColor, box.borderTopWidth].join(' ');
    };
    await expect(new Set(rows.map(look)).size).toBe(1);
    const wordsFirst = rows.map((r) => {
      const words = r.querySelector('.landing-row-text') as Element;
      const picture = [...r.children].find((c) => c !== words) as Element;
      return words.getBoundingClientRect().left < picture.getBoundingClientRect().left;
    });
    await expect(wordsFirst).toEqual([false, true]);
    const inside = Number.parseFloat(getComputedStyle(rows[0]).columnGap);
    for (const [i, r] of rows.slice(1).entries()) await expect(r.getBoundingClientRect().top - rows[i].getBoundingClientRect().bottom).toBeGreaterThan(inside);
  },
};

/** On a phone, "Keep the numbers you know" shows the part of the screen it talks about, and a pick moves nothing below it. */
export const NumbersCropped: Story = {
  globals: { viewport: { value: 'iphone15', isRotated: false } },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('heading', { name: 'Keep the numbers you know' }).closest('.landing-row') as HTMLElement;
    const shown = async () => {
      const pics = [...row.querySelectorAll('figure img')].filter((i) => i.getBoundingClientRect().width > 0);
      await expect(pics).toHaveLength(1);
      const { width, height } = pics[0].getBoundingClientRect();
      await expect(height).toBeLessThan(width);
      return row.getBoundingClientRect().height;
    };
    const ynab4 = await shown();
    for (const name of ['nYNAB', 'Actual Budget']) {
      await userEvent.click(within(row).getByRole('button', { name }));
      await expect(await shown()).toBeCloseTo(ynab4, 0);
    }
  },
};

const flows = (canvasElement: HTMLElement) => {
  const section = canvasElement.querySelector('.landing-flows') as HTMLElement;
  const row = section.querySelector('.landing-flows-row') as HTMLElement;
  const chosen = () => section.querySelector('.landing-flow[data-on]') as HTMLElement;
  return {
    row,
    chosen,
    button: (name: string) => within(section).getByRole('button', { name }),
    title: () => chosen().querySelector('h3')?.textContent,
    frame: () => chosen().querySelector<HTMLElement>('.landing-film-frame[data-on]')?.dataset.frame,
    pressed: () => section.querySelector('.landing-have [aria-pressed="true"]')?.textContent,
    /** How far the chosen card's middle is from the row's, in px. */
    off: () => {
      const [c, r] = [chosen().getBoundingClientRect(), row.getBoundingClientRect()];
      return Math.abs(c.left + c.width / 2 - r.left - r.width / 2);
    },
  };
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The purchase plays once it is in view, counts down as it saves, then plays again: the row stays on it. Pause holds it. */
export const WorkflowLoops: Story = {
  name: 'Workflow, over and over',
  globals: { viewport: { value: 'iphone15', isRotated: false }, motion: 'full' },
  play: async ({ canvasElement }) => {
    const f = flows(canvasElement);
    // Out of view, it waits at its start.
    await wait(1500);
    await expect(f.frame()).toBe('typed-0');
    const seen: (string | undefined)[] = [];
    const watch = new MutationObserver(() => {
      if (seen.at(-1) !== f.frame()) seen.push(f.frame());
    });
    watch.observe(f.row, { subtree: true, attributes: true, attributeFilter: ['data-on'] });
    const at = f.row.scrollLeft;
    f.row.scrollIntoView({ block: 'center' });
    const pill = () => f.chosen().querySelector('.landing-film-pill')?.textContent;
    await waitFor(() => expect(pill()).toBe(`$${places.pill.from.toFixed(2)}`), { timeout: 6000 });
    await waitFor(() => expect(pill()).toBe(`$${places.pill.to.toFixed(2)}`), { timeout: 3000 });
    await waitFor(() => expect(f.frame()).toBe('typed-1'), { timeout: 8000 });
    watch.disconnect();
    await expect(seen).toEqual(['typed-1', 'typed-2', 'typed-3', 'typed-4', 'filled', 'after', 'typed-0', 'typed-1']);
    await expect(f.pressed()).toBe('Add a purchase');
    await expect(f.row.scrollLeft).toBe(at);
    await userEvent.click(f.button('Pause'));
    const held = f.frame();
    await wait(1500);
    await expect(f.frame()).toBe(held);
    await userEvent.click(f.button('Play'));
    await waitFor(() => expect(f.frame()).not.toBe(held), { timeout: 2000 });
  },
};

/** Every film on a phone shows the phone's outline: it stands out from the card in both themes, and both its sides stay in the card however near the camera is. */
export const WorkflowPhoneOutline: Story = {
  name: 'Workflow, phone outline',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const was = root.dataset.theme;
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    /** The luminance of `colours`, each painted over the one before. */
    const light = (...colours: string[]) => {
      for (const c of colours) {
        pen.fillStyle = c;
        pen.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const phones = WORKFLOWS.filter((w) => w.device === 'phone');
    await expect(phones.length).toBeGreaterThan(1);
    try {
      for (const w of phones) {
        const card = canvasElement.querySelectorAll('.landing-film')[WORKFLOWS.indexOf(w)] as HTMLElement;
        const phone = card.querySelector('.landing-film-device') as HTMLElement;
        for (const theme of ['light', 'dark']) {
          root.dataset.theme = theme;
          const behind = getComputedStyle(card).backgroundColor;
          const { backgroundColor, boxShadow } = getComputedStyle(phone);
          const ring = boxShadow === 'none' ? behind : boxShadow.replace(/\) .*/, ')');
          const edge = Math.max(contrast(light(behind, backgroundColor), light(behind)), contrast(light(behind, ring), light(behind)));
          await expect(edge, `${w.id}, ${theme}`).toBeGreaterThan(1.5);
        }
        phone.style.transition = 'none';
        for (const width of ['', '390px', '320px']) {
          page.style.width = width;
          for (const { look } of w.beats) {
            phone.style.setProperty('--close', String(look[2]));
            const [p, c] = [phone.getBoundingClientRect(), card.getBoundingClientRect()];
            const what = `${w.id} at ${width || 'full width'}, ${look[2]} close`;
            await expect(p.left - c.left, what).toBeGreaterThan(2);
            await expect(c.right - p.right, what).toBeGreaterThan(2);
          }
        }
      }
    } finally {
      page.style.width = '';
      if (was) root.dataset.theme = was;
      else delete root.dataset.theme;
    }
  },
};

/** A name, an arrow or a scroll by hand picks a workflow, in either direction; the row comes to rest on it and it alone plays. */
export const WorkflowPicked: Story = {
  name: 'Workflow, picked',
  globals: { viewport: { value: 'desktop', isRotated: false }, motion: 'full' },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const f = flows(canvasElement);
    f.row.scrollIntoView({ block: 'center' });
    for (const dir of ['ltr', 'rtl']) {
      page.dir = dir;
      const rests = async (name: string) => {
        await waitFor(() => expect(f.off(), `${dir} ${name}`).toBeLessThan(2), { timeout: 3000 });
        await wait(300);
        await expect(f.pressed(), dir).toBe(name);
      };
      await userEvent.click(f.button('Add a purchase'));
      await rests('Add a purchase');
      await expect(f.button('Previous')).toBeDisabled();
      await userEvent.click(f.button('Next'));
      await rests('Cover overspending');
      await userEvent.click(f.button('Plan ahead'));
      await rests('Plan ahead');
      await expect(f.button('Next')).toBeDisabled();
      await userEvent.click(f.button('Previous'));
      await rests('Set a target');
      await waitFor(() => expect(f.frame()).toBe('target-1'), { timeout: 4000 });
      for (const other of f.row.querySelectorAll('.landing-flow:not([data-on]) .landing-film-frame[data-on]')) await expect((other as HTMLElement).dataset.frame).toMatch(/-0$/);
      const step = f.row.children[1].getBoundingClientRect().left - f.row.children[2].getBoundingClientRect().left;
      f.row.scrollBy({ left: step, behavior: 'smooth' });
      await waitFor(() => expect(f.pressed(), dir).toBe('Cover overspending'), { timeout: 3000 });
      await rests('Cover overspending');
    }
    page.removeAttribute('dir');
  },
};

/** With less motion asked for, each waits on its end until Play is pressed. */
export const WorkflowStill: Story = {
  name: 'Workflow, reduced motion',
  globals: { viewport: { value: 'iphone15', isRotated: false }, motion: 'reduce' },
  play: async ({ canvasElement }) => {
    const f = flows(canvasElement);
    f.row.scrollIntoView({ block: 'center' });
    await wait(4500);
    await expect(f.frame()).toBe('after');
    await expect(f.chosen().querySelector('.landing-film-pill')).toHaveTextContent(`$${places.pill.to.toFixed(2)}`);
    // The counting figure lies on the picture's own, no larger, though the screen is smaller than the app's.
    const [pill, screen] = ['.landing-film-pill', '.landing-film-screen'].map((c) => (f.chosen().querySelector(c) as HTMLElement).getBoundingClientRect());
    await expect(pill.height / screen.height).toBeCloseTo(places.pill.height / 844, 3);
    await expect(pill.width / screen.width).toBeCloseTo(places.pill.width / 390, 2);
    await userEvent.click(f.button('Next'));
    await waitFor(() => expect(f.frame()).toBe('cover-4'));
    await userEvent.click(f.button('Play'));
    await waitFor(() => expect(f.frame()).toBe('cover-0'), { timeout: 5000 });
  },
};

/** Each start shows its own screen, whole and inside the page, and picking one moves nothing below it on a desktop. */
export const StartsShown: Story = {
  name: 'Starts',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector('.landing') as HTMLElement;
    const section = canvasElement.querySelector('.landing-from') as HTMLElement;
    for (const width of ['', '390px', '320px']) {
      page.style.width = width;
      const heights = new Set<number>();
      for (const button of section.querySelectorAll<HTMLElement>('.landing-have button')) {
        await userEvent.click(button);
        const what = `${button.textContent} at ${width || 'full width'}`;
        const shown = section.querySelector('.landing-from-screen, .landing-from-chat') as HTMLElement;
        await expect(section.querySelector('.landing-from-words li'), what).toBeVisible();
        // A phone shows no desktop screen, nor the badge that sits on one; the assistant's chat stays.
        if (width && shown.matches('.landing-from-screen')) {
          await expect(shown.checkVisibility(), what).toBe(false);
          await expect(section.querySelector('.landing-from-badge')?.checkVisibility(), what).toBe(false);
          continue;
        }
        await waitFor(() => expect(section.querySelector('.landing-begin')?.getAnimations({ subtree: true })).toHaveLength(0));
        const [box, edge] = [shown.getBoundingClientRect(), section.getBoundingClientRect()];
        await expect(box.width, what).toBeGreaterThan(200);
        await expect(box.left >= edge.left && box.right <= edge.right, what).toBe(true);
        await expect(section.scrollWidth, what).toBeLessThanOrEqual(section.clientWidth);
        heights.add(Math.round(edge.height));
      }
      if (!width) await expect(heights.size).toBe(1);
    }
    page.style.width = '';
  },
};

/** The page's filled and soft buttons are one kind: the same pill, wherever they are, and the soft one has no outline. */
export const ButtonsAlike: Story = {
  name: 'Buttons alike',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'an AI assistant' }));
    const shown = [...canvasElement.querySelectorAll<HTMLElement>('.landing-btn')].filter((b) => b.getBoundingClientRect().width > 0);
    await expect(shown.filter((b) => b.matches('.landing-btn-soft')).length).toBeGreaterThan(1);
    for (const b of shown) {
      const look = getComputedStyle(b);
      await expect(Number.parseFloat(look.borderTopLeftRadius), b.textContent ?? '').toBeGreaterThanOrEqual(b.offsetHeight / 2);
      await expect(look.borderTopWidth, b.textContent ?? '').toBe('0px');
      await expect(look.backgroundColor, b.textContent ?? '').not.toBe('rgba(0, 0, 0, 0)');
    }
  },
};

/** The app is only ever shown on the hero's navy, and the page ends on it, in both themes. */
export const AppOnNavy: Story = {
  name: 'App on navy',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const root = canvasElement.ownerDocument.documentElement;
    const was = root.dataset.theme;
    const fill = (e: Element) => getComputedStyle(e).backgroundColor;
    try {
      for (const theme of ['light', 'dark']) {
        root.dataset.theme = theme;
        const navy = fill(canvasElement.querySelector('.landing-hero') as Element);
        await expect(fill(canvasElement.querySelector('.landing') as Element), theme).not.toBe(navy);
        for (const s of canvasElement.querySelectorAll('.landing-shot, .landing-film-device, .landing-from-screen, .landing-reports-window')) {
          await expect(fill(s.closest('.landing-stage, .landing-hero') as Element), `${theme} ${s.className}`).toBe(navy);
        }
        for (const end of ['.landing-close', '.landing-foot']) await expect(fill(canvasElement.querySelector(end) as Element), `${theme} ${end}`).toBe(navy);
      }
    } finally {
      if (was) root.dataset.theme = was;
      else delete root.dataset.theme;
    }
  },
};

/** At the page's end the bar takes the navy back, as over the hero. */
export const BarOverTheEnd: Story = {
  name: 'Bar over the end',
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('.landing-nav') as HTMLElement;
    const at = (selector: string) => canvasElement.querySelector(selector)?.scrollIntoView({ block: 'start' });
    canvasElement.style.paddingBlockEnd = '100vh';
    try {
      at('.landing-faq');
      await waitFor(() => expect(bar.dataset.overHero).toBeUndefined());
      for (const end of ['.landing-close', '.landing-foot']) {
        at(end);
        await waitFor(() => expect(bar.dataset.overHero, end).toBe('true'));
      }
    } finally {
      canvasElement.style.paddingBlockEnd = '';
    }
  },
};

/** The questions are a short list: each answer opens under its own question, and closes again. */
export const Questions: Story = {
  globals: { viewport: { value: 'iphone15', isRotated: false } },
  play: async ({ canvasElement }) => {
    const list = canvasElement.querySelector('.landing-questions') as HTMLElement;
    const open = () => [...list.querySelectorAll('p')].filter((p) => p.checkVisibility({ contentVisibilityAuto: true })).map((p) => p.textContent);
    await expect(open()).toEqual([]);
    const question = within(list).getByText('Is it free?').closest('summary') as HTMLElement;
    await expect(question.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(question);
    await waitFor(() => expect(open()).toEqual(['Yes. Dollar Duty is free, with no Dollar Duty account.']));
    await userEvent.click(question);
    await waitFor(() => expect(open()).toEqual([]));
  },
};

export const PhoneMenuOpen: Story = { name: 'Phone, menu open', args: { menuOpen: true }, globals: { viewport: { value: 'iphone15', isRotated: false } } };

/** Dropbox ended the session: the hero says so in place of its pitch, and both buttons connect again. */
export const SignedOut: Story = { name: 'Signed out by Dropbox', args: { signedOutByDropbox: true }, globals: { viewport: { value: 'iphone15', isRotated: false } } };

/** A build with no Dropbox app key built in: the key field, and Open or create a budget waits for a key. */
export const NoAppKey: Story = {
  name: 'No app key',
  args: {
    canConnect: false,
    keyField: (
      <label className="key-field">
        <span>Dropbox app key</span>
        <input placeholder="From dropbox.com/developers" />
      </label>
    ),
  },
  globals: { viewport: { value: 'iphone15', isRotated: false } },
};

const FRAMES = [
  { label: 'Desktop · 1280', width: 1280, height: 900 },
  { label: 'Tablet · 768', width: 768, height: 1024 },
  { label: 'Phone · 390', width: 390, height: 844 },
];

/** The same page in three frames. Each frame scrolls on its own; the layout follows the frame's width. */
const Frames = (args: LandingProps) => (
  <div className="landing-frames">
    {FRAMES.map((f) => (
      <div className="landing-frame" key={f.label}>
        <p className="landing-frame-label">{f.label}</p>
        <div className="landing-frame-box" style={{ width: `${f.width}px`, height: `${f.height}px` }}>
          <Landing {...args} />
        </div>
      </div>
    ))}
  </div>
);

// Three copies of one page in one document repeat its landmarks; that is the story's point, not a page defect.
const repeatsLandmarks = { a11y: { config: { rules: [{ id: 'landmark-no-duplicate-banner', enabled: false }, { id: 'landmark-no-duplicate-contentinfo', enabled: false }, { id: 'landmark-no-duplicate-main', enabled: false }, { id: 'landmark-unique', enabled: false }] } } };

export const SideBySide: Story = {
  name: 'Side by side',
  render: Frames,
  globals: { viewport: { value: 'desktop', isRotated: false } },
  parameters: repeatsLandmarks,
};

export const SideBySideDark: Story = {
  name: 'Side by side, dark',
  render: Frames,
  globals: { theme: 'dark', viewport: { value: 'desktop', isRotated: false } },
  parameters: repeatsLandmarks,
};
