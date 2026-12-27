// Types for the parts of css.mjs the TypeScript tests use (test/ui/token-contrast.test.ts, test/desktop/theme-contrast.test.ts).

export interface Declaration {
  prop: string;
  value: string;
}

export type Rule =
  | { kind: 'style'; selector: string; declarations: Declaration[]; contexts: string[] }
  | { kind: 'keyframes'; prelude: string; body: string; contexts: string[] }
  | { kind: 'layer-order'; prelude: string; names: string[]; contexts: string[] };

export function parse(css: string): Rule[];
export function parseSelectors(selector: string): string[];
export function readStyles(root: string, sheet?: string): { entry: string; files: string[]; css: string };
export function definitions(rule: Rule): Record<string, string>;
export function resolveValue(value: string, tokens: Record<string, string>, seen?: Set<string>): string | null;
export function resolveTokens(tokens: Record<string, string>): Record<string, string | null>;
