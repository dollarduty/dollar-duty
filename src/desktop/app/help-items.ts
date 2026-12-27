// The Help menu's items, beside HelpMenu.tsx rather than in desktop/model: their words are the feedback and views folders'.
import { FEEDBACK_DESKTOP, REPORT_DESKTOP } from '../../feedback/send';
import { HELP_WORDS } from '../../views/help';
import { WHATS_NEW } from '../../views/whats-new';
import { LINE, type MenuItemData } from '../model/menu-items';

/** What the title bar's Help menu runs. */
export type HelpCommand = 'topics' | 'shortcuts' | 'whats-new' | 'feedback' | 'report';

/** The Help menu (HelpMenu.tsx): what to read, then the ways to write to us. What's New goes while no release has notes. */
export function helpItems(news: boolean): MenuItemData<HelpCommand>[] {
  return [
    { name: 'topics', text: HELP_WORDS.topics.desktop },
    { name: 'shortcuts', text: 'Keyboard shortcuts' },
    ...(news ? [{ name: 'whats-new' as const, text: WHATS_NEW }] : []),
    LINE,
    { name: 'feedback', text: FEEDBACK_DESKTOP },
    { name: 'report', text: REPORT_DESKTOP },
  ];
}
