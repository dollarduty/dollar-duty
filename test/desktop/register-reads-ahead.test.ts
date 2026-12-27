
import { describe, expect, test } from 'vitest';
import { withinReach } from '../../src/desktop/ui/read-ahead';

describe('the end of the list', () => {
  test('is within reach a screen and a half below a 600px view', () => {
    expect(withinReach(1400, 600, 600)).toBe(true);
  });
  test('is out of reach two screens below', () => {
    expect(withinReach(1800, 600, 600)).toBe(false);
  });
});
