// Edit Payees: the budget's payees by name, as desktop's Payee Settings lists them, with a search, and what picking a
// payee fills in. Tap one to rename it, to combine it into another by giving it that one's name, to hide it from the
// payee list, to choose the category it fills in, or to edit the rules that rename imported payees to it. Hidden payees
// are listed last, to show again. Transfer payees are named for their accounts, so they aren't listed.
import { useRef, useState } from 'react';
import { type Autofill, type Change, RULE_OPERATORS } from '../../../engine/budget/changes';
import {
  type Categorization,
  type Category,
  type Payee,
  PAYEE_MODE_WORDS,
  type PayeeMode,
  type PayeeRuleRow,
  type RuleOperator,
} from '../../../engine/budget/model';
import { renamedBy, renameOf } from '../../../engine/edit';
import { ActionSheet, type IosNavStack, type IosSheet, Section, useElementEvent, CloseButton } from '../../kit';
import { SearchBox } from '../../kit';

/** Keeps how a payee fills in its category, or says why it couldn't; '' when kept. */
export type SetPayeeMode = (payeeId: string, mode: PayeeMode | null) => Promise<string>;

/** Combining payees, to confirm first: it can't be undone. */
type Confirm = { title: string; action: string; change: Change };

export function EditPayeesSheet({
  payees,
  hidden,
  categories,
  autofill: startAutofill,
  onAutofill,
  onChange,
  onMode,
  onClose,
}: {
  payees: Payee[];
  hidden: Payee[];
  /** The categories a payee can fill in. */
  categories: Category[];
  autofill: Autofill;
  /** Keeps the autofill choices, with the budget too. */
  onAutofill: (a: Autofill) => void;
  onChange: (change: Change) => void;
  /** Keeps how a payee fills in its category, beside the budget for every device. */
  onMode: SetPayeeMode;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [autofill, setAutofill] = useState(startAutofill);
  const fill = (patch: Partial<Autofill>) => {
    const next = { ...autofill, ...patch };
    setAutofill(next);
    onAutofill(next);
  };
  const fillSwitch = (key: keyof Autofill, label: string) => (
    <label className="ios-row">
      <span className="ios-row-label grow">{label}</span>
      <input
        type="checkbox"
        {...{ switch: '' }}
        role="switch"
        aria-checked={autofill[key]}
        checked={autofill[key]}
        onChange={(e) => fill({ [key]: e.currentTarget.checked })}
      />
    </label>
  );
  useElementEvent(sheet, 'closed', onClose);
  useElementEvent(nav, 'pop', () => setOpen(null));
  /** Makes the change, then goes back to the list. */
  const change = (c: Change) => {
    onChange(c);
    setConfirm(null);
    setOpen(null);
  };
  const q = query.trim().toLowerCase();
  const found = (list: Payee[]) => (q ? list.filter((p) => p.name.toLowerCase().includes(q)) : list);
  const all = [...payees, ...hidden];
  const payee = open ? all.find((p) => p.id === open) : undefined;
  const row = (p: Payee) => (
    <button type="button" key={p.id} className="ios-row" onClick={() => setOpen(p.id)}>
      <span className="ios-row-label grow">{p.name}</span>
      <Chevron />
    </button>
  );
  return (
    <ios-sheet ref={sheet} label="Edit Payees">
      <ios-nav-stack ref={nav}>
        <CloseButton />
        <ios-page heading="Edit Payees">
          <div className="ios-page-body">
            <SearchBox value={query} label="Search payees" onInput={setQuery} />
            {found(payees).length > 0 && <Section>{found(payees).map(row)}</Section>}
            {found(hidden).length > 0 && <Section title="Hidden Payees">{found(hidden).map(row)}</Section>}
            {q && !found(all).length && <p className="ios-section-footer">No payee matches “{query.trim()}”.</p>}
            {!q && (
              <>
                <Section title="Autofill">
                  {fillSwitch('category', 'Category')}
                  {fillSwitch('memo', 'Memo')}
                  {fillSwitch('amount', 'Amount')}
                </Section>
                <p className="ios-section-footer">
                  What picking a payee fills in, from the last transaction entered with it. Memo and amount fill in only
                  new transactions.
                </p>
              </>
            )}
          </div>
        </ios-page>
        {payee && (
          <PayeePage
            key={payee.id}
            payee={payee}
            others={all.filter((p) => p.id !== payee.id)}
            hidden={hidden.includes(payee)}
            categories={categories}
            onChange={onChange}
            onMode={onMode}
            onDone={change}
            onConfirm={setConfirm}
          />
        )}
      </ios-nav-stack>
      <ActionSheet
        open={confirm !== null}
        title={confirm?.title}
        action={confirm?.action ?? ''}
        onAction={() => confirm && change(confirm.change)}
        onCancel={() => setConfirm(null)}
      />
    </ios-sheet>
  );
}

/**
 * One payee. `onChange` keeps a change and stays on the page (a rule, the category); `onDone` keeps one and goes back
 * to the list (a rename or combine, hiding, Rename Existing), since the payee may be gone or moved.
 */
function PayeePage({
  payee,
  others,
  hidden,
  categories,
  onChange,
  onMode,
  onDone,
  onConfirm,
}: {
  payee: Payee;
  others: Payee[];
  hidden: boolean;
  categories: Category[];
  onChange: (change: Change) => void;
  onMode: SetPayeeMode;
  onDone: (change: Change) => void;
  onConfirm: (c: Confirm) => void;
}) {
  const [name, setName] = useState(payee.name);
  const n = name.trim();
  // Another payee's name, in any case, combines the two, as desktop does.
  const made = renameOf(payee, name, others);
  const problem = made && 'problem' in made ? made.problem : null;
  const into = made && 'into' in made ? made.into : null;
  // Desktop's Rename Existing renames the payees of transactions the rules match.
  const renamed = renamedBy(payee, others);
  const category = categories.find((c) => c.id === payee.autoFillCategoryId);
  const mode = payee.categorization ?? 'history';
  // "Always the same" chosen before the payee has a category: the one picked next is it.
  const [always, setAlways] = useState(false);
  const [modeProblem, setModeProblem] = useState('');
  const setMode = async (to: PayeeMode | null) => {
    setModeProblem('');
    setModeProblem(await onMode(payee.id, to));
  };
  const chooseMode = (to: Categorization) => {
    setAlways(to === 'fixed' && !category);
    if (to === mode) return;
    if (to === 'history') void setMode(null);
    else if (to === 'none') void setMode({ mode: 'none' });
    else if (category) void setMode({ mode: 'fixed', categoryId: category.id });
  };
  const pickCategory = (id: string | null) => {
    setAlways(false);
    if (id && (always || mode === 'fixed')) return void setMode({ mode: 'fixed', categoryId: id });
    if (mode === 'fixed') void setMode(null);
    onChange({ payeeCategory: payee.id, categoryId: id });
  };
  const shownMode = always ? 'fixed' : mode;
  const groups = [...new Set(categories.map((c) => c.group))];
  return (
    <ios-page heading={payee.name}>
      <div className="ios-page-body">
        <Section>
          <input
            className="ios-row ios-field"
            value={name}
            placeholder="Payee Name"
            aria-label="Payee Name"
            autoComplete="off"
            enterKeyHint="done"
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Section>
        {n && problem && <p className="ios-section-footer">{problem}</p>}
        <Section>
          <button
            type="button"
            className="ios-row tinted"
            disabled={!made || 'problem' in made}
            onClick={() => {
              if (!made || 'problem' in made) return;
              if (into)
                onConfirm({
                  title: `Combine “${payee.name}” into “${into.name}”? Its transactions, entered and scheduled, move to “${into.name}”, and “${payee.name}” is removed. This can’t be undone.`,
                  action: 'Combine Payees',
                  change: made.change,
                });
              else onDone(made.change);
            }}
          >
            {into ? `Combine with ${into.name}` : 'Rename Payee'}
          </button>
        </Section>
        <p className="ios-section-footer">
          Its transactions keep it under the new name, and YNAB4 renames “{payee.name}” to it when importing.
        </p>
        <Section>
          <label className="ios-row">
            <span className="ios-row-label grow">{PAYEE_MODE_WORDS.title}</span>
            <span className="ios-row-value">{PAYEE_MODE_WORDS[shownMode]}</span>
            <select
              className="ios-overlay"
              value={shownMode}
              aria-label={PAYEE_MODE_WORDS.title}
              onChange={(e) => chooseMode(e.currentTarget.value as Categorization)}
            >
              {(['history', 'fixed', 'none'] as const).map((m) => (
                <option key={m} value={m}>
                  {PAYEE_MODE_WORDS[m]}
                </option>
              ))}
            </select>
          </label>
          {shownMode !== 'none' && (
            <label className="ios-row">
              <span className="ios-row-label grow">Category</span>
              <span className="ios-row-value">{category?.name ?? (always ? 'Choose' : 'None')}</span>
              <select
                className="ios-overlay"
                value={category?.id ?? ''}
                aria-label="Category"
                onChange={(e) => pickCategory(e.currentTarget.value || null)}
              >
                <option value="">None</option>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {categories
                      .filter((c) => c.group === g)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
        </Section>
        {modeProblem && (
          <p className="entry-save-error" role="alert">
            {modeProblem}
          </p>
        )}
        <p className="ios-section-footer">
          {shownMode === 'none'
            ? 'Picking the payee fills in no category.'
            : 'Filled in as the payee is picked, where autofill fills in a category.'}
        </p>
        <RulesSection payee={payee} onChange={onChange} />
        {payee.rules.length > 0 && (
          <>
            <Section>
              <button
                type="button"
                className="ios-row tinted"
                disabled={!renamed.length}
                onClick={() =>
                  onConfirm({
                    title: `Rename ${renamed.map((q) => `“${q.name}”`).join(', ')} to “${payee.name}”? Their transactions, entered and scheduled, move to “${payee.name}”, and ${renamed.length === 1 ? 'that payee is' : 'those payees are'} removed. This can’t be undone.`,
                    action: 'Rename Transactions',
                    change: { renameExisting: payee.id },
                  })
                }
              >
                Rename Existing Transactions
              </button>
            </Section>
            <p className="ios-section-footer">
              {renamed.length
                ? `Renames the transactions whose payee these rules match to “${payee.name}”.`
                : 'No other payee’s transactions match these rules.'}
            </p>
          </>
        )}
        <Section>
          <button
            type="button"
            className="ios-row tinted"
            onClick={() => onDone({ hidePayee: payee.id, hidden: !hidden })}
          >
            {hidden ? 'Show Payee' : 'Hide Payee'}
          </button>
        </Section>
        <p className="ios-section-footer">
          {hidden
            ? 'Shown again, it is suggested as you enter a payee.'
            : 'A hidden payee keeps its transactions; it is no longer suggested as you enter a payee.'}
        </p>
      </div>
    </ios-page>
  );
}

/**
 * Desktop's "Rename imported transactions to <payee> if payee:" list. A rule is kept as its text is finished; one left
 * blank is removed, as desktop drops blank rules. A new rule waits until it has text.
 */
function RulesSection({ payee, onChange }: { payee: Payee; onChange: (change: Change) => void }) {
  const [adding, setAdding] = useState<RuleOperator | null>(null);
  const ruleRows = (
    rule: Pick<PayeeRuleRow, 'operator' | 'operand'>,
    label: string,
    set: (operator: RuleOperator, operand: string) => void,
    remove: () => void,
  ) => (
    <>
      <label className="ios-row">
        <span className="ios-row-label grow">{label}</span>
        <span className="ios-row-value">{rule.operator}</span>
        <select
          className="ios-overlay"
          value={rule.operator}
          aria-label={`${label}: how it matches`}
          onChange={(e) => set(e.currentTarget.value as RuleOperator, rule.operand)}
        >
          {RULE_OPERATORS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
      {/* Keyed by the text kept, so a refused change shows the rule as it still is. */}
      <RuleText
        key={rule.operand}
        operand={rule.operand}
        label={`${label}: text`}
        onDone={(text) => {
          if (text) set(rule.operator, text);
          else remove();
        }}
      />
      <button type="button" className="ios-row destructive" onClick={remove}>
        Remove Rule
      </button>
    </>
  );
  return (
    <>
      {payee.rules.map((r, i) => (
        <Section key={r.id} title={i === 0 ? `Rename imported payees to “${payee.name}” if the payee` : undefined}>
          {ruleRows(
            r,
            `Rule ${i + 1}`,
            (operator, operand) => onChange({ editPayeeRule: r.id, operator, operand }),
            () => onChange({ removePayeeRule: r.id }),
          )}
        </Section>
      ))}
      {adding && (
        <Section title={payee.rules.length ? undefined : `Rename imported payees to “${payee.name}” if the payee`}>
          {ruleRows(
            { operator: adding, operand: '' },
            'New Rule',
            (operator, operand) => {
              if (!operand) return setAdding(operator);
              onChange({ addPayeeRule: payee.id, operator, operand });
              setAdding(null);
            },
            () => setAdding(null),
          )}
        </Section>
      )}
      <Section>
        <button
          type="button"
          className="ios-row tinted"
          disabled={adding !== null}
          onClick={() => setAdding('Contains')}
        >
          Add Rename Rule
        </button>
      </Section>
    </>
  );
}

/** A rule's text, kept as it is finished: the field left, or Return. Typing alone changes nothing. */
function RuleText({ operand, label, onDone }: { operand: string; label: string; onDone: (text: string) => void }) {
  const [text, setText] = useState(operand);
  const finish = () => {
    if (text.trim() !== operand) onDone(text.trim());
  };
  return (
    <input
      className="ios-row ios-field"
      value={text}
      placeholder="Payee Text"
      aria-label={label}
      autoComplete="off"
      enterKeyHint="done"
      onInput={(e) => setText(e.currentTarget.value)}
      onBlur={finish}
    />
  );
}

function Chevron() {
  return (
    <svg className="rtl-mirror ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        d="M9 4.5l7.5 7.5L9 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
