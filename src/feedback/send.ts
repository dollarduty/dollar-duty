// Sends feedback to the site's Worker. Online only: unlike the budget's changes, feedback is not kept to send later.
import { type Context, deviceKind, type DeviceKind, type Feedback, FEEDBACK_PATH } from './message';

export type Sent = 'sent' | 'invalid' | 'offline' | 'not-set-up' | 'busy' | 'failed';

/** The words the phone's Settings page and the landing page share for every answer. */
export const FEEDBACK_WORDS: Record<Exclude<Sent, 'sent'>, string> = {
  invalid: 'That feedback isn’t something this site takes.',
  offline: 'Couldn’t send without a connection. Try again when you’re online.',
  'not-set-up': 'Feedback isn’t being collected on this site yet.',
  busy: 'Too much feedback is coming in right now. Try again in an hour.',
  failed: 'Couldn’t send. Try again in a moment.',
};
export const FEEDBACK_SENT = 'Thanks — sent.';
export const FEEDBACK_PLACEHOLDER = 'What worked, what didn’t, what you’d like';
export const FEEDBACK_SEND = 'Send Feedback';
/** The desktop writes its menus and buttons in sentence case. */
export const FEEDBACK_DESKTOP = 'Send feedback';
export const FEEDBACK_SENDING = 'Sending…';
export const FEEDBACK_ABOUT =
  'Sent with the app’s version and the kind of device (iPhone, iPad, Android or computer). Never your budget, amounts or payees.';

export const REPORT = 'Report a Problem';
export const REPORT_PLACEHOLDER = 'What happened, and what you expected';
export const REPORT_SEND = 'Send Report';
/** The desktop writes its menus and buttons in sentence case. */
export const REPORT_DESKTOP = 'Report a problem';
export const REPORT_SEND_DESKTOP = 'Send report';
export const REPORT_ABOUT =
  'The details below go with your words: the build and device, what was on screen, and the last error’s own message and where it happened. An error’s message can quote what was on screen; the app adds nothing from your budget.';

const DEVICE_WORDS: Record<DeviceKind, string> = {
  iphone: 'iPhone',
  ipad: 'iPad',
  android: 'Android',
  desktop: 'Computer',
};
const words = (w: string) => w.replaceAll('-', ' ');
const ago = (s: number) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`);

/** Everything a report carries besides the person's words, to read before it is sent. */
export function reportDetails(f: Feedback): { label: string; value: string }[] {
  const c = f.context;
  return [
    { label: 'Version', value: `${f.version} (${f.commit}), built ${f.built}` },
    { label: 'Device', value: DEVICE_WORDS[f.device] + (f.homeScreen ? ', installed app' : '') },
    ...(c
      ? [
          { label: 'Screen', value: `${words(c.screen)}, ${c.view} view, ${c.window}` },
          ...(c.rules ? [{ label: 'Budget rules', value: c.rules === 'ynab4' ? 'YNAB4' : 'nYNAB' }] : []),
          { label: 'Sync', value: words(c.sync) },
          ...(c.error ? [{ label: 'Error', value: c.error }] : []),
          ...(c.errorMessage ? [{ label: 'Error message', value: c.errorMessage }] : []),
          ...(c.recent.length
            ? [{ label: 'Just before', value: c.recent.map((r) => `${words(r.what)} (${ago(r.ago)})`).join(', ') }]
            : []),
        ]
      : []),
  ];
}

/** What the app sends: the person's words, build and kind of device; never anything from the budget. */
export function buildFeedback(
  text: string,
  context?: Context,
  homeScreen = matchMedia('(display-mode: standalone)').matches,
): Feedback {
  return {
    text,
    version: __APP_VERSION__,
    commit: __APP_COMMIT__,
    built: __APP_BUILT__,
    device: deviceKind(navigator.userAgent, navigator.maxTouchPoints),
    homeScreen,
    ...(context && { context }),
  };
}

export async function sendFeedback(feedback: Feedback, post: typeof fetch = fetch): Promise<Sent> {
  try {
    const res = await post(FEEDBACK_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(feedback),
    });
    if (res.ok) return 'sent';
    if (res.status === 503) return 'not-set-up';
    if (res.status === 429) return 'busy';
    if (res.status === 400) return 'invalid';
    return 'failed';
  } catch {
    return 'offline';
  }
}
