// Settings' sections, in the order its list shows them, a line between the groups, and the cards each holds (by the
// card's title, cardId). The section is part of the address (/settings/export; routes.ts).
export const SETTINGS_GROUPS = [
  [
    { id: 'budget', name: 'Budget', icon: 'budget', cards: ['budget', 'plan-settings'] },
    { id: 'transactions', name: 'Transactions', icon: 'edit', cards: ['autofill', 'register', 'default-account'] },
    { id: 'appearance', name: 'Appearance', icon: 'sun', cards: ['appearance'] },
  ],
  [
    { id: 'bank-import', name: 'Bank import', icon: 'accounts', cards: ['bank-import'] },
    { id: 'export', name: 'Export', icon: 'note', cards: ['export'] },
    { id: 'earlier-versions', name: 'Earlier versions', icon: 'history', cards: ['earlier-versions'] },
  ],
  [{ id: 'this-device', name: 'This device', icon: 'settings', cards: ['this-device', 'about'] }],
] as const;
export const SETTINGS_SECTIONS = SETTINGS_GROUPS.flat();
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id'];

/** The section an address names, or none for a word that is no section. */
export const settingsSection = (word: string | undefined): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((s) => s.id === word)?.id;

/** A card's name in the sections above: "Bank import" is bank-import. */
export const cardId = (title: string): string => title.toLowerCase().replace(/\s+/g, '-');
