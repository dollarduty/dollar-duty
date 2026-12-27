// A plan: many writes in one JSON file, made in order as one (write-group.ts), with one backup, one sync and one undo
// batch. A later step can use what an earlier one made (a new category, then money in it). If any step can't be made,
// none is.
import { type Command, json, writesAlone } from './command';
import { COMMANDS, PLANNED } from './commands';
import type { AddTransactionsResult } from './transactions-write';
import type { AgentContext, WriteReport } from './types';
import { writeGroup } from './write-group';

type Step = Record<string, unknown>;

/** The steps a plan can have, by the name of the command each is. */
const STEPS: ReadonlyMap<string, Command> = new Map(PLANNED.map((c) => [c.name, c]));

const fieldsOf = (c: Command) => {
  const all = Object.keys(c.inputs);
  return { needs: all.filter((f) => c.inputs[f].need), may: all.filter((f) => !c.inputs[f].need) };
};

/** Each step and its fields, as the guide lists them ([] = may be left out). */
export const planSteps = (): string =>
  PLANNED.map((c) => {
    const { needs, may } = fieldsOf(c);
    return `- ${c.name}: ${[...needs, ...may.map((f) => `[${f}]`)].join(', ')}`;
  }).join('\n');

export interface ApplyInput {
  steps: unknown;
  dryRun?: boolean;
}

export interface AppliedStep {
  step: number;
  do: string;
  changed: boolean;
  /** What it did, or why there was nothing to do. */
  summary: string;
  /** What it made or changed; none in a dry run, whose new things never exist. */
  id?: string;
  skipped?: AddTransactionsResult['skipped'];
  possibleDuplicates?: AddTransactionsResult['possibleDuplicates'];
}

export interface ApplyResult extends WriteReport {
  summary: string;
  dryRun: boolean;
  changed: boolean;
  steps: AppliedStep[];
}

/** The command a step is, once its fields are the ones the command has. */
function check(step: unknown): { command: Command; input: Step } {
  if (!step || typeof step !== 'object' || Array.isArray(step))
    throw new Error('expected an object such as {"do":"create-group","name":"Loans"}.');
  const { do: name, ...given } = step as Step;
  const command = STEPS.get(String(name ?? ''));
  if (!command) throw new Error(`“do” must be one of: ${[...STEPS.keys()].join(', ')}.`);
  const { needs, may } = fieldsOf(command);
  const fields = [...needs, ...may];
  const unknown = Object.keys(given).filter((k) => !fields.includes(k));
  if (unknown.length)
    throw new Error(`no field ${unknown.map((k) => `“${k}”`).join(', ')}. It has: ${fields.join(', ')}.`);
  const missing = needs.filter((k) => given[k] === undefined || given[k] === null || given[k] === '');
  if (missing.length) throw new Error(`missing ${missing.join(', ')}.`);
  return { command, input: given };
}

export async function applyPlan(ctx: AgentContext, input: ApplyInput): Promise<ApplyResult> {
  if (!Array.isArray(input.steps) || !input.steps.length)
    throw new Error(
      'A plan is a list of steps, such as [{"do":"create-group","name":"Loans"}], or an object with that list as “steps”.',
    );
  const label = (i: number, step: unknown) =>
    `Step ${i + 1}${(step as Step | null)?.do ? ` (${String((step as Step).do)})` : ''}`;
  const failed = (i: number, step: unknown, e: unknown) =>
    new Error(`${label(i, step)}: ${e instanceof Error ? e.message : String(e)} Nothing was written.`);
  // Every step's shape first: a plan with a misspelt field says so before anything is worked out.
  const checked = input.steps.map((step, i) => {
    try {
      return check(step);
    } catch (e) {
      throw failed(i, step, e);
    }
  });
  const dryRun = Boolean(input.dryRun);
  const {
    value: steps,
    steps: writes,
    ...report
  } = await writeGroup(
    ctx,
    { command: 'apply', dryRun, summary: (s) => `Applied a plan: ${s.length} change${s.length === 1 ? '' : 's'}` },
    async (group) => {
      const done: AppliedStep[] = [];
      for (const [i, { command, input: fields }] of checked.entries()) {
        const from = group.group?.steps.length ?? 0;
        let result: { summary: string } & Partial<AddTransactionsResult> & { id?: string };
        try {
          result = await command.run(group, fields);
        } catch (e) {
          throw failed(i, { do: command.name }, e);
        }
        const made = group.group?.steps.slice(from) ?? [];
        done.push({
          step: i + 1,
          do: command.name,
          changed: made.length > 0,
          summary: made.length ? made.map((b) => b.summary).join('; ') : result.summary.split('\n')[0],
          ...(!dryRun && typeof result.id === 'string' && { id: result.id }),
          ...(result.skipped?.length && { skipped: result.skipped }),
          ...(result.possibleDuplicates?.length && { possibleDuplicates: result.possibleDuplicates }),
        });
      }
      return done;
    },
  );
  const count = writes.length;
  const lines = [
    !count
      ? 'Nothing to change.'
      : dryRun
        ? `Dry run: all ${steps.length} step${steps.length === 1 ? '' : 's'} would work. Nothing written.`
        : `Applied ${steps.length} step${steps.length === 1 ? '' : 's'}.`,
    ...steps.flatMap((s) => [
      `  ${s.step}. ${s.summary}`,
      ...(s.possibleDuplicates ?? []).map(
        (d) => `     possible duplicate, row ${d.row}: ${d.date} ${d.payee} — ${d.reason}`,
      ),
    ]),
    ...(report.backupNote ? [report.backupNote] : []),
  ];
  return { summary: lines.join('\n'), dryRun, changed: count > 0, steps, ...report };
}

/** Every command, and the plan made of them. */
export const ALL_COMMANDS: readonly Command[] = [
  ...COMMANDS,
  writesAlone(
    'apply',
    'many writes as one: all or none, one backup, one undo (steps: see guide)',
    { steps: json('steps', 'plan.json|-', 'plan JSON file (or - for stdin)') },
    applyPlan,
  ),
];
