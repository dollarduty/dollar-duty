// @vitest-environment happy-dom
// The setup prompt for an AI assistant: the home page's button and the desktop's Help menu copy it, say so, and still
// get the person to the prompt when the browser won't copy. llms.txt tells an assistant the same steps.
import '../support/dom';
import { act, render } from '../support/render';
import { click, closePage, openPage } from '../support/desktop-page';
import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import llms from '../../public/llms.txt?raw';
import promptPage from '../../public/setup-prompt.txt?raw';
import { HelpMenu } from '../../src/desktop/app/HelpMenu';
import { Notifications } from '../../src/desktop/app/Notifications';
import { CopyPrompt } from '../../src/ui/landing/copy-prompt';
import { COPIED_LABEL, COPY_LABEL, SETUP_PROMPT } from '../../src/ui/landing/setup-prompt';

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function shown(writeText: ((text: string) => Promise<void>) | undefined) {
  vi.stubGlobal('navigator', { clipboard: writeText && { writeText } });
  host = document.body.appendChild(document.createElement('div'));
  await act(() => render(createElement(CopyPrompt), host!));
  const button = host.querySelector('button')!;
  const press = () => act(async () => button.click());
  return { button, press };
}

describe('the setup prompt', () => {
  it('is copied whole, and the button says so for a while after the last press', async () => {
    vi.useFakeTimers();
    const copied: string[] = [];
    const { button, press } = await shown(async (text) => void copied.push(text));
    expect(button.textContent).toBe('Copy setup prompt');
    await press();
    expect(copied).toEqual([SETUP_PROMPT]);
    expect(button.textContent).toBe('Copied to clipboard');
    await act(() => vi.advanceTimersByTime(3000));
    await press();
    await act(() => vi.advanceTimersByTime(3000));
    expect(button.textContent).toMatch(/^Copied/);
    await act(() => vi.advanceTimersByTime(1500));
    expect(button.textContent).toBe('Copy setup prompt');
    expect(host!.querySelector('textarea')).toBeNull();
  });

  it('opens, selected, to copy by hand when the browser refuses to copy or can’t', async () => {
    const refuse = async () => {
      throw new Error('NotAllowedError');
    };
    for (const writeText of [refuse, undefined]) {
      const { button, press } = await shown(writeText);
      await press();
      const words = host!.querySelector('textarea')!;
      expect(words.value).toBe(SETUP_PROMPT);
      expect([words.selectionStart, words.selectionEnd]).toEqual([0, SETUP_PROMPT.length]);
      expect(button.textContent).toBe('Copy setup prompt');
      await act(() => render(null, host!));
      host!.remove();
    }
  });

  it('has its two commands in llms.txt too, in the same order', () => {
    const commands = (text: string) =>
      [...text.matchAll(/npx -y dollar-duty@latest (?:setup|guide)`/g)].map((m) => m[0]);
    expect(commands(llms)).toEqual(commands(SETUP_PROMPT));
  });

  it('runs setup, then the guide', () => {
    expect(SETUP_PROMPT).toMatch(/npx -y dollar-duty@latest setup`[\s\S]*npx -y dollar-duty@latest guide`/);
  });
});

describe('the setup prompt, from the desktop’s Help menu', () => {
  afterEach(async () => {
    await closePage();
    Reflect.deleteProperty(navigator, 'clipboard');
    vi.restoreAllMocks();
  });

  /** Help's "Copy setup prompt" pressed, the site answering for its prompt with `served`. */
  async function copiedFromHelp(served: Response) {
    const page = await openPage(
      [],
      createElement(
        Fragment,
        null,
        createElement(HelpMenu, { page: 'budget' }),
        createElement(Notifications, { onSwitch: () => {} }),
      ),
    );
    const copied: string[] = [];
    class Item {
      parts: Record<string, Promise<Blob>>;
      constructor(parts: Record<string, Promise<Blob>>) {
        this.parts = parts;
      }
    }
    vi.stubGlobal('ClipboardItem', Item);
    vi.stubGlobal('fetch', async () => served);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async ([item]: Item[]) => void copied.push(await (await item.parts['text/plain']).text()) },
    });
    await click(page.querySelector('button[aria-label="Help"]'));
    await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === COPY_LABEL));
    return { page, copied };
  }

  it('is copied as the home page copies it, and says so', async () => {
    const { page, copied } = await copiedFromHelp(new Response(promptPage));
    await vi.waitFor(() => expect(page.textContent).toContain(COPIED_LABEL));
    expect(copied).toEqual([SETUP_PROMPT]);
  });

  it('says when it could not be copied, and opens it to read', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const { page, copied } = await copiedFromHelp(new Response('Not found', { status: 404 }));
    await vi.waitFor(() => expect(page.textContent).toContain('The setup prompt could not be copied.'));
    expect(copied).toEqual([]);
    await click([...page.querySelectorAll('button')].find((b) => b.textContent === 'Open it'));
    expect(opened).toHaveBeenCalledWith('/setup-prompt.txt', '_blank', 'noopener');
  });
});
