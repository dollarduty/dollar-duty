// axe again with the story in Dark Appearance: the addon checks each story in the theme it was drawn in, light by
// default, so a colour that only fails on the dark tokens would pass unseen. Same rules, same exclusions, as the
// addon's own run (@storybook/addon-a11y preview); a story that turns axe off, or shows dark already, is left alone.
import axe from 'axe-core';
import { expect } from 'storybook/test';

interface A11yParameters {
  disable?: boolean;
  test?: 'off' | 'todo' | 'error';
  config?: { rules?: { id: string; enabled?: boolean; selector?: string }[] };
  options?: axe.RunOptions;
}

/**
 * Accepted by choice, as test/ui/token-contrast.test.ts ACCEPTED holds them: UI-17 keeps iOS's own dark red, #ff453a,
 * as the system draws it, at no less than 4.09:1 on a dark cell. Any other colour, or that red any fainter, fails.
 */
const ACCEPTED = [{ finding: 'UI-17', fg: '#ff453a', floor: 4.09 }];
const accepted = (id: string, node: axe.NodeResult) => {
  if (id !== 'color-contrast') return false;
  const data = node.any[0]?.data as { fgColor?: string; contrastRatio?: number } | undefined;
  return ACCEPTED.some((a) => data?.fgColor === a.fg && (data.contrastRatio ?? 0) >= a.floor);
};

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

export async function expectAccessibleInDark(a11y: A11yParameters | undefined): Promise<void> {
  if (a11y?.disable || a11y?.test === 'off' || a11y?.test === 'todo') return;
  const root = document.documentElement;
  if (root.dataset.theme === 'dark') return;
  root.dataset.theme = 'dark';
  try {
    await nextFrame();
    // A colour that fades from one theme to the other is judged where it ends, not on the way.
    for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
    await nextFrame();
    axe.reset();
    axe.configure({ rules: [{ id: 'region', enabled: false }, ...(a11y?.config?.rules ?? [])] });
    const result = await axe.run(
      {
        include: [document.body],
        exclude: [['.sb-wrapper'], ['#storybook-docs'], ['#storybook-highlights-root']],
      } as axe.ElementContext,
      a11y?.options ?? {},
    );
    const found = result.violations.flatMap((v) =>
      v.nodes
        .filter((n) => !accepted(v.id, n))
        .map(
          (n) =>
            `dark: ${v.id} at ${n.target.join(' ')} (${n.html.slice(0, 100)}): ${n.failureSummary?.split('\n')[1]?.trim() ?? v.help}`,
        ),
    );
    await expect(found, found.join('\n')).toEqual([]);
  } finally {
    axe.reset();
    root.dataset.theme = 'light';
  }
}
