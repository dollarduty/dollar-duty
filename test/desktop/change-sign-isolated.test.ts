// A change's sign and its figure are isolated together ("+$212.40 more"), so right to left the sign stays left of the
// digits, as every money figure's (.claude/rules/ui.md). The desktop's Spending once drew the sign in a <bdi> of its own beside the
// figure, which a right-to-left line put after the digits; the phone's story (SpendingRightToLeft) measures its own.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The Breakdown no longer draws a signed change (950d1d1e took out its Change), so the guard now covers every figure the
// report and its ring draw: a sign never sits in an isolation of its own.
const reports = ['SpendingReport.tsx', 'SpendingRing.tsx'].map((f) => readFileSync(`${process.cwd()}/src/desktop/reports/${f}`, 'utf8'));

describe("desktop Spending's figures", () => {
  it('never isolate a sign apart from its figure', () => {
    for (const source of reports) expect(source).not.toMatch(/<bdi>\{[^}]*'[+−-]'[^}]*\}<\/bdi>/);
  });
});

// Reconcile's "needs +$0.30 to match": the plus once sat outside the figure's isolation, so right to left it was
// drawn after the digits.
const reconcile = readFileSync(`${process.cwd()}/src/desktop/accounts/Reconcile.tsx`, 'utf8');

describe("desktop Reconcile's difference", () => {
  it('puts the plus and the figure in one money element', () => {
    expect(reconcile).toMatch(/<strong className="money">\s*\{difference > 0 \? '\+' : ''\}\s*<Money amount=\{difference\}/);
  });
});
