// Payees in lettered sections, the way iOS Contacts lists people: sorted by the reader's language, accents
// filed under their base letter (É under E), and names that start with a digit or symbol under # at the end.

export type Lettered<T> = { letter: string; items: T[] };

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** The section a name files under: its first letter without accents, or # when it does not start with one. */
export function sectionLetter(name: string): string {
  const first = [...name.trim()][0] ?? '';
  if (!/\p{L}/u.test(first)) return '#';
  return first.normalize('NFD').replace(/\p{M}/gu, '').toLocaleUpperCase();
}

export function groupByLetter<T extends { name: string }>(items: T[]): Lettered<T>[] {
  const sections = new Map<string, T[]>();
  for (const item of [...items].sort((a, b) => collator.compare(a.name.trim(), b.name.trim()))) {
    const letter = sectionLetter(item.name);
    const section = sections.get(letter);
    if (section) section.push(item);
    else sections.set(letter, [item]);
  }
  return [...sections.entries()]
    .map(([letter, items]) => ({ letter, items }))
    .sort((a, b) => (a.letter === '#' ? 1 : 0) - (b.letter === '#' ? 1 : 0) || collator.compare(a.letter, b.letter));
}
