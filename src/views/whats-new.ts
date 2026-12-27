// What's New, for both views: what each release changed, in the words of the people who use the app. The words live in
// changelog.json beside this file: a change worth telling goes under "next" as it is made, and `npm run release:name`
// (scripts/release.mjs) moves those under the version going out. A release that changed nothing a person would notice
// has no entry.
import changelog from './changelog.json';

export interface Note {
  kind: 'new' | 'fixed';
  text: string;
}
export interface Release {
  /** The day it went out, "2026.12.22", and "-2" and up for more on that day; '' for what no release has yet. */
  version: string;
  changes: Note[];
}

export const WHATS_NEW = 'What’s New';
const HEADINGS: Record<Note['kind'], string> = { new: 'New', fixed: 'Fixed' };

/** The releases to list, newest first. In development what waits for the next release comes first, to read it in place. */
export function releases(log: { next: Note[]; releases: Release[] } = changelog as { next: Note[]; releases: Release[] }, dev: boolean = import.meta.env.DEV): Release[] {
  return dev && log.next.length ? [{ version: '', changes: log.next }, ...log.releases] : log.releases;
}

/** What a release is headed with: its day, as this device writes dates, and which of that day's it was when there were more. */
export function releaseTitle(version: string, locale?: string): string {
  const [, y, m, d, nth] = /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:-(\d+))?$/.exec(version) ?? [];
  if (!y) return version || 'Next release';
  const day = new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
  return nth ? `${day} (${nth})` : day;
}

/** A release's changes under their headings, what is new before what is fixed. */
export const grouped = (changes: Note[]): { heading: string; texts: string[] }[] =>
  (['new', 'fixed'] as const).map((kind) => ({ heading: HEADINGS[kind], texts: changes.filter((c) => c.kind === kind).map((c) => c.text) })).filter((g) => g.texts.length > 0);
