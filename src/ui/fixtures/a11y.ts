// The axe violations a story knows it has, each waiting on a finding named in FINDINGS below. A story names the findings
// it shows; `known` turns them into the story's parameters.a11y.config.rules. A finding that skips narrows its rule to
// skip only the elements it names, so any other failure of that rule on the same screen still fails the story. Fixing a
// finding means deleting it here, and every story that showed it then checks it. Only stories import this
// (test/architecture.test.ts).

interface Rule {
  id: string;
  enabled?: boolean;
  selector?: string;
}

/** A finding's axe rules: those turned off, and those that only skip the elements it names. */
interface Finding {
  off?: string[];
  skip?: Record<string, string>;
}

/** Each finding: the axe rules it breaks, off, or the elements a rule skips for it. */
const FINDINGS = {} satisfies Record<string, Finding>;

export type FindingId = keyof typeof FINDINGS;

/** The a11y parameters for a story that shows `ids`. */
export function known(...ids: FindingId[]): { a11y: { config: { rules: Rule[] } } } {
  const findings: Finding[] = ids.map((id) => FINDINGS[id]);
  const rules: Rule[] = findings.flatMap((f) => (f.off ?? []).map((id) => ({ id, enabled: false })));
  const skips = new Map<string, string[]>();
  for (const f of findings)
    for (const [rule, sel] of Object.entries(f.skip ?? {})) skips.set(rule, [...(skips.get(rule) ?? []), sel]);
  for (const [id, sels] of skips) rules.push({ id, selector: `*${sels.map((s) => `:not(${s})`).join('')}` });
  return { a11y: { config: { rules } } };
}
