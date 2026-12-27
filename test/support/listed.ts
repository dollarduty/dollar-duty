// Many small checks of one kind (a colour pair, a token) as one test: it names every check that fails, not only the first.
import { expect, it } from 'vitest';

/** Declares the test `title`, and gives the function that adds a named check to it. */
export function listed(title: string): (name: string, run: () => void) => void {
  const checks: [name: string, run: () => void][] = [];
  it(title, () => {
    expect(checks.length, 'nothing to check').toBeGreaterThan(0);
    const failed = checks.flatMap(([name, run]) => {
      try {
        run();
        return [];
      } catch (e) {
        return [`${name}: ${(e as Error).message.split('\n')[0]}`];
      }
    });
    expect(failed).toEqual([]);
  });
  return (name, run) => void checks.push([name, run]);
}
