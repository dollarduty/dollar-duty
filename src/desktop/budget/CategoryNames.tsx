// The category column of Actual's budget (budget/SidebarCategory, SidebarGroup): a name with a chevron on hover that
// opens its menu (rename in place, hide or show, delete; a master category also adds a category), and the field a new
// name is typed into. What each sends is the engine's CategoryChange; a name the budget won't take comes back as a
// notification. Pre-YNAB Debt's names are its accounts', so they are not renamed here.
import { memo, type ReactNode, useContext, useEffect, useId, useRef, useState } from 'react';
import { css } from '@emotion/css';
import type { Category, CategoryGroup } from '../../engine/budget/model';
import {
  type Change,
  deleteCategoryWords,
  deleteGroupWords,
  HIDE_CATEGORY,
  HIDE_GROUP,
} from '../../engine/budget/changes';
import { useChange } from '../data/context';
import type { HideOffer } from '../../engine/edit';
import { Button, Confirm, Icon, IconButton, Menu, Popover, Tooltip } from '../kit';
import { NoteEditor } from '../ui/NoteEditor';
import { matchPieces } from '../model/category-search';
import { budgetWords } from '../model/menubar';
import { type NewKind, newNameAfterAdd, newNameCheck, newNameOnLeave, takesCategories } from '../model/new-group';
import { useInspect } from './Inspector';
import { SearchFind } from './search-find';

type Item = { name: string; text: string };

/** The chevron and its menu; shown while the row is hovered, as Actual's are (budget.css .dd-name-btn). */
function NameMenu({
  label,
  items,
  onSelect,
  children,
}: {
  label: string;
  items: Item[];
  onSelect: (name: string, at: HTMLElement | null) => void;
  children?: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <>
      <IconButton
        ref={trigger}
        icon="chevron-down"
        size={10}
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onPress={() => setOpen(true)}
        className="dd-name-btn"
      />
      <Popover triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom start">
        <Menu
          items={items}
          onMenuSelect={(name) => {
            setOpen(false);
            // After the menu has closed and handed focus back to the chevron, so a name field can take it.
            setTimeout(() => onSelect(name, trigger.current), 0);
          }}
        />
      </Popover>
      {children}
    </>
  );
}

/** A name typed in place: Enter or leaving the field keeps it, Escape gives up. */
export function NameInput({
  initial,
  label,
  onDone,
}: {
  initial: string;
  label: string;
  onDone: (name: string | null) => void;
}) {
  const done = useRef(false);
  const end = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: the field opens to type the name
      autoFocus
      aria-label={label}
      defaultValue={initial}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') end(e.currentTarget.value);
        else if (e.key === 'Escape') end(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onBlur={(e) => end(e.currentTarget.value)}
      className={css({
        font: 'inherit',
        fontWeight: 'inherit',
        minWidth: 0,
        flex: 1,
        margin: '0 4px',
        padding: '3px 6px',
        border: `1px solid var(--d-focus)`,
        borderRadius: 4,
        outline: 0,
        background: 'var(--d-card)',
        color: 'var(--d-text)',
      })}
    />
  );
}

/**
 * The field a new group or category is named in, where it will appear: a prompt in it, and Add and Cancel beside it.
 * Enter adds and Escape cancels; leaving it closes it only while it's empty, so a click elsewhere never adds one or loses
 * a name typed (model/new-group.ts). A name the budget won't take says why under the field, and Add stays off. After an
 * add the field closes, one Add making one (newNameAfterAdd); `onAdd` says whether it saved.
 */
export function NewNameField({
  kind,
  taken,
  within,
  onAdd,
  onClose,
}: {
  kind: NewKind;
  taken: readonly string[];
  within?: string;
  onAdd: (name: string) => boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const why = useId();
  const { ready, problem } = newNameCheck(kind, name, taken, within);
  const add = () => {
    if (!ready) return;
    const next = newNameAfterAdd(kind, onAdd(name.trim()));
    if (next === 'close') onClose();
  };
  const prompt = `New ${kind} name`;
  // Opened from a menu, the menu hands focus back to its button as it closes, after the field took it: take it again.
  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!box.current?.contains(document.activeElement)) box.current?.querySelector('input')?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, []);
  return (
    <fieldset
      ref={box}
      className="dd-new-name"
      data-kind={kind}
      aria-label={within ? `New ${kind} in ${within}` : `New ${kind}`}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        if (newNameOnLeave(name) === 'close') onClose();
      }}
    >
      <div className="dd-new-name-line">
        <input
          // biome-ignore lint/a11y/noAutofocus: the field opens to type the name
          autoFocus
          aria-label={prompt}
          placeholder={prompt}
          autoComplete="off"
          value={name}
          aria-invalid={problem ? true : undefined}
          aria-describedby={why}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
            else if (e.key === 'Escape') onClose();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
        <Button variant="primary" isDisabled={!ready} onPress={add}>
          Add
        </Button>
        <Button variant="bare" onPress={onClose}>
          Cancel
        </Button>
      </div>
      {/* Always in the page, so a screen reader hears a problem as it comes. */}
      <div id={why} className="dd-new-name-why" aria-live="polite">
        {problem}
      </div>
    </fieldset>
  );
}

/** Sends a name typed, unless it was left empty or as it was. */
const named = (
  change: (c: Change) => unknown,
  before: string,
  after: string | null,
  make: (name: string) => Change,
) => {
  if (after?.trim() && after.trim() !== before) change(make(after.trim()));
};

const nameText = css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });

/** A name's tooltip, as YNAB 4's: the name, then its note when it has one. */
const nameTip = (name: string, note?: string) => (note ? `${name}\n\n${note}` : name);

/**
 * A category's or group's own note, after its name as YNAB 4's note icon is: always shown while there is a
 * note, its tooltip the note; otherwise only on the row's hover or keyboard focus, to add one. A click opens the note
 * to edit; saving it empty removes it. This is the category's note for every month, apart from a month's own note on the
 * Available pill (BalanceMenu).
 */
export function NameNote({ id, name, note = '' }: { id: string; name: string; note?: string }) {
  const change = useChange();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip text={note || 'Add a note'}>
        <Button
          ref={trigger}
          variant="bare"
          className="dd-name-btn dd-name-note"
          data-note={note ? '' : undefined}
          aria-label={note ? `Note, ${name}` : `Add a note, ${name}`}
          aria-description={note || undefined}
          aria-expanded={open}
          onPress={() => setOpen(true)}
        >
          <Icon name="note" size={12} />
        </Button>
      </Tooltip>
      {open && (
        <NoteEditor
          triggerRef={trigger}
          note={note}
          onSave={(n) => change({ categoryNote: id, note: n })}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** A name with what the budget's search found in it lit (model/category-search.ts matchPieces), as a find in a page is. */
function Found({ name }: { name: string }) {
  const search = useContext(SearchFind);
  if (!search.trim()) return <>{name}</>;
  // biome-ignore lint/suspicious/noArrayIndexKey: the pieces are the name's, in order, and change only with it
  return (
    <>
      {matchPieces(search, name).map(([text, hit], i) =>
        hit ? (
          <mark key={i} className="dd-found">
            {text}
          </mark>
        ) : (
          text
        ),
      )}
    </>
  );
}

/** A hide that waits for an answer about its money, and what it was asked from. */
type Hiding = { offer: HideOffer; at: HTMLElement };

/** Before hiding what still holds money: move it back to be budgeted, or leave it there. */
function HideMoney({
  offer,
  at,
  onChange,
  onClose,
}: Hiding & { onChange: (c: Change) => unknown; onClose: () => void }) {
  const answer = (c: Change) => {
    onClose();
    onChange(c);
  };
  return (
    <Confirm
      triggerRef={{ current: at }}
      message={offer.message}
      other={{ text: offer.keep.text, onPress: () => answer(offer.keep.change) }}
      okText={offer.move.text}
      onConfirm={() => answer(offer.move.change)}
      onCancel={onClose}
    />
  );
}

/** Drawn again only for its own category: its note and menu buttons were most of a row's redraw on a step to another month. */
export const CategoryName = memo(function CategoryName({
  category,
  debt,
  hidden,
}: {
  category: Category;
  debt: boolean;
  hidden: boolean;
}) {
  const change = useChange();
  const { inspect, asksHide } = useInspect();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState<HTMLElement | null>(null);
  const [hiding, setHiding] = useState<Hiding | null>(null);
  const hide = (at: HTMLElement | null) => {
    const offer = asksHide({ category });
    if (offer && at) setHiding({ offer, at });
    else change({ editCategory: category.id, set: { hidden: true } });
  };
  if (renaming)
    return (
      <NameInput
        initial={category.name}
        label="Category name"
        onDone={(n) => {
          setRenaming(false);
          named(change, category.name, n, (name) => ({ editCategory: category.id, set: { name } }));
        }}
      />
    );
  const items: Item[] = [
    // Desktop renames neither a hidden category nor one of Pre-YNAB Debt's.
    ...(hidden || debt ? [] : [{ name: 'rename', text: 'Rename' }]),
    { name: 'target', text: 'Target…' },
    { name: 'hide', text: hidden ? 'Show' : 'Hide' },
    ...(debt ? [] : [{ name: 'delete', text: 'Delete' }]),
  ];
  return (
    <>
      <span className={nameText} title={nameTip(category.name, category.note)}>
        <Found name={category.name} />
      </span>
      {!category.income && <NameNote id={category.id} name={category.name} note={category.note} />}
      <NameMenu
        label={`${category.name} menu`}
        items={items}
        onSelect={(name, at) => {
          if (name === 'rename') setRenaming(true);
          else if (name === 'target') inspect(category.id);
          else if (name === 'hide') hidden ? change({ editCategory: category.id, set: { hidden: false } }) : hide(at);
          else if (name === 'delete') setDeleting(at);
        }}
      />
      {hiding && <HideMoney {...hiding} onChange={change} onClose={() => setHiding(null)} />}
      {deleting && (
        <Confirm
          triggerRef={{ current: deleting }}
          message={deleteCategoryWords(category.name, !hidden)}
          other={
            hidden
              ? undefined
              : {
                  text: HIDE_CATEGORY,
                  onPress: () => {
                    setDeleting(null);
                    hide(deleting);
                  },
                }
          }
          okText="Delete"
          onConfirm={() => {
            setDeleting(null);
            change({ deleteCategory: category.id });
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
});

/** A group's name, its menu and its ⊕ (Add category). `onAddCategory` gets what was used, for focus to go back to. */
export function GroupName({
  group,
  onAddCategory,
}: {
  group: CategoryGroup;
  onAddCategory: (from: HTMLElement | null) => void;
}) {
  const change = useChange();
  const { asksHide } = useInspect();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState<HTMLElement | null>(null);
  const [hiding, setHiding] = useState<Hiding | null>(null);
  const hide = (at: HTMLElement | null) => {
    const offer = asksHide({ group });
    if (offer && at) setHiding({ offer, at });
    else change({ editGroup: group.id, set: { hidden: true } });
  };
  if (renaming)
    return (
      <NameInput
        initial={group.name}
        label="Group name"
        onDone={(n) => {
          setRenaming(false);
          named(change, group.name, n, (name) => ({ editGroup: group.id, set: { name } }));
        }}
      />
    );
  const adds = takesCategories(group);
  const items: Item[] = !adds
    ? [{ name: 'hide', text: 'Hide' }]
    : [
        { name: 'add', text: budgetWords.addCategory },
        { name: 'rename', text: 'Rename' },
        { name: 'hide', text: 'Hide' },
        { name: 'delete', text: 'Delete' },
      ];
  return (
    <>
      <span className={nameText} title={nameTip(group.name, group.note)}>
        <Found name={group.name} />
      </span>
      {adds && <NameNote id={group.id} name={group.name} note={group.note} />}
      <NameMenu
        label={`${group.name} menu`}
        items={items}
        onSelect={(name, at) => {
          if (name === 'add') onAddCategory(at);
          else if (name === 'rename') setRenaming(true);
          else if (name === 'hide') hide(at);
          else if (name === 'delete') setDeleting(at);
        }}
      />
      {adds && (
        // After the menu's chevron, as Actual's (SidebarGroup).
        <IconButton
          icon="add"
          size={12}
          label={budgetWords.addCategoryTo(group.name)}
          title={budgetWords.addCategoryTo(group.name)}
          className="dd-name-btn"
          onPress={(e) => onAddCategory(e.target as HTMLElement)}
        />
      )}
      {hiding && <HideMoney {...hiding} onChange={change} onClose={() => setHiding(null)} />}
      {deleting && (
        <Confirm
          triggerRef={{ current: deleting }}
          message={deleteGroupWords(group.name)}
          other={{
            text: HIDE_GROUP,
            onPress: () => {
              setDeleting(null);
              hide(deleting);
            },
          }}
          okText="Delete"
          onConfirm={() => {
            setDeleting(null);
            change({ deleteGroup: group.id });
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
