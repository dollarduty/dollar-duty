// iOS Safari enlarges text it judges too small when the phone turns to landscape ("text autosizing"). It picked out
// the figures in a category's "Spent $X of $Y" caption and drew them at 19px beside 15px text (seen on an iPhone 15,
// iOS 27.2). The phone app's sizes are set on purpose, so the root turns autosizing off; this test holds that.
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles } from '../support/css.mjs';

const rules = parse(readStyles(new URL('../..', import.meta.url).pathname).css);

describe('text size adjust', () => {
  it.each(['-webkit-text-size-adjust', 'text-size-adjust'])(
    'sets %s to 100%% on html, outside any media query',
    (prop) => {
      const onHtml = rules.filter(
        (r) => r.kind === 'style' && r.contexts.length === 0 && parseSelectors(r.selector).includes('html'),
      );
      const values = onHtml.flatMap((r) => (r.kind === 'style' ? r.declarations : [])).filter((d) => d.prop === prop);
      expect(values.at(-1)?.value).toBe('100%');
    },
  );
});
