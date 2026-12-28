// The landing page, the first screen with no budget open. One responsive component: Desktop and Phone show it in
// the toolbar's viewport. Its pictures are
// src/assets/landing. Appearance, Contrast and Direction in the toolbar apply to every story.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import places from '../../assets/landing/purchase/purchase.json';
import reportPlaces from '../../assets/landing/reports/reports.json';
import { Landing, type LandingProps } from './landing';
import { SETUP_PROMPT } from './setup-prompt';

const meta = {
  title: 'Screens/Landing',
  component: Landing,
  args: { onOpen: () => {}, onReconnect: () => {}, demoHref: '?demo' },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<LandingProps>;
export default meta;
type Story = StoryObj<LandingProps>;

export const Desktop: Story = { globals: { viewport: { value: 'desktop', isRotated: false } } };

export const Phone: Story = { globals: { viewport: { value: 'iphone15', isRotated: false } } };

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
    await expect(within(canvasElement).getByRole('button', { name: 'an AI assistant' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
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

/** The desktop's reports come round by themselves once in view, the pointer resting on the tab of the one shown. Pause holds one; a name goes to it. */
export const ReportsTour: Story = {
  name: 'Reports, one after another',
  globals: { viewport: { value: 'desktop', isRotated: false }, motion: 'full' },
  play: async ({ canvasElement }) => {
    const tour = canvasElement.querySelector('.landing-reports') as HTMLElement;
    const c = within(tour);
    const shown = () =>
      [...tour.querySelectorAll<HTMLElement>('.landing-report')]
        .filter((r) => getComputedStyle(r).visibility === 'visible')
        .map((r) => r.dataset.report);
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
    const [w, p] = ['.landing-reports-window', '.landing-reports-pointer'].map((s) =>
      (tour.querySelector(s) as HTMLElement).getBoundingClientRect(),
    );
    await expect((p.left - w.left) / w.width).toBeCloseTo(reportPlaces.tabs['net-worth'][0] / reportPlaces.w, 2);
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
        // The name too: turning the page round scrolls the row, and on a slow machine that is told after the press.
        await waitFor(() => expect([f.pressed(), f.off() < 2], dir).toEqual([name, true]), { timeout: 5000 });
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
      for (const other of f.row.querySelectorAll('.landing-flow:not([data-on]) .landing-film-frame[data-on]'))
        await expect((other as HTMLElement).dataset.frame).toMatch(/-0$/);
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
    const [pill, screen] = ['.landing-film-pill', '.landing-film-screen'].map((c) =>
      (f.chosen().querySelector(c) as HTMLElement).getBoundingClientRect(),
    );
    await expect(pill.height / screen.height).toBeCloseTo(places.pill.height / 844, 3);
    await expect(pill.width / screen.width).toBeCloseTo(places.pill.width / 390, 2);
    await userEvent.click(f.button('Next'));
    await waitFor(() => expect(f.frame()).toBe('cover-4'));
    await userEvent.click(f.button('Play'));
    await waitFor(() => expect(f.frame()).toBe('cover-0'), { timeout: 5000 });
  },
};

/** The questions are a short list: each answer opens under its own question, and closes again. */
export const Questions: Story = {
  globals: { viewport: { value: 'iphone15', isRotated: false } },
  play: async ({ canvasElement }) => {
    const list = canvasElement.querySelector('.landing-questions') as HTMLElement;
    const open = () =>
      [...list.querySelectorAll('p')]
        .filter((p) => p.checkVisibility({ contentVisibilityAuto: true }))
        .map((p) => p.textContent);
    await expect(open()).toEqual([]);
    const question = within(list).getByText('Is it free and open source?').closest('summary') as HTMLElement;
    await expect(question.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(question);
    await waitFor(() => expect(open()).toEqual([expect.stringMatching(/^Yes, both\./)]));
    await userEvent.click(question);
    await waitFor(() => expect(open()).toEqual([]));
  },
};

export const PhoneMenuOpen: Story = {
  name: 'Phone, menu open',
  args: { menuOpen: true },
  globals: { viewport: { value: 'iphone15', isRotated: false } },
};

/** Dropbox ended the session: the hero says so in place of its pitch, and its first button connects again. */
export const SignedOut: Story = {
  name: 'Signed out by Dropbox',
  args: { signedOutByDropbox: true },
  globals: { viewport: { value: 'iphone15', isRotated: false } },
};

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
