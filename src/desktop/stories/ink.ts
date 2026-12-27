// Which controls are not drawn in a colour token, for the stories that check what you can press says so.

/** The colour a token computes to in the page as it is (its theme, forced colours or not). */
export function inkOf(doc: Document, token: string): string {
  const probe = doc.createElement('span');
  probe.style.color = `var(${token})`;
  doc.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/** Each selector's controls in another colour than the token's, and each selector that finds none. */
export function notIn(root: HTMLElement, token: string, selectors: string[]): string[] {
  const ink = inkOf(root.ownerDocument, token);
  return selectors.flatMap((selector) => {
    const found = [...root.querySelectorAll(selector)];
    if (!found.length) return [`${selector}: none`];
    const off = found.filter((el) => getComputedStyle(el).color !== ink);
    return off.length ? [`${selector}: ${off.length} of ${found.length}`] : [];
  });
}
