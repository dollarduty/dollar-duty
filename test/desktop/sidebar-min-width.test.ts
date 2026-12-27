import { describe, expect, it } from 'vitest';
import { clampWidth, SIDEBAR_MIN, storedWidth } from '../../src/desktop/model/sidebar-width';

describe("the sidebar's least width", () => {
  it("is 260px, YNAB's, so a group name and its total never crowd each other out", () => {
    expect(SIDEBAR_MIN).toBe(260);
    expect(clampWidth(200)).toBe(260);
  });

  it('a width kept from before, narrower than that, comes back at the least', () => {
    expect(storedWidth('200')).toBe(260);
    expect(storedWidth('300')).toBe(300);
  });
});
