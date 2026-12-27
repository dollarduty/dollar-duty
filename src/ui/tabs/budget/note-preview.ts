/** A note's first line, cut to what a row of a category's menu or its Details sheet shows in about two lines. */
export function notePreview(note: string): string {
  const line = note.trim().split('\n')[0].trim();
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}
