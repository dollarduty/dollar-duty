// The category column of Actual's budget (budget/SidebarCategory, SidebarGroup): a name that opens its card when
// clicked (rename, hide or show, delete; a master category also has a ⊕ to add a category), and the field a new
// name is typed into. What each sends is the engine's CategoryChange; a name the budget won't take comes back as a
// notification. Pre-YNAB Debt's names are its accounts', so they are not renamed here.
import { Fragment, memo, useContext, useEffect, useId, useRef, useState } from 'react';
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
import { Button, Confirm, Icon, IconButton, Popover, Stack, TextField, Tooltip } from '../kit';
import { NoteEditor } from '../ui/NoteEditor';
import { matchPieces } from '../model/category-search';
import { budgetWords } from '../model/menubar';
import { type NewKind, newNameAfterAdd, newNameCheck, newNameOnLeave, takesCategories } from '../model/new-group';
import { useInspect } from './Inspector';
import { SearchFind } from './search-find';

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
          aria-haspopup="dialog"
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
  return matchPieces(search, name).map(([text, hit], i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the pieces are the name's, in order, and change only with it
    <Fragment key={i}>{hit ? <mark className="dd-found">{text}</mark> : text}</Fragment>
  ));
}

/**
 * A name that opens its card when clicked, as YNAB's does: the name to type over, Hide and Delete, Cancel and OK. Without
 * `onRename` the name is only shown. A span, not a button, so the row can still be dragged by its name.
 */
function EditName({
  name,
  note,
  label,
  onRename,
  hideText,
  onHide,
  onDelete,
}: {
  name: string;
  note?: string;
  label: string;
  onRename?: (name: string) => void;
  hideText: string;
  onHide: (at: HTMLElement | null) => void;
  onDelete?: (at: HTMLElement | null) => void;
}) {
  const trigger = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState<string | null>(null);
  const close = () => setText(null);
  const save = () => {
    if (!text?.trim()) return;
    close();
    onRename?.(text);
  };
  // After the card has closed and handed focus back to the name, so what comes next can take it.
  const then = (act: (at: HTMLElement | null) => void) => {
    close();
    setTimeout(() => act(trigger.current), 0);
  };
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a button would keep the row from being dragged by its name */}
      <span
        ref={trigger}
        role="button"
        tabIndex={0}
        data-name-edit=""
        aria-haspopup="dialog"
        aria-expanded={text !== null}
        className={`${nameText} dd-name-edit`}
        title={nameTip(name, note)}
        onClick={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) setText(name);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (!e.repeat) e.currentTarget.click();
        }}
      >
        <Found name={name} />
      </span>
      {text !== null && (
        <Popover
          modal
          triggerRef={trigger}
          isOpen
          onOpenChange={(open) => !open && close()}
          placement="bottom start"
          aria-label={`Edit ${name}`}
          style={{ padding: 12, width: 340 }}
        >
          <TextField
            autoFocus={!!onRename}
            disabled={!onRename}
            aria-label={label}
            autoComplete="off"
            value={text}
            onChange={setText}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              save();
            }}
          />
          <Stack row gap={8} style={{ marginTop: 12 }}>
            <Button onPress={() => then(onHide)}>{hideText}</Button>
            {onDelete && (
              <Button variant="danger" onPress={() => then(onDelete)}>
                Delete
              </Button>
            )}
            <span style={{ flex: 1 }} />
            <Button onPress={close}>Cancel</Button>
            {onRename && (
              <Button variant="primary" isDisabled={!text.trim()} onPress={save}>
                OK
              </Button>
            )}
          </Stack>
        </Popover>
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

/** Drawn again only for its own category: its name's buttons were most of a row's redraw on a step to another month. */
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
  const { asksHide } = useInspect();
  const [deleting, setDeleting] = useState<HTMLElement | null>(null);
  const [hiding, setHiding] = useState<Hiding | null>(null);
  const hide = (at: HTMLElement | null) => {
    const offer = asksHide({ category });
    if (offer && at) setHiding({ offer, at });
    else change({ editCategory: category.id, set: { hidden: true } });
  };
  return (
    <>
      <EditName
        name={category.name}
        note={category.note}
        label="Category name"
        // Desktop renames neither a hidden category nor one of Pre-YNAB Debt's.
        onRename={
          hidden || debt
            ? undefined
            : (n) => named(change, category.name, n, (name) => ({ editCategory: category.id, set: { name } }))
        }
        hideText={hidden ? 'Show' : 'Hide'}
        onHide={(at) => (hidden ? change({ editCategory: category.id, set: { hidden: false } }) : hide(at))}
        onDelete={debt ? undefined : setDeleting}
      />
      {!category.income && <NameNote id={category.id} name={category.name} note={category.note} />}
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

/** A group's name and its ⊕ (Add category). `onAddCategory` gets what was used, for focus to go back to. */
export function GroupName({
  group,
  onAddCategory,
}: {
  group: CategoryGroup;
  onAddCategory: (from: HTMLElement | null) => void;
}) {
  const change = useChange();
  const { asksHide } = useInspect();
  const [deleting, setDeleting] = useState<HTMLElement | null>(null);
  const [hiding, setHiding] = useState<Hiding | null>(null);
  const hide = (at: HTMLElement | null) => {
    const offer = asksHide({ group });
    if (offer && at) setHiding({ offer, at });
    else change({ editGroup: group.id, set: { hidden: true } });
  };
  const adds = takesCategories(group);
  return (
    <>
      <EditName
        name={group.name}
        note={group.note}
        label="Group name"
        onRename={
          adds ? (n) => named(change, group.name, n, (name) => ({ editGroup: group.id, set: { name } })) : undefined
        }
        hideText="Hide"
        onHide={hide}
        onDelete={adds ? setDeleting : undefined}
      />
      {adds && <NameNote id={group.id} name={group.name} note={group.note} />}
      {adds && (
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
