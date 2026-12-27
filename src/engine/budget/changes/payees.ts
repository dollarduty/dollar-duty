// Managing payees as desktop's Payee Settings does: rename one, combine it into another by giving it that one's name,
// hide or show it, edit the rules that rename imported payees to it, rename the transactions those rules match, and
// choose the category it fills in. Each change becomes the facts it changes (src/engine/budget/changes/fields.ts); src/engine/budget/changes/record.ts
// records them. Where desktop would keep part of the old payee or move what the phone can't, the change is left to desktop.
import type { Entity } from '../../sync';
import { together } from './changing';
import type { Ctx, Fact, PayeeDone, RuleOperator } from '../model';
import { payeeRulesOf, payeeUsedBySplit, text } from './records';
import { isIncome, isTransferPayee } from '../../core/schema';

export type { RuleOperator } from '../model';
export { ruleMatches } from './importing';
import { ruleMatches } from './importing';

/**
 * What desktop fills in as a payee is picked for a transaction (Payee Settings' autofill boxes, kept per
 * computer): the payee's category for any transaction, and its memo and amount for a new one.
 */
export interface Autofill {
  category: boolean;
  memo: boolean;
  amount: boolean;
}

/** Desktop's boxes before they are changed: category only. */
export const DESKTOP_AUTOFILL: Autofill = { category: true, memo: false, amount: false };

/** Desktop's operators, in the order its rule rows offer them. */
export const RULE_OPERATORS: readonly RuleOperator[] = ['Contains', 'Starts with', 'Ends with', 'Is'];

export type PayeeChange =
  /** A new name; another payee's name combines this one into it, as desktop's renamePayee does. */
  | { renamePayee: string; name: string }
  /** Hidden from the payee list and autofill (desktop's "Show in list"), or shown again. */
  | { hidePayee: string; hidden: boolean }
  /** A new rule renaming imported payees to this one. */
  | { addPayeeRule: string; operator: RuleOperator; operand: string }
  /** A rule changed, or removed (removeCondition). */
  | { editPayeeRule: string; operator: RuleOperator; operand: string }
  | { removePayeeRule: string }
  /** The payees of transactions its rules match, renamed to it (desktop's "Rename existing transactions"). */
  | { renameExisting: string }
  /** The category it fills in, or none. */
  | { payeeCategory: string; categoryId: string | null };

const KINDS = [
  'renamePayee',
  'hidePayee',
  'addPayeeRule',
  'editPayeeRule',
  'removePayeeRule',
  'renameExisting',
  'payeeCategory',
] as const;

type PayeeOutcome = { facts: Fact[]; label: string; done: PayeeDone } | { done: PayeeDone | null };

/** Spaces aside, "Transfer:" in any case. */
const isTransferName = (name: string) => name.replace(/ /g, '').toLowerCase().startsWith('transfer:');

/** Why desktop won't take `name` for a payee; null when it will. */
export function payeeNameProblem(name: string): string | null {
  if (!name.trim()) return 'The payee must have a name';
  if (isTransferName(name)) return 'Transfer payees are named for their accounts';
  return null;
}

/**
 * The payees `payeeId`'s rules would rename in the transactions already entered: payees of transactions, entered or scheduled, that a rule matches.
 * Transfer payees are never renamed.
 */
export function renamedByRules(entities: ReadonlyMap<string, Entity>, payeeId: string): Entity[] {
  const all = [...entities.values()].filter((e) => !e.isTombstone);
  const rules = all.filter((e) => e.entityType === 'payeeStringCondition' && e.parentPayeeId === payeeId);
  if (!rules.length) return [];
  const used = new Set(
    all.filter((e) => e.entityType === 'transaction' || e.entityType === 'scheduledTransaction').map((t) => t.payeeId),
  );
  return all.filter(
    (e) =>
      e.entityType === 'payee' &&
      e.entityId !== payeeId &&
      used.has(e.entityId) &&
      !isTransferPayee(e.entityId) &&
      rules.some((r) => ruleMatches(r, text(e.name))),
  );
}

function payeeFacts(c: Ctx, change: PayeeChange, ids: { entityId(): string }): PayeeOutcome {
  const nothing = (done: PayeeDone | null = null): PayeeOutcome => ({ done });
  const live = (id: string) => {
    const e = c.live(id);
    return e?.entityType === 'payee' && !isTransferPayee(e.entityId) ? e : undefined;
  };
  /** A live rule and the payee it belongs to. */
  const rule = (id: string) => {
    const r = c.live(id);
    const payee = r?.entityType === 'payeeStringCondition' ? live(String(r.parentPayeeId)) : undefined;
    return r && payee ? { rule: r, payee } : undefined;
  };
  const ruleOf = (r: Entity) => ({
    operator: r.operator as RuleOperator,
    operand: text(r.operand),
    payeeId: String(r.parentPayeeId),
  });

  if ('hidePayee' in change) {
    const p = live(change.hidePayee);
    if (!p || (p.enabled === false) === change.hidden) return nothing();
    return {
      facts: [{ key: p.entityId, field: 'payeeEnabled', before: p.enabled !== false, after: !change.hidden }],
      label: `${change.hidden ? 'Hid' : 'Showed'} payee ${text(p.name)}`,
      done: change.hidden ? 'payee-hidden' : 'payee-shown',
    };
  }

  if ('addPayeeRule' in change || 'editPayeeRule' in change) {
    const operand = change.operand.trim();
    if (!operand || !RULE_OPERATORS.includes(change.operator)) return nothing('payee-rule-invalid');
    if ('addPayeeRule' in change) {
      const p = live(change.addPayeeRule);
      if (!p) return nothing();
      const after = { operator: change.operator, operand, payeeId: p.entityId };
      return {
        facts: [{ key: ids.entityId(), field: 'payeeRule', before: null, after }],
        label: `Added a rule to payee ${text(p.name)}`,
        done: 'payee-rule-saved',
      };
    }
    const r = rule(change.editPayeeRule);
    if (!r) return nothing();
    const before = ruleOf(r.rule);
    if (before.operator === change.operator && before.operand === operand) return nothing();
    return {
      facts: [
        { key: r.rule.entityId, field: 'payeeRule', before, after: { ...before, operator: change.operator, operand } },
      ],
      label: `Changed a rule of payee ${text(r.payee.name)}`,
      done: 'payee-rule-saved',
    };
  }

  if ('removePayeeRule' in change) {
    const r = rule(change.removePayeeRule);
    if (!r) return nothing();
    return {
      facts: [{ key: r.rule.entityId, field: 'payeeRule', before: ruleOf(r.rule), after: null }],
      label: `Removed a rule of payee ${text(r.payee.name)}`,
      done: 'payee-rule-removed',
    };
  }

  if ('renameExisting' in change) {
    const p = live(change.renameExisting);
    if (!p) return nothing();
    const renamed = renamedByRules(c.replica.entities, p.entityId);
    if (!renamed.length) return nothing('payees-none-to-rename');
    // Each payee is renamed to this one as desktop's renamePayee does, which combines the two.
    const facts: Fact[] = [];
    for (const q of renamed) {
      const out = payeeFacts(c, { renamePayee: q.entityId, name: text(p.name) }, ids);
      if (!('facts' in out)) return nothing(out.done);
      facts.push(...out.facts);
    }
    const what = renamed.length === 1 ? `payee ${text(renamed[0].name)}` : `${renamed.length} payees`;
    return { facts, label: `Renamed ${what} to ${text(p.name)}`, done: 'payees-renamed' };
  }

  if ('payeeCategory' in change) {
    const p = live(change.payeeCategory);
    const to = change.categoryId;
    if (!p || (to !== null && !isIncome(to) && c.live(to)?.entityType !== 'category')) return nothing();
    const before = (p.autoFillCategoryId as string | null | undefined) ?? null;
    if (before === to) return nothing();
    return {
      facts: [{ key: p.entityId, field: 'payeeCategory', before, after: to }],
      label: `Changed the category payee ${text(p.name)} fills in`,
      done: 'payee-category-saved',
    };
  }

  const p = live(change.renamePayee);
  const name = change.name.trim();
  const old = text(p?.name);
  if (!p || name === old) return nothing();
  if (payeeNameProblem(name)) return nothing('payee-name-invalid');
  // A payee is found by name in any case; a change of case is a plain rename.
  const target = [...c.replica.entities.values()].find(
    (e) =>
      e.entityType === 'payee' &&
      !e.isTombstone &&
      e.entityId !== p.entityId &&
      text(e.name).toLowerCase() === name.toLowerCase(),
  );
  if (target && isTransferPayee(target.entityId)) return nothing('payee-name-invalid');
  const facts: Fact[] = [];
  if (target) {
    // Combining moves the transactions, rules and locations (combinePayee). YNAB 4's split lines have no
    // payee; one that has (written by another app) would be left pointing at a removed payee, so that is left to desktop.
    if (payeeUsedBySplit(c, p.entityId)) return nothing('payee-on-desktop');
    facts.push({ key: p.entityId, field: 'payeeCombined', before: null, after: target.entityId });
  } else facts.push({ key: p.entityId, field: 'payeeName', before: old, after: name });

  // Then its import rules: no other payee renames the old name any more, and the payee kept does, unless its name or
  // a rule of its own already matches it (renamePayee, getPayeesWithEquivalentRenameRule, shouldApplyRuleByName).
  // A change of case is no rename to remember.
  const kept = target ?? p;
  if (old.toLowerCase() !== name.toLowerCase()) {
    for (const r of payeeRulesOf(c, null)) {
      if (r.parentPayeeId === kept.entityId || r.parentPayeeId === p.entityId) continue;
      if (r.operator === 'Is' && text(r.operand).toLowerCase() === old.toLowerCase())
        facts.push({
          key: r.entityId,
          field: 'payeeRule',
          before: { operand: text(r.operand), payeeId: String(r.parentPayeeId) },
          after: null,
        });
    }
    const rules = [...payeeRulesOf(c, kept.entityId), ...(target ? payeeRulesOf(c, p.entityId) : [])];
    if (!rules.some((r) => ruleMatches(r, old)))
      facts.push({
        key: ids.entityId(),
        field: 'payeeRule',
        before: null,
        after: { operand: old, payeeId: kept.entityId },
      });
  }
  if (target) return { facts, label: `Combined payee ${old} into ${text(target.name)}`, done: 'payee-combined' };
  return { facts, label: `Renamed payee ${old} to ${name}`, done: 'payee-saved' };
}

export const payeeChanges = together(KINDS, ({ c, ids }, change: PayeeChange) => payeeFacts(c, change, ids));
