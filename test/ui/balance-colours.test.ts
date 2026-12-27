// Both views take an amount's colour from balanceKind or currency.sign, never from its raw sign.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every .ts and .tsx file under `dir`. */
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'actual' ? [] : sources(path);
    return /\.tsx?$/.test(name) && !name.includes('.stories.') ? [path] : [];
  });

describe('no view picks a colour from a raw sign', () => {
  const root = new URL('../..', import.meta.url).pathname;
  const raw = /[<>]=? ?0 \? '(pos|neg|zero|inflow)'/;
  for (const dir of ['src/ui', 'src/desktop'])
    it(`${dir} goes through balanceKind or currency.sign`, () => {
      const found = sources(join(root, dir)).flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .flatMap((line, i) =>
            raw.test(line) && !line.includes('currency.sign(')
              ? [`${file.slice(root.length)}:${i + 1}: ${line.trim()}`]
              : [],
          ),
      );
      expect(found).toEqual([]);
    });
});
