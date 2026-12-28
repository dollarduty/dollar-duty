// @vitest-environment happy-dom
// The signed-out landing and connect screen: each group can see how to start, the landing keeps its promises short and
// true, and the privacy page and footer links are in place.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { createSettings } from '../../src/engine/prefs';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { DeviceProvider } from '../../src/ui/context';
import { Connect } from '../../src/ui/shell/connect';
import { SETUP_PROMPT } from '../../src/ui/landing/setup-prompt';
import privacyHtml from '../../privacy.html?raw';
import sketchSheet from '../../src/assets/landing/sketches.svg?raw';
import promptPage from '../../public/setup-prompt.txt?raw';

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
});

/** The connect screen a signed-out phone shows (it draws the same Landing as the desktop). */
async function connectScreen() {
  const settings = createSettings(store() as never, { prefix: 't.', defaultAppKey: 'key' });
  const device = { settings, builtInAppKey: true, view: { get: () => 'phone' }, site: SITE } as unknown as Device;
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(createElement(DeviceProvider, { value: device }, createElement(Connect, { onSignIn: () => {} })), host!),
  );
  return host;
}

describe('the landing and connect screen', () => {
  it('shows the one start that fits what the person has', async () => {
    const el = await connectScreen();
    const pick = async (name: string) => {
      const button = [...el.querySelectorAll<HTMLButtonElement>('.landing-start .landing-have button')].find(
        (b) => b.textContent === name,
      );
      await act(() => button!.click());
      expect(
        [...el.querySelectorAll('.landing-start .landing-have [aria-pressed="true"]')].map((b) => b.textContent),
      ).toEqual([name]);
      return el.querySelector('.landing-begin')?.textContent ?? '';
    };
    expect(el.querySelector('.landing-begin')?.textContent).toMatch(
      /Nothing to import.*in your Dropbox\? Just open it.*YNAB4 still opens it/,
    );
    expect(await pick('nYNAB')).toMatch(/Copy your plan over.*YNAB stays as it was.*targets and schedules/);
    expect(await pick('Actual Budget')).toMatch(/\.zip it exports.*Nothing changes in Actual/);
    expect(await pick('nothing yet')).toMatch(/starter budget.*bank file/);
    expect(await pick('an AI assistant')).toMatch(/bank statements.*Copy setup prompt/);
  });

  it('picks an AI assistant from the AI assistants link, and answers what its page used to', async () => {
    const el = await connectScreen();
    const link = [...el.querySelectorAll<HTMLAnchorElement>('.landing-links a')].find(
      (a) => a.textContent === 'AI assistants',
    )!;
    expect(el.querySelector(`[id="${link.getAttribute('href')!.slice(1)}"]`)?.textContent).toBe(
      'Start with the budget you have',
    );
    await act(() => link.click());
    expect(el.querySelector('.landing-start .landing-have [aria-pressed="true"]')?.textContent).toBe('an AI assistant');
    const answer = [...el.querySelectorAll('.landing-questions details')]
      .find((d) => d.querySelector('h3')?.textContent === 'Can an AI assistant keep my budget?')
      ?.querySelector('p');
    expect(answer?.textContent).toMatch(/Claude Code, Codex, or Gemini in Task mode/);
    expect(answer?.querySelector('a')?.getAttribute('href')).toBe('/setup-prompt.txt');
    expect(promptPage.trimEnd(), 'the page has the prompt the button copies').toBe(SETUP_PROMPT);
    expect(el.querySelector('a[href^="/agents"]')).toBeNull();
  });

  it('ends the starts with having nothing yet, under this app’s one icon for light and dark', async () => {
    const el = await connectScreen();
    const buttons = [...el.querySelectorAll('.landing-start .landing-have button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'YNAB4',
      'nYNAB',
      'Actual Budget',
      'an AI assistant',
      'nothing yet',
    ]);
    const pictures = [...buttons[4].querySelectorAll('img')].map((i) =>
      decodeURIComponent(i.getAttribute('src') ?? ''),
    );
    expect(pictures).toEqual([expect.stringMatching(/brand\/icon\.svg$/)]);
  });

  it('shows a person’s own numbers, YNAB4’s, nYNAB’s or Actual’s, so none reads as the only way', async () => {
    const el = await connectScreen();
    const row = [...el.querySelectorAll('.landing-row')].find((r) =>
      r.textContent?.includes('Keep the numbers you know'),
    )!;
    const seen = () =>
      [
        row.querySelector('.landing-numbers')?.textContent,
        ...[...row.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt')),
      ].join(' ');
    expect(seen()).toMatch(/red arrow/);
    expect(seen()).not.toMatch(/Ready to Assign/);
    await act(() =>
      [...row.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'nYNAB')!.click(),
    );
    expect(seen()).toMatch(/Ready to Assign.*Credit Card Payments/);
    expect(seen()).not.toMatch(/red arrow/);
    await act(() =>
      [...row.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Actual Budget')!.click(),
    );
    expect(seen()).toMatch(/roll its overspending over.*arrow that keeps it in the category/);
    expect(seen()).not.toMatch(/Ready to Assign/);
  });

  it('shows the same two months in each app’s numbers, so the pictures differ only in the numbers', async () => {
    const el = await connectScreen();
    const row = [...el.querySelectorAll('.landing-row')].find((r) =>
      r.textContent?.includes('Keep the numbers you know'),
    )!;
    for (const button of row.querySelectorAll('button')) {
      await act(() => button.click());
      const alt = row.querySelector('.landing-shot-wide img')?.getAttribute('alt');
      expect(alt).toMatch(/October.*November/);
      expect(row.querySelector('.landing-numbers')?.textContent).not.toMatch(/side by side/);
    }
  });

  it('draws each thing it has a drawing for once, from the sheet, and leaves the sections that need none without', async () => {
    const el = await connectScreen();
    const seen = () =>
      [...el.querySelectorAll('.landing-sketch use')].map((u) => u.getAttribute('href')!.split('#').at(-1)!);
    const flows = [...el.querySelectorAll<HTMLButtonElement>('.landing-flows fieldset button')];
    const names = new Set(seen().slice(1));
    expect(names.size, 'four sections and six features').toBe(10);
    // The one over the workflows is of whichever is chosen.
    for (const flow of flows) {
      await act(() => flow.click());
      names.add(seen()[0]);
    }
    expect(names.size, 'no drawing stands for two things').toBe(10 + flows.length);
    const drawn = [...sketchSheet.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]);
    expect([...names].sort(), 'none missing from the sheet, none in it unused').toEqual(drawn.sort());
  });

  it('says in the questions what the starts leave out: exports, bank files, a folder outside Dropbox', async () => {
    const text = (await connectScreen()).textContent ?? '';
    expect(text).toMatch(/import a plan from nYNAB with an access token or a \.json file/);
    expect(text).toMatch(/Export your budget from Actual’s settings and import the \.zip file/);
    expect(text).toMatch(/CSV, QIF, OFX and QFX/);
    expect(text).toMatch(/only on your computer can’t be opened/);
  });

  it('keeps the reassurance about YNAB4’s own files, where it asks for a copy first', async () => {
    const text = (await connectScreen()).textContent ?? '';
    expect(text).toMatch(
      /only adds its own files, and YNAB4 keeps its own backups\. Try it on a copy of your budget first/,
    );
    expect(text).not.toMatch(/Safe by design/i);
  });

  it('says it is in beta beside the name, and in the questions asks for a copy first', async () => {
    const el = await connectScreen();
    expect(el.querySelector('.landing-brand')?.textContent).toBe('Dollar DutyBeta');
    expect(el.textContent).toMatch(/Is it ready for my real budget\?.*in beta.*on a copy of your budget first/);
  });

  it('says that the budget stays in the person’s own Dropbox', async () => {
    const text = (await connectScreen()).textContent ?? '';
    expect(text).toMatch(/It lives in your own Dropbox\. No Dollar Duty server ever sees it/);
    expect(text).toMatch(/no Dollar Duty account|no account or server/i);
  });

  it('leads with what it does for a person and that it is free, once, and asks again at the end', async () => {
    const el = await connectScreen();
    const hero = el.querySelector('.landing-hero')!;
    expect(hero.textContent).toMatch(/Know what’s left before you spend it.*free/);
    expect(hero.textContent).not.toMatch(/No subscription|No card/);
    const asks = (part: Element) => [...part.querySelectorAll('.landing-actions > *')].map((b) => b.textContent);
    expect(asks(hero)).toEqual(['Open or create a budget', 'Try the demo']);
    // An AI assistant's way in is a line under the two, not a third of them.
    expect(hero.textContent).toMatch(/Try the demo.*Have an AI assistant\? Copy setup prompt/);
    const last = [...el.querySelectorAll('main > section')].at(-1)!;
    expect(asks(last)).toEqual(asks(hero));
  });

  it('shows adding a purchase before it asks what budget a person has', async () => {
    const text = (await connectScreen()).textContent ?? '';
    expect(text).toContain('Add it before you leave the shop');
    expect(text.indexOf('Add it before you leave the shop')).toBeLessThan(
      text.indexOf('Start with the budget you have'),
    );
  });

  it('answers what happens to a budget without Dollar Duty, and what a bank connection costs', async () => {
    const el = await connectScreen();
    const answer = (q: string) =>
      [...el.querySelectorAll('.landing-questions details')]
        .find((d) => d.querySelector('h3')?.textContent === q)
        ?.querySelector('p')?.textContent;
    expect(answer('What if Dollar Duty goes away?')).toMatch(
      /stays in your Dropbox.*YNAB4 can still open it.*nYNAB’s numbers.*different.*export/,
    );
    expect(answer('Does it connect to my bank?')).toMatch(
      /US and Canada.*SimpleFIN.*fee.*CSV, QIF, OFX and QFX.*comfortable sharing.*bank statements/,
    );
    expect(el.querySelectorAll('.landing-questions a[href="/setup-prompt.txt"]')).toHaveLength(2);
  });

  it('says it is free, and open source under the license its packages name', async () => {
    const el = await connectScreen();
    expect(el.textContent).toMatch(/free, with no Dollar Duty account/i);
    const answer = [...el.querySelectorAll('.landing-questions details')]
      .find((d) => d.querySelector('h3')?.textContent === 'Is it open source?')
      ?.querySelector('p');
    expect(answer?.textContent).toMatch(/^Yes\..*command line.*GNU Affero General Public License, version 3 or later/);
    for (const file of ['package.json', 'npm/package.json'])
      expect(JSON.parse(readFileSync(resolve(__dirname, '../..', file), 'utf8')).license, file).toBe(
        'AGPL-3.0-or-later',
      );
    expect(answer?.querySelector('a')?.getAttribute('href')).toBe('https://github.com/dollarduty/dollar-duty');
  });

  it('adds the questions before the footer and explains how simultaneous edits merge', async () => {
    const text = (await connectScreen()).textContent ?? '';
    for (const q of [
      'Is it free?',
      'What if YNAB4 and Dollar Duty edit at the same time?',
      'Does it work with nYNAB?',
      'Where does my data go?',
      'Does it work offline?',
    ]) {
      expect(text).toContain(q);
    }
    expect(text).toMatch(/delete wins over an edit/i);
    expect(text).toMatch(/one version is kept, the same on every device/i);
    expect(text).not.toMatch(/sync back/i);
    expect(text).toMatch(/No Dollar Duty server receives or stores your budget/i);
    expect(text.indexOf('Where does my data go?')).toBeLessThan(text.indexOf('An independent project'));
  });

  it('leads to the docs from its bar and its footer', async () => {
    const el = await connectScreen();
    for (const nav of ['.landing-links', '.landing-foot-links'])
      expect(el.querySelector(`${nav} a[href="/docs"]`)?.textContent).toBe('Docs');
  });

  it('opens at the part another page’s link names', async () => {
    history.replaceState(null, '', '/#assistants');
    const shown: Element[] = [];
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () {
      shown.push(this);
    };
    try {
      const el = await connectScreen();
      expect(shown.map((e) => e.textContent)).toEqual(['Start with the budget you have']);
      expect(el.querySelector('.landing-start .landing-have [aria-pressed="true"]')?.textContent).toBe(
        'an AI assistant',
      );
    } finally {
      Element.prototype.scrollIntoView = real;
      history.replaceState(null, '', '/');
    }
  });

  it('has a Privacy link in the footer, and leaves the maker’s own story out', async () => {
    const el = await connectScreen();
    expect(el.textContent).not.toMatch(/why I built/i);
    expect(el.querySelector('a[href="/privacy"]')?.textContent).toBe('Privacy');
    // No Feedback link until there is an address for it.
    expect(el.querySelector('a[href^="mailto:"]')).toBeNull();
  });
});

describe('the privacy page', () => {
  it('is marked as a draft and states the verified facts', () => {
    expect(privacyHtml).toMatch(/^<!doctype html>\s*<!-- DRAFT: owner to review -->/i);
    expect(privacyHtml).toContain('account_info.read');
    expect(privacyHtml).toContain('files.metadata.read');
    expect(privacyHtml).toContain('files.content.read');
    expect(privacyHtml).toContain('files.content.write');
    expect(privacyHtml).toMatch(/asks for\s+only the four permissions/i);
    expect(privacyHtml).toMatch(/No Dollar Duty server receives or stores budget data/i);
    expect(privacyHtml).toContain('localStorage');
    expect(privacyHtml).toContain('sessionStorage');
    expect(privacyHtml).toContain('IndexedDB');
    expect(privacyHtml).toMatch(/no analytics, trackers, ads/i);
    expect(privacyHtml).toMatch(/Feedback link at the foot of the homepage/i);
    expect(privacyHtml).toMatch(/stores no name, email or IP address/i);
    expect(privacyHtml).not.toMatch(/google|plausible|posthog|sentry|analytics\.js/i);
  });
});
