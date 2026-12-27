// @vitest-environment happy-dom
// Feedback from the landing page: the footer link opens a small form in place, its submit posts the same payload as
// Settings → Send Feedback, and every answer uses the same words as that page.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceKind, FEEDBACK_PATH, MAX_FEEDBACK_LENGTH, readFeedback } from '../../src/feedback/message';
import { FEEDBACK_WORDS } from '../../src/feedback/send';
import { Landing } from '../../src/ui/landing/landing';
import { landingFeedback } from '../../src/ui/sheets/settings/feedback-page';
import { act, render } from '../support/render';

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  vi.unstubAllGlobals();
});

async function landing() {
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(Landing, { onOpen: () => {}, onReconnect: () => {}, demoHref: '?demo', feedback: landingFeedback }),
      host!,
    ),
  );
  return host;
}

const feedbackLink = (el: HTMLElement) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Feedback') as HTMLButtonElement;
const note = (el: HTMLElement) => el.querySelector('.landing-feedback-note')?.textContent;

async function type(el: HTMLElement, words: string) {
  const field = el.querySelector('textarea')!;
  await act(async () => {
    field.value = words;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function submit(el: HTMLElement) {
  const send = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Send Feedback') as HTMLButtonElement;
  await act(async () => {
    send.click();
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('feedback on the landing page', () => {
  it('opens from the footer link, focuses its labelled field, and Escape returns focus to the link', async () => {
    const el = await landing();
    const link = feedbackLink(el);
    expect(link).not.toBeUndefined();
    expect(el.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(link.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('textarea')).toBeNull();

    await act(() => void link.click());
    const field = el.querySelector('textarea')!;
    expect(link.getAttribute('aria-expanded')).toBe('true');
    expect(field.getAttribute('maxlength')).toBe(String(MAX_FEEDBACK_LENGTH));
    expect(field.getAttribute('placeholder')).toBe('What worked, what didn’t, what you’d like');
    expect(el.querySelector(`label[for="${field.id}"]`)?.textContent).toBe('Feedback');
    expect(document.activeElement).toBe(field);
    expect(el.querySelector('.landing-feedback-count')?.textContent).toBe(`0/${MAX_FEEDBACK_LENGTH}`);

    await act(
      () => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    );
    expect(el.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(link);
  });

  it('POSTs the feedback payload to FEEDBACK_PATH and shows the success text', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const el = await landing();
    await act(() => void feedbackLink(el).click());
    await type(el, 'Love it');
    await submit(el);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(FEEDBACK_PATH);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
    const body = JSON.parse(String(init?.body));
    const expected = {
      text: 'Love it',
      version: __APP_VERSION__,
      commit: __APP_COMMIT__,
      built: __APP_BUILT__,
      device: deviceKind(navigator.userAgent, navigator.maxTouchPoints),
      homeScreen: false,
    };
    expect(body).toEqual(expected);
    expect(readFeedback(body)).toEqual(expected);
    expect(note(el)).toBe('Thanks — sent.');
    expect(el.querySelector('textarea')?.value).toBe('');
  });

  it('says feedback is not set up on 503, invalid on 400, and offline when the network fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    let el = await landing();
    await act(() => void feedbackLink(el).click());
    await type(el, 'Love it');
    await submit(el);
    expect(note(el)).toBe(FEEDBACK_WORDS['not-set-up']);
    expect(note(el)).toBe('Feedback isn’t being collected on this site yet.');
    await act(() => render(null, el));
    el.remove();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 400 })),
    );
    el = await landing();
    await act(() => void feedbackLink(el).click());
    await type(el, 'Love it');
    await submit(el);
    expect(note(el)).toBe(FEEDBACK_WORDS.invalid);
    await act(() => render(null, el));
    el.remove();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline'))),
    );
    el = await landing();
    await act(() => void feedbackLink(el).click());
    await type(el, 'Love it');
    await submit(el);
    expect(note(el)).toBe(FEEDBACK_WORDS.offline);
  });
});
