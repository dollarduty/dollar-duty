// Help, for both views: the desktop's Help menu (desktop/app/HelpMenu.tsx) and the phone's Settings → Help. The answers
// themselves are the docs on the site (ui/landing/docs-pages.tsx), whose pages these addresses open.

/** The desktop writes its menus in sentence case, the phone its rows in title case. */
export const HELP_WORDS = {
  help: 'Help',
  topics: { desktop: 'Help topics', phone: 'Help Topics' },
} as const;

export const HELP_PATH = '/docs';

/** The docs page about each desktop page; one with none opens the docs at their first. */
const PAGES: Record<string, string> = { budget: 'budgeting', accounts: 'transactions', settings: 'sync' };

/** The docs' address, at the page about `page` where there is one. */
export const helpHref = (page?: string): string => (page && PAGES[page] ? `${HELP_PATH}/${PAGES[page]}` : HELP_PATH);
