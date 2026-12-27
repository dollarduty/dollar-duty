import { describe, expect, it } from 'vitest';
import { memoParts } from '../../src/engine/words/memo-links';

const links = (memo: string) => memoParts(memo).filter((p) => p.kind === 'link');

describe('memoParts', () => {
  it('leaves plain text and bare domains alone', () => {
    const memo = 'example.com and www.example.com, no scheme';
    expect(memoParts(memo)).toEqual([{ kind: 'text', text: memo }]);
    expect(links(memo)).toEqual([]);
  });

  it('links http and https URLs anywhere in the memo', () => {
    expect(memoParts('see http://example.com/a and https://example.org/b?x=1#y')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'link', text: 'http://example.com/a', href: 'http://example.com/a' },
      { kind: 'text', text: ' and ' },
      { kind: 'link', text: 'https://example.org/b?x=1#y', href: 'https://example.org/b?x=1#y' },
    ]);
  });

  it('leaves trailing sentence punctuation and an unmatched bracket as text', () => {
    expect(memoParts('See https://example.com/page.')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'link', text: 'https://example.com/page', href: 'https://example.com/page' },
      { kind: 'text', text: '.' },
    ]);
    expect(memoParts('(https://example.com/a), next')).toEqual([
      { kind: 'text', text: '(' },
      { kind: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
      { kind: 'text', text: '), next' },
    ]);
    const memo = 'Really? https://example.com/x?!';
    expect(links(memo).map((p) => p.text)).toEqual(['https://example.com/x']);
  });

  it('keeps a closing bracket that belongs to the URL', () => {
    expect(memoParts('https://en.wikipedia.org/wiki/Foo_(bar).')).toEqual([
      {
        kind: 'link',
        text: 'https://en.wikipedia.org/wiki/Foo_(bar)',
        href: 'https://en.wikipedia.org/wiki/Foo_(bar)',
      },
      { kind: 'text', text: '.' },
    ]);
  });

  it('finds several links in one memo', () => {
    expect(
      links('one https://a.example, two http://b.example/x; three https://c.example/y').map((p) => p.text),
    ).toEqual(['https://a.example', 'http://b.example/x', 'https://c.example/y']);
  });

  it('rejects other schemes and malformed URLs', () => {
    for (const memo of [
      'ftp://example.com/file',
      'javascript:alert(1)',
      'mailto:a@example.com',
      'https://',
      'https://.',
    ])
      expect(links(memo)).toEqual([]);
  });

  it('keeps line breaks around links', () => {
    expect(memoParts('first\nhttps://example.com/a\nlast')).toEqual([
      { kind: 'text', text: 'first\n' },
      { kind: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
      { kind: 'text', text: '\nlast' },
    ]);
  });
});
