/**
 * What the one fold-all button does, on both views: false opens every group, true shuts them. It does whichever changes
 * more of the list, so with most groups already shut it opens them; at a tie it shuts them.
 */
export function foldAllShuts(groups: readonly string[], shut: ReadonlySet<string>): boolean {
  return groups.filter((g) => shut.has(g)).length * 2 <= groups.length;
}
