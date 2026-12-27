// @vitest-environment happy-dom
// A held category's menu leads with its note's first line, so the note is read without opening it.
import { describe, expect, it } from 'vitest';
import '../support/dom';
import { notePreview } from '../../src/ui/tabs/budget/note-preview';

describe('notePreview', () => {
  it('shows the first line only', () => {
    expect(notePreview('  Vet checkup in March.\nFood about $60.')).toBe('Vet checkup in March.');
  });
  it('cuts a long line to about two menu lines', () => {
    const p = notePreview('word '.repeat(40));
    expect(p.length).toBeLessThanOrEqual(80);
    expect(p.endsWith('…')).toBe(true);
  });
});
