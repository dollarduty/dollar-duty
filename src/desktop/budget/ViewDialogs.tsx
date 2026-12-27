// Custom views' dialogs (engine/budget/plan/custom-views.ts), as new YNAB's: New Custom View and Edit Custom View (a name and
// the categories to list), and Manage Views (the chips' order, and each view's Edit and Delete). Saved for every device
// of the budget (OpenBudget.setViews); a refusal (offline, Dropbox) is shown in the dialog and nothing changed.
//
// Past YNAB's: a group's box takes the whole group, so a category added to it later is in the view too; the list can be
// searched; a new view starts from the categories picked in the table; and Manage Views reorders by keyboard as well as
// by dragging.
import { useId, useMemo, useState } from 'react';
import {
  type CustomView,
  type CustomViewValue,
  customViewId,
  FILTERS,
  type FilterId,
  newViewId,
  VIEW_NAME_MAX,
  VIEW_WORDS,
  type ViewChoice,
  viewCategories,
  viewChoice,
  viewProblem,
} from '../../engine/budget/plan';
import { useOpenBudget, useView } from '../data/context';
import { Button, Dialog, IconButton, Paragraph, SortableList, Stack, TextField } from '../kit';
import { categoryMatches } from '../model/category-search';
import { desktopFilters } from './BudgetFilter';
import { failureWords } from '../model/sync-note';

const failed = (e: unknown) => failureWords(e);

/** What a view takes as the dialog edits it: whole groups, and categories besides. */
interface Picks {
  groups: Set<string>;
  categories: Set<string>;
}

/**
 * Ticks or unticks a group's box: ticked, the whole group (its own categories need not be named too); unticked, none of it.
 * test/budget/custom-views.test.ts
 */
export function toggleGroup(p: Picks, group: { id: string; categories: { id: string }[] }): Picks {
  const groups = new Set(p.groups);
  const categories = new Set(p.categories);
  for (const c of group.categories) categories.delete(c.id);
  if (groups.has(group.id)) groups.delete(group.id);
  else groups.add(group.id);
  return { groups, categories };
}

/** Ticks or unticks a category: unticked from a whole group, the group gives way to its other categories, named one by one. */
export function toggleCategory(p: Picks, group: { id: string; categories: { id: string }[] }, id: string): Picks {
  const groups = new Set(p.groups);
  const categories = new Set(p.categories);
  if (groups.has(group.id)) {
    groups.delete(group.id);
    for (const c of group.categories) if (c.id !== id) categories.add(c.id);
  } else if (categories.has(id)) categories.delete(id);
  else categories.add(id);
  return { groups, categories };
}

/** A checkbox that can be ticked, unticked or partly ticked (a group with some of its categories). */
function Check({
  checked,
  mixed,
  label,
  title,
  onChange,
}: {
  checked: boolean;
  mixed?: boolean;
  label: string;
  title?: string;
  onChange: () => void;
}) {
  return (
    <label className="dd-view-check" title={title}>
      <input
        type="checkbox"
        checked={checked}
        ref={(el) => {
          if (el) el.indeterminate = !checked && !!mixed;
        }}
        onChange={onChange}
      />
      <span>{label}</span>
    </label>
  );
}

/** New Custom View, or with `editing`, Edit Custom View. `preset`: the categories picked in the table, ticked to start with. */
export function ViewEditor({
  editing,
  preset = [],
  onSaved,
  onClose,
}: {
  editing?: CustomView;
  preset?: readonly string[];
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const view = useView();
  const open = useOpenBudget();
  const nameId = useId();
  const [name, setName] = useState(editing?.name ?? '');
  const [picks, setPicks] = useState<Picks>(() => ({
    groups: new Set(editing?.groups ?? []),
    categories: new Set(
      editing?.categories ?? preset.filter((id) => view.groups.some((g) => g.categories.some((c) => c.id === id))),
    ),
  }));
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState(false);
  const count =
    viewCategories({ groups: [...picks.groups], categories: [...picks.categories] }, view.groups).size +
    [...picks.groups].filter((id) => view.groups.find((g) => g.id === id)?.categories.length === 0).length;
  const others = view.customViews.views.filter((v) => v.id !== editing?.id);
  const listed = view.groups
    .map((g) => ({ g, shown: g.categories.filter((c) => categoryMatches(search, g.name, c.name)) }))
    .filter(
      ({ g, shown }) =>
        shown.length > 0 || (!search.trim() && g.categories.length === 0) || categoryMatches(search, g.name, ''),
    );

  const save = async () => {
    const refused = viewProblem(name, count, others);
    if (refused) return setProblem(refused);
    const id = editing?.id ?? newViewId(Math.random);
    const value: CustomViewValue = { name: name.trim(), groups: [...picks.groups], categories: [...picks.categories] };
    setBusy(true);
    setProblem('');
    try {
      await open.setViews({ views: { [id]: value } });
      onSaved(id);
    } catch (e) {
      setBusy(false);
      setProblem(failed(e));
    }
  };
  const remove = async () => {
    if (!editing) return;
    setBusy(true);
    setProblem('');
    try {
      await open.setViews({ views: { [editing.id]: null } });
      onClose();
    } catch (e) {
      setBusy(false);
      setDeleting(false);
      setProblem(failed(e));
    }
  };

  return (
    <Dialog
      title={editing ? VIEW_WORDS.editTitle : VIEW_WORDS.newTitle}
      width={520}
      onClose={busy ? () => undefined : onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <Stack style={{ gap: 12 }}>
          <Paragraph style={{ margin: 0 }}>{VIEW_WORDS.intro}</Paragraph>
          <Stack style={{ gap: 4 }}>
            <label htmlFor={nameId} className="dd-view-label">
              {VIEW_WORDS.name}
            </label>
            <TextField
              id={nameId}
              autoFocus
              value={name}
              onChange={setName}
              maxLength={VIEW_NAME_MAX}
              placeholder={VIEW_WORDS.namePlaceholder}
              disabled={busy}
            />
          </Stack>
          <Stack row align="center" justify="space-between" gap={8}>
            <span className="dd-view-label">{VIEW_WORDS.pick}</span>
            <span className="dd-view-count" role="status">
              {count} {count === 1 ? 'category' : 'categories'}
            </span>
          </Stack>
          <TextField
            aria-label="Search categories"
            placeholder="Search categories"
            value={search}
            onChange={setSearch}
            disabled={busy}
          />
          <fieldset className="dd-view-picks" disabled={busy} aria-label="Categories to include">
            {listed.map(({ g, shown }) => {
              const whole = picks.groups.has(g.id);
              const some = g.categories.some((c) => picks.categories.has(c.id));
              return (
                <div key={g.id} className="dd-view-group">
                  <Check
                    checked={whole}
                    mixed={some}
                    label={g.name}
                    title={VIEW_WORDS.wholeGroup}
                    onChange={() => setPicks((p) => toggleGroup(p, g))}
                  />
                  {shown.map((c) => (
                    <div key={c.id} className="dd-view-cat">
                      <Check
                        checked={whole || picks.categories.has(c.id)}
                        label={c.name}
                        onChange={() => setPicks((p) => toggleCategory(p, g, c.id))}
                      />
                    </div>
                  ))}
                </div>
              );
            })}
            {listed.length === 0 && (
              <Paragraph style={{ margin: 0, color: 'var(--d-muted)' }}>No categories match.</Paragraph>
            )}
          </fieldset>
          {problem && (
            <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
              {problem}
            </Paragraph>
          )}
          <Stack row align="center" gap={8}>
            {editing &&
              (deleting ? (
                <Stack row align="center" gap={8}>
                  <Button isDisabled={busy} onPress={() => setDeleting(false)}>
                    Cancel
                  </Button>
                  <Button variant="primary" isDisabled={busy} onPress={() => void remove()}>
                    Delete
                  </Button>
                </Stack>
              ) : (
                <Button isDisabled={busy} onPress={() => setDeleting(true)}>
                  {VIEW_WORDS.deleteView}
                </Button>
              ))}
            <span style={{ flex: 1 }} />
            <Button isDisabled={busy} onPress={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isDisabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Dialog>
  );
}

/** Moves the `moving` choices before or after `target`, the rest kept in order. */
export function reorder<T>(list: T[], moving: T[], target: T, position: 'before' | 'after'): T[] {
  const rest = list.filter((x) => !moving.includes(x));
  const at = rest.indexOf(target);
  if (at < 0) return list;
  const i = position === 'before' ? at : at + 1;
  return [...rest.slice(0, i), ...moving.filter((x) => list.includes(x)), ...rest.slice(i)];
}

/** Manage Views: every chip but All, in order, dragged (or moved with the keyboard) to reorder; a view's Edit and Delete. */
export function ManageViews({
  targets,
  onEdit,
  onNew,
  onClose,
}: {
  targets: boolean;
  onEdit: (view: CustomView) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const view = useView();
  const open = useOpenBudget();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const { views, order } = view.customViews;
  const filters = desktopFilters(targets);
  // What desktop draws, All aside; the phone's own filters keep their places in the order saved (order, below).
  const shown = useMemo(
    () => order.filter((id) => id !== 'all' && (customViewId(id) !== null || filters.includes(id as FilterId))),
    [order, filters],
  );
  const labelOf = (id: ViewChoice) =>
    views.find((v) => viewChoice(v.id) === id)?.name ?? FILTERS.find((f) => f.id === id)?.label ?? id;

  const run = async (changes: Parameters<typeof open.setViews>[0]) => {
    setBusy(true);
    setProblem('');
    try {
      await open.setViews(changes);
    } catch (e) {
      setProblem(failed(e));
    } finally {
      setBusy(false);
    }
  };
  const move = (moving: ViewChoice[], target: ViewChoice, position: 'before' | 'after') =>
    void run({ order: reorder(order, moving, target, position) });

  return (
    <Dialog title={VIEW_WORDS.manageViews} width={460} onClose={busy ? () => undefined : onClose}>
      <Stack style={{ gap: 12 }}>
        <SortableList
          label={VIEW_WORDS.views}
          items={shown}
          textOf={labelOf}
          onMove={move}
          isDisabled={busy}
          className="dd-manage-views"
          rowClassName="dd-manage-row"
          gripClassName="dd-manage-grip"
        >
          {(id) => {
            const custom = views.find((v) => viewChoice(v.id) === id);
            const label = labelOf(id);
            const at = shown.indexOf(id);
            return (
              <>
                <span className="dd-manage-name">{label}</span>
                {deleting === id && custom ? (
                  <Stack row gap={6}>
                    <Button isDisabled={busy} onPress={() => setDeleting(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      isDisabled={busy}
                      onPress={() => {
                        setDeleting(null);
                        void run({ views: { [custom.id]: null } });
                      }}
                    >
                      Delete
                    </Button>
                  </Stack>
                ) : (
                  <Stack row gap={2}>
                    {/* Up and down, for a reader who would rather not drag; the grip moves by keyboard too (Enter, arrows). */}
                    <IconButton
                      icon="caret"
                      size={10}
                      label={`Move ${label} up`}
                      className="dd-manage-up"
                      isDisabled={busy || at === 0}
                      onPress={() => move([id], shown[at - 1], 'before')}
                    />
                    <IconButton
                      icon="caret"
                      size={10}
                      label={`Move ${label} down`}
                      isDisabled={busy || at === shown.length - 1}
                      onPress={() => move([id], shown[at + 1], 'after')}
                    />
                    {custom && (
                      <>
                        <IconButton
                          icon="edit"
                          size={12}
                          label={`${VIEW_WORDS.editView}: ${label}`}
                          isDisabled={busy}
                          onPress={() => onEdit(custom)}
                        />
                        <IconButton
                          icon="trash"
                          size={12}
                          label={`${VIEW_WORDS.deleteView}: ${label}`}
                          isDisabled={busy}
                          onPress={() => setDeleting(id)}
                        />
                      </>
                    )}
                  </Stack>
                )}
              </>
            );
          }}
        </SortableList>
        {problem && (
          <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
            {problem}
          </Paragraph>
        )}
        <Stack row justify="flex-end" gap={8}>
          <Button isDisabled={busy} onPress={onNew}>
            {VIEW_WORDS.newView}
          </Button>
          <Button variant="primary" isDisabled={busy} onPress={onClose}>
            Done
          </Button>
        </Stack>
      </Stack>
    </Dialog>
  );
}

/** Which of the views' dialogs is open; an edit opened from Manage Views goes back to it. */
export type ViewDialog = { kind: 'new' } | { kind: 'edit'; view: CustomView; back?: boolean } | { kind: 'manage' };

export function ViewDialogHost({
  dialog: viewDialog,
  targets,
  picked,
  onDialog,
  onChoose,
}: {
  dialog: ViewDialog | null;
  targets: boolean;
  picked: readonly string[];
  onDialog: (dialog: ViewDialog | null) => void;
  onChoose: (filter: ViewChoice) => void;
}) {
  return (
    <>
      {viewDialog?.kind === 'manage' && (
        <ManageViews
          targets={targets}
          onEdit={(v) => onDialog({ kind: 'edit', view: v, back: true })}
          onNew={() => onDialog({ kind: 'new' })}
          onClose={() => onDialog(null)}
        />
      )}
      {(viewDialog?.kind === 'new' || viewDialog?.kind === 'edit') && (
        <ViewEditor
          key={viewDialog.kind === 'edit' ? viewDialog.view.id : 'new'}
          editing={viewDialog.kind === 'edit' ? viewDialog.view : undefined}
          preset={viewDialog.kind === 'new' ? picked : undefined}
          onSaved={(id) => {
            // A new view is chosen as it is made, as YNAB's is; an edit keeps whatever is chosen.
            if (viewDialog.kind === 'new') onChoose(viewChoice(id));
            onDialog(viewDialog.kind === 'edit' && viewDialog.back ? { kind: 'manage' } : null);
          }}
          onClose={() => onDialog(viewDialog.kind === 'edit' && viewDialog.back ? { kind: 'manage' } : null)}
        />
      )}
    </>
  );
}
