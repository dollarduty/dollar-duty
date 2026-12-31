// The Help menu's items, beside HelpMenu.tsx rather than in desktop/model: their words are the feedback and views folders'.
// And what "Copy setup prompt" does: it reads the site's copy of the prompt, as desktop/ may not import ui/landing.
import { FEEDBACK_DESKTOP, REPORT_DESKTOP } from '../../feedback/send';
import { HELP_WORDS } from '../../views/help';
import { WHATS_NEW } from '../../views/whats-new';
import { LINE, type MenuItemData } from '../model/menu-items';

/** What the title bar's Help menu runs. */
export type HelpCommand = 'topics' | 'shortcuts' | 'whats-new' | 'copy-prompt' | 'feedback' | 'report';

/** The home page's setup prompt for an AI assistant, as the site serves it. */
export const PROMPT_PAGE = '/setup-prompt.txt';
const PROMPT_COPIED = 'dd-prompt-copied';

/** Copies the setup prompt, then has Notifications.tsx say whether it did. */
export async function copySetupPrompt(): Promise<void> {
  let copied = true;
  try {
    const prompt = fetch(PROMPT_PAGE).then(async (r) => {
      if (!r.ok) throw new Error('No setup prompt');
      return new Blob([(await r.text()).trimEnd()], { type: 'text/plain' });
    });
    // Handed over as a promise: Safari refuses a copy that starts after a wait.
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': prompt })]);
  } catch {
    copied = false;
  }
  window.dispatchEvent(new CustomEvent(PROMPT_COPIED, { detail: copied }));
}

export function onPromptCopied(f: (copied: boolean) => void): () => void {
  const heard = (e: Event) => f((e as CustomEvent<boolean>).detail);
  window.addEventListener(PROMPT_COPIED, heard);
  return () => window.removeEventListener(PROMPT_COPIED, heard);
}

/** The Help menu (HelpMenu.tsx): what to read and the setup prompt to copy, then the ways to write to us. What's New goes
 *  while no release has notes. */
export function helpItems(news: boolean): MenuItemData<HelpCommand>[] {
  return [
    { name: 'topics', text: HELP_WORDS.topics.desktop },
    { name: 'shortcuts', text: 'Keyboard shortcuts' },
    ...(news ? [{ name: 'whats-new' as const, text: WHATS_NEW }] : []),
    { name: 'copy-prompt', text: 'Copy setup prompt' },
    LINE,
    { name: 'feedback', text: FEEDBACK_DESKTOP },
    { name: 'report', text: REPORT_DESKTOP },
  ];
}
