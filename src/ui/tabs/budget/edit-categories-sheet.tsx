// Edit Categories: what the Edit button opens. The budget's master categories and their categories, arranged as
// desktop's budget screen arranges them: tap a name to rename it, drag a handle to reorder it (a category can be dragged
// into another master category, a master category's handle drags the whole group), and the minus deletes it. The pencil
// opens a row's details (hide, move, add to it). Hidden categories are listed last, to show again. Each change is made
// as it is done; Done only closes the sheet.
import { useRef, useState } from 'react';
import type { Category, CategoryGroup } from '../../../engine/budget/model';
import { categoryNameProblem, type Change, HIDE_CATEGORY, HIDE_GROUP } from '../../../engine/budget/changes';
import type { Saved } from '../../../engine/budget/session';
import {
  ActionSheet,
  Check,
  type IosNavStack,
  type IosSheet,
  Section,
  useElementEvent,
  ConfirmButton,
} from '../../kit';
import { askCategory, askGroup, type Confirm, EditList } from './edit-list';
import { failureWords } from '../../../engine/words/problem';

type Page =
  | { kind: 'category'; id: string }
  | { kind: 'group'; id: string }
  | { kind: 'move'; id: string }
  | { kind: 'addCategory'; masterId: string }
  | { kind: 'addGroup' };

export function EditCategoriesSheet({
  groups,
  hidden,
  asksHide,
  onChange,
  onClose,
  startAt,
}: {
  groups: CategoryGroup[];
  hidden: Category[];
  /** What to ask before a change that hides something still holding money (edit-list.tsx askHide); null asks nothing. */
  asksHide: (change: Change) => Confirm | null;
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
  /** Open on this category's page, the list behind it. */
  startAt?: string;
}) {
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  const [pages, setPages] = useState<Page[]>(startAt ? [{ kind: 'category', id: startAt }] : []);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [problem, setProblem] = useState('');
  useElementEvent(sheet, 'closed', onClose);
  useElementEvent(nav, 'pop', () => setPages((p) => p.slice(0, -1)));
  const push = (page: Page) => {
    setProblem('');
    setPages((p) => [...p, page]);
  };
  const apply = (c: Change) => {
    const saved = onChange(c);
    if (saved?.saved === false) {
      setProblem(failureWords(saved.problem));
      return false;
    }
    setProblem('');
    return true;
  };
  /** Makes the change, then goes back to the list. */
  const change = (c: Change) => {
    const ask = asksHide(c);
    if (ask) setConfirm(ask);
    else settle(c);
  };
  const settle = (c: Change) => {
    setConfirm(null);
    if (apply(c)) setPages([]);
  };
  // The question about the money (askHide) is asked once: either answer is made as it is.
  const answer = confirm?.safe ? settle : change;
  const groupOf = (id: string) => groups.find((g) => g.categories.some((c) => c.id === id));
  return (
    <ios-sheet ref={sheet} label="Edit Categories">
      <ios-nav-stack ref={nav}>
        <ConfirmButton label="Done" onClick={() => sheet.current?.requestClose()} />
        <ios-page heading="Edit Categories">
          <div className="ios-page-body edit-categories">
            {problem && (
              <p className="entry-save-error" role="alert">
                {problem}
              </p>
            )}
            <EditList
              groups={groups}
              entered
              onChange={apply}
              onAsk={setConfirm}
              onInfo={(kind, id) => push({ kind, id })}
            />
            <div className="ios-group">
              <button type="button" className="ios-row tinted" onClick={() => push({ kind: 'addGroup' })}>
                Add Group
              </button>
            </div>
            {hidden.length > 0 && (
              <Section title="Hidden Categories">
                {hidden.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    className="ios-row"
                    onClick={() => push({ kind: 'category', id: c.id })}
                  >
                    <span className="ios-row-label grow">{c.name}</span>
                    <Chevron />
                  </button>
                ))}
              </Section>
            )}
          </div>
        </ios-page>
        {pages.map((p, i) => {
          const key = `${i}-${p.kind}`;
          if (p.kind === 'addGroup')
            return (
              <NamePage
                key={key}
                heading="New Group"
                action="Add Group"
                initial=""
                master
                problem={problem}
                onSave={(name) => change({ addGroup: { name } })}
              />
            );
          if (p.kind === 'addCategory')
            return (
              <NamePage
                key={key}
                heading="New Category"
                action="Add Category"
                initial=""
                master={false}
                problem={problem}
                onSave={(name) => change({ addCategory: { name, masterId: p.masterId } })}
              />
            );
          if (p.kind === 'group') {
            const g = groups.find((x) => x.id === p.id);
            return g ? (
              <GroupPage
                key={key}
                group={g}
                problem={problem}
                onChange={change}
                onConfirm={setConfirm}
                onAdd={() => push({ kind: 'addCategory', masterId: g.id })}
              />
            ) : null;
          }
          if (p.kind === 'move') {
            const from = groupOf(p.id);
            return from ? (
              <MovePage
                key={key}
                groups={groups.filter((g) => g.debt === from.debt)}
                current={from.id}
                problem={problem}
                onPick={(masterId) => change({ moveCategory: p.id, masterId, before: null })}
              />
            ) : null;
          }
          const shown = groupOf(p.id);
          const c = shown?.categories.find((x) => x.id === p.id) ?? hidden.find((x) => x.id === p.id);
          return c ? (
            <CategoryPage
              key={key}
              category={c}
              group={shown ?? null}
              problem={problem}
              onChange={change}
              onConfirm={setConfirm}
              onMove={() => push({ kind: 'move', id: c.id })}
            />
          ) : null;
        })}
      </ios-nav-stack>
      <ActionSheet
        open={confirm !== null}
        title={confirm?.title}
        action={confirm?.action ?? ''}
        safe={confirm?.safe}
        other={confirm?.hide && { label: confirm.hide.label, run: () => confirm.hide && answer(confirm.hide.change) }}
        onAction={() => confirm && answer(confirm.change)}
        onCancel={() => setConfirm(null)}
      />
    </ios-sheet>
  );
}

/** A name to give: a new category's or master category's, or a new name for one. */
function NamePage({
  heading,
  action,
  initial,
  master,
  problem: saveProblem,
  onSave,
}: {
  heading: string;
  action: string;
  initial: string;
  master: boolean;
  problem: string;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const problem = categoryNameProblem(name, master);
  const unchanged = name.trim() === initial.trim();
  return (
    <ios-page heading={heading}>
      <div className="ios-page-body">
        <Section>
          <input
            className="ios-row ios-field"
            value={name}
            placeholder={master ? 'Group Name' : 'Category Name'}
            aria-label="Name"
            autoComplete="off"
            enterKeyHint="done"
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Section>
        {name.trim() && problem && <p className="ios-section-footer">{problem}</p>}
        {saveProblem && (
          <p className="entry-save-error" role="alert">
            {saveProblem}
          </p>
        )}
        <Section>
          <button
            type="button"
            className="ios-row tinted"
            disabled={Boolean(problem) || unchanged}
            onClick={() => onSave(name.trim())}
          >
            {action}
          </button>
        </Section>
      </div>
    </ios-page>
  );
}

function CategoryPage({
  category,
  group,
  problem: saveProblem,
  onChange,
  onConfirm,
  onMove,
}: {
  category: Category;
  group: CategoryGroup | null;
  problem: string;
  onChange: (change: Change) => void;
  onConfirm: (c: Confirm) => void;
  onMove: () => void;
}) {
  const [name, setName] = useState(category.name);
  const hidden = group === null;
  const problem = categoryNameProblem(name, false);
  // Desktop renames neither a hidden category nor one of Pre-YNAB Debt's, which are named for their accounts.
  const fixed = hidden || group.debt;
  return (
    <ios-page heading={category.name}>
      <div className="ios-page-body">
        <Section>
          <input
            className="ios-row ios-field"
            value={name}
            disabled={fixed}
            placeholder="Category Name"
            aria-label="Category Name"
            autoComplete="off"
            enterKeyHint="done"
            onInput={(e) => setName(e.currentTarget.value)}
          />
          {!hidden && (
            <button type="button" className="ios-row" onClick={onMove}>
              <span className="ios-row-label grow">Group</span>
              <span className="ios-row-value">{group.name}</span>
            </button>
          )}
        </Section>
        {name.trim() && problem && <p className="ios-section-footer">{problem}</p>}
        {saveProblem && (
          <p className="entry-save-error" role="alert">
            {saveProblem}
          </p>
        )}
        {!fixed && (
          <Section>
            <button
              type="button"
              className="ios-row tinted"
              disabled={Boolean(problem) || name.trim() === category.name}
              onClick={() => onChange({ editCategory: category.id, set: { name: name.trim() } })}
            >
              Rename Category
            </button>
          </Section>
        )}
        <Section>
          <button
            type="button"
            className="ios-row tinted"
            onClick={() => onChange({ editCategory: category.id, set: { hidden: !hidden } })}
          >
            {hidden ? 'Show Category' : HIDE_CATEGORY}
          </button>
        </Section>
        {!group?.debt && (
          <Section>
            <button
              type="button"
              className="ios-row destructive"
              onClick={() => onConfirm(askCategory(category, !hidden))}
            >
              Delete Category
            </button>
          </Section>
        )}
      </div>
    </ios-page>
  );
}

function GroupPage({
  group,
  problem: saveProblem,
  onChange,
  onConfirm,
  onAdd,
}: {
  group: CategoryGroup;
  problem: string;
  onChange: (change: Change) => void;
  onConfirm: (c: Confirm) => void;
  onAdd: () => void;
}) {
  const [name, setName] = useState(group.name);
  const problem = categoryNameProblem(name, true);
  return (
    <ios-page heading={group.name}>
      <div className="ios-page-body">
        <Section>
          <input
            className="ios-row ios-field"
            value={name}
            disabled={group.debt}
            placeholder="Group Name"
            aria-label="Group Name"
            autoComplete="off"
            enterKeyHint="done"
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </Section>
        {name.trim() && problem && !group.debt && <p className="ios-section-footer">{problem}</p>}
        {saveProblem && (
          <p className="entry-save-error" role="alert">
            {saveProblem}
          </p>
        )}
        {!group.debt && (
          <Section>
            <button
              type="button"
              className="ios-row tinted"
              disabled={Boolean(problem) || name.trim() === group.name}
              onClick={() => onChange({ editGroup: group.id, set: { name: name.trim() } })}
            >
              Rename Group
            </button>
          </Section>
        )}
        {!group.debt && (
          <Section>
            <button type="button" className="ios-row tinted" onClick={onAdd}>
              Add Category
            </button>
          </Section>
        )}
        <Section>
          <button
            type="button"
            className="ios-row tinted"
            onClick={() => onChange({ editGroup: group.id, set: { hidden: true } })}
          >
            {HIDE_GROUP}
          </button>
        </Section>
        {!group.debt && (
          <Section>
            <button type="button" className="ios-row destructive" onClick={() => onConfirm(askGroup(group))}>
              Delete Group
            </button>
          </Section>
        )}
      </div>
    </ios-page>
  );
}

/** The master categories a category can move to; it goes to the end of the one picked. */
function MovePage({
  groups,
  current,
  problem,
  onPick,
}: {
  groups: CategoryGroup[];
  current: string;
  problem: string;
  onPick: (masterId: string) => void;
}) {
  return (
    <ios-page heading="Group">
      <div className="ios-page-body">
        {problem && (
          <p className="entry-save-error" role="alert">
            {problem}
          </p>
        )}
        <Section>
          {groups.map((g) => (
            <button type="button" key={g.id} className="ios-row" onClick={() => g.id !== current && onPick(g.id)}>
              <span className="ios-row-label grow">{g.name}</span>
              {g.id === current && <Check />}
            </button>
          ))}
        </Section>
      </div>
    </ios-page>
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
