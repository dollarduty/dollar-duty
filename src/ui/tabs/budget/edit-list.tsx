// The list inside the Edit Categories sheet, as an iPhone list is edited: a red minus at the start of each row asks to
// delete it, the name is tapped to rename it in place, a button opens its details, and a handle at the end drags it. A
// category can be dragged into another master category; a master category's handle drags the whole group. Every change
// is the budget's own (rename, delete, move); the list only decides where a drag lands.
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Category, CategoryGroup } from '../../../engine/budget/model';
import {
  categoryNameProblem,
  type Change,
  deleteCategoryWords,
  deleteGroupWords,
  HIDE_CATEGORY,
  HIDE_GROUP,
} from '../../../engine/budget/changes';
import { hideOffer } from '../../../engine/edit';
import { useDevice } from '../../context';
import { tap } from '../../kit';
import { springDuration } from '../../kit/motion';
import { changeFor, type DragGroup, type DragItem, dropFor, slides, stepChange, unitModel } from './edit-drag';

/** A delete to confirm first, as desktop asks; the sheet that holds the list asks it. */
export type Confirm = {
  title: string;
  action: string;
  change: Change;
  /** The action takes nothing away for good, so it isn't red. */
  safe?: true;
  /** Hiding it, offered beside the action. */
  hide?: { label: string; change: Change };
};
export const askCategory = ({ id, name }: Pick<Category, 'id' | 'name'>, hideable = true): Confirm => ({
  title: deleteCategoryWords(name, hideable),
  action: 'Delete Category',
  change: { deleteCategory: id },
  hide: hideable ? { label: HIDE_CATEGORY, change: { editCategory: id, set: { hidden: true } } } : undefined,
});
export const askGroup = ({ id, name }: Pick<CategoryGroup, 'id' | 'name'>): Confirm => ({
  title: deleteGroupWords(name),
  action: 'Delete Group',
  change: { deleteGroup: id },
  hide: { label: HIDE_GROUP, change: { editGroup: id, set: { hidden: true } } },
});
/** Hiding what still holds money: move the money first, or keep it there. Null when there is none to move. */
export function askHide(
  view: Parameters<typeof hideOffer>[0],
  month: string,
  change: Change,
  money: (n: number) => string,
): Confirm | null {
  const category =
    'editCategory' in change &&
    change.set.hidden === true &&
    !change.release &&
    view.groups?.flatMap((g) => g.categories).find((c) => c.id === change.editCategory);
  const group =
    'editGroup' in change &&
    change.set.hidden === true &&
    !change.release &&
    view.groups?.find((g) => g.id === change.editGroup);
  const offer = category
    ? hideOffer(view, month, { category }, money)
    : group
      ? hideOffer(view, month, { group }, money)
      : null;
  return (
    offer && {
      title: offer.message,
      action: offer.move.text,
      change: offer.move.change,
      safe: true,
      hide: { label: offer.keep.text, change: offer.keep.change },
    }
  );
}
type Kind = 'group' | 'category';

/** How near the scroller's top or bottom edge (px) a drag starts scrolling it, and the most it scrolls in a frame. */
const EDGE = 72;
const MAX_STEP = 16;

export function EditList({
  groups,
  entered,
  onChange,
  onAsk,
  onInfo,
}: {
  groups: CategoryGroup[];
  entered: boolean;
  onChange: (change: Change) => void;
  onAsk: (confirm: Confirm) => void;
  onInfo: (kind: Kind, id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  /** The name being typed, and whose it is. */
  const [typing, setTyping] = useState<{ kind: Kind; id: string; text: string } | null>(null);
  const cancelled = useRef(false);
  const { settings } = useDevice();
  const haptic = () => {
    if (settings.prefs.get().haptics) tap();
  };
  useHandleDrag(list, groups, onChange, haptic);
  // The minus and handles slide in once the list is on screen, not as it is first drawn.
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  /** Renames when the field is left, unless Escape was pressed or the name is not one desktop would take. */
  const commit = (kind: Kind, id: string, was: string, value: string) => {
    setTyping(null);
    const skip = cancelled.current;
    cancelled.current = false;
    const name = value.trim();
    if (skip || !name || name === was || categoryNameProblem(name, kind === 'group')) return;
    onChange(kind === 'group' ? { editGroup: id, set: { name } } : { editCategory: id, set: { name } });
  };
  const model = unitModel(groups);
  const step = (item: DragItem, key: string) => {
    const dir = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    const change = dir ? stepChange(model, item, dir) : null;
    if (change) onChange(change);
    return Boolean(dir);
  };

  /** A name, which is a field so that a tap on it opens the keyboard at once, as iOS needs; Pre-YNAB Debt's are named for the accounts and stay text. */
  const nameOf = (kind: Kind, id: string, name: string, fixed: boolean) => {
    if (fixed) return <span className="el-name fixed">{name}</span>;
    const mine = typing?.kind === kind && typing.id === id ? typing : null;
    const problem = mine?.text.trim() ? categoryNameProblem(mine.text, kind === 'group') : null;
    return (
      <>
        <input
          className="el-name"
          value={mine ? mine.text : name}
          aria-label={kind === 'group' ? 'Group Name' : 'Category Name'}
          aria-invalid={problem ? true : undefined}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          onFocus={() => setTyping({ kind, id, text: name })}
          onInput={(e) => setTyping({ kind, id, text: e.currentTarget.value })}
          onBlur={() => commit(kind, id, name, mine?.text ?? name)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
        />
        {problem && <div className="el-problem">{problem}</div>}
      </>
    );
  };

  return (
    <div className={`edit-list ${entered && ready ? 'on' : ''}`} ref={list}>
      {groups.map((g) => (
        <section className="el-group" key={g.id} data-gid={g.id} data-debt={g.debt ? '1' : '0'}>
          <div className="el-head el-item" data-k={`g:${g.id}`}>
            {!g.debt && (
              <button
                type="button"
                className="el-minus"
                aria-label={`Delete ${g.name}`}
                onClick={() => onAsk(askGroup(g))}
              >
                <MinusIcon />
              </button>
            )}
            {nameOf('group', g.id, g.name, g.debt)}
            <Info label={g.name} onClick={() => onInfo('group', g.id)} />
            <Handle label={g.name} onKey={(key) => step({ kind: 'group', id: g.id }, key)} />
          </div>
          {g.categories.map((c) => (
            <div className="el-row el-item" key={c.id} data-cid={c.id} data-k={`c:${c.id}`}>
              {!g.debt && (
                <button
                  type="button"
                  className="el-minus"
                  aria-label={`Delete ${c.name}`}
                  onClick={() => onAsk(askCategory(c))}
                >
                  <MinusIcon />
                </button>
              )}
              {nameOf('category', c.id, c.name, g.debt)}
              <Info label={c.name} onClick={() => onInfo('category', c.id)} />
              <Handle label={c.name} onKey={(key) => step({ kind: 'category', id: c.id }, key)} />
            </div>
          ))}
        </section>
      ))}
      <p className="el-footnote">
        Tap a name to rename it. Drag the handle to reorder; a category can be dragged into another group. The pencil
        opens its details.
      </p>
    </div>
  );
}

function MinusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="var(--ios-red)" />
      <path d="M7 12h10" stroke="var(--ios-white)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** Opens a row's details: hide or show it, move it, add to it. */
function Info({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="el-info" aria-label={`Details for ${label}`} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** The grip that drags a row. Up and Down arrows move it a place for the keyboard, and VoiceOver's adjust gestures send the same keys. */
function Handle({ label, onKey }: { label: string; onKey: (key: string) => boolean }) {
  return (
    <button
      type="button"
      className="el-handle"
      aria-label={`Reorder ${label}`}
      onKeyDown={(e) => {
        if (onKey(e.key)) e.preventDefault();
      }}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M5 8h14M5 12h14M5 16h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/**
 * Dragging by the handles. The row lifts under the finger; the others slide to where they would settle, and the
 * drop records the move. Held near the top or bottom edge, the list scrolls. What the list measured when the drag
 * began decides everything, so the rows' own positions never feed back into it.
 */
function useHandleDrag(
  listRef: RefObject<HTMLElement | null>,
  groups: CategoryGroup[],
  onChange: (change: Change) => void,
  haptic: () => void,
) {
  const latest = useRef({ onChange, haptic });
  latest.current = { onChange, haptic };
  const reset = useRef<(animate: boolean) => void>(() => {});
  // The moved row is drawn in its new place by the new groups: the transforms that stood in for it are dropped as that happens.
  useLayoutEffect(() => reset.current(false), [groups]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const els = new Map<string, HTMLElement>();
    let snap: DragGroup[] = [];
    let item: DragItem | null = null;
    let lifted: string[] = [];
    let pointer = -1;
    let grabY = 0;
    let center0 = 0;
    let span = { min: 0, max: 0 };
    let clientY = 0;
    let last = '';
    let drop: ReturnType<typeof dropFor> | null = null;
    let frame = 0;
    let timer = 0;

    const clear = (animate: boolean) => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      const settle = () => {
        list.classList.remove('dragging', 'noanim');
        for (const el of list.querySelectorAll<HTMLElement>('.el-item')) {
          el.style.transform = '';
          el.classList.remove('lifted');
        }
      };
      if (animate) {
        for (const el of list.querySelectorAll<HTMLElement>('.el-item')) {
          el.style.transform = '';
          el.classList.remove('lifted');
        }
        timer = window.setTimeout(settle, springDuration() === 1 ? 0 : 320);
      } else {
        list.classList.add('noanim');
        settle();
      }
      item = null;
      pointer = -1;
    };
    reset.current = (animate) => {
      if (item === null && !list.classList.contains('dragging')) return;
      if (item === null) clear(animate);
    };

    const measure = () => {
      els.clear();
      snap = [...list.querySelectorAll<HTMLElement>(':scope > .el-group')].map((section) => {
        const head = section.querySelector<HTMLElement>('.el-head') as HTMLElement;
        els.set(`g:${section.dataset.gid}`, head);
        const rows = [...section.querySelectorAll<HTMLElement>('.el-row')];
        for (const r of rows) els.set(`c:${r.dataset.cid}`, r);
        return {
          id: section.dataset.gid ?? '',
          debt: section.dataset.debt === '1',
          top: head.offsetTop,
          headH: head.offsetHeight,
          rows: rows.map((r) => ({ id: r.dataset.cid ?? '', h: r.offsetHeight })),
        };
      });
    };

    const update = () => {
      if (!item) return;
      const finger = clientY - list.getBoundingClientRect().top;
      const dy = Math.min(Math.max(finger - grabY, span.min), span.max);
      // A row is placed by its middle. A master category can be far taller than the screen, so it is placed by where the finger holds it.
      const next = dropFor(
        snap,
        item,
        item.kind === 'group' ? Math.min(Math.max(finger, 0), list.offsetHeight) : center0 + dy,
      );
      const where = `${next.groupId}:${next.index}`;
      if (where !== last) {
        if (last) latest.current.haptic();
        last = where;
      }
      drop = next;
      const slide = slides(snap, item, next);
      for (const [key, el] of els) {
        if (lifted.includes(key))
          el.style.transform = `translateY(${dy}px)${item.kind === 'category' ? ' scale(1.02)' : ''}`;
        else el.style.transform = slide.get(key) ? `translateY(${slide.get(key)}px)` : '';
      }
    };

    /** Scrolls the list while the finger is held near its top or bottom edge, and keeps the lifted row under the finger as it goes. */
    const autoScroll = () => {
      const scroller = list.closest<HTMLElement>('ios-page');
      if (!scroller || !item) return;
      const box = scroller.getBoundingClientRect();
      const dir =
        clientY < box.top + EDGE
          ? -(box.top + EDGE - clientY) / EDGE
          : clientY > box.bottom - EDGE
            ? (clientY - (box.bottom - EDGE)) / EDGE
            : 0;
      if (dir) {
        scroller.scrollTop += Math.round(Math.min(1, Math.abs(dir)) * MAX_STEP * Math.sign(dir));
        update();
      }
      frame = requestAnimationFrame(autoScroll);
    };

    const down = (e: PointerEvent) => {
      const handle = (e.target as HTMLElement).closest<HTMLElement>('.el-handle');
      const row = handle?.closest<HTMLElement>('.el-item');
      if (!handle || !row || item || e.button !== 0) return;
      clearTimeout(timer);
      measure();
      const key = row.dataset.k ?? '';
      const [kind, id] = [key.startsWith('g:') ? 'group' : 'category', key.slice(2)] as const;
      item = { kind, id };
      const group = snap.find((g) => (kind === 'group' ? g.id === id : g.rows.some((r) => r.id === id)));
      if (!group) {
        item = null;
        return;
      }
      lifted = kind === 'group' ? [`g:${id}`, ...group.rows.map((r) => `c:${r.id}`)] : [key];
      const listH = list.offsetHeight;
      const [top, height] =
        kind === 'group'
          ? [group.top, group.headH + group.rows.reduce((s, r) => s + r.h, 0)]
          : [row.offsetTop, row.offsetHeight];
      center0 = top + height / 2;
      span = { min: -top, max: listH - top - height };
      pointer = e.pointerId;
      clientY = e.clientY;
      grabY = e.clientY - list.getBoundingClientRect().top;
      last = '';
      drop = null;
      for (const k of lifted) els.get(k)?.classList.add('lifted');
      list.classList.add('dragging');
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is gone already; the next up resets.
      }
      latest.current.haptic();
      frame = requestAnimationFrame(autoScroll);
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (!item || e.pointerId !== pointer) return;
      clientY = e.clientY;
      update();
    };
    const end = (commit: boolean) => (e: PointerEvent) => {
      if (!item || e.pointerId !== pointer) return;
      cancelAnimationFrame(frame);
      const done = item;
      const change = commit && drop ? changeFor(snap, done, drop) : null;
      // The row settles into its slot; the others are already there.
      const slide = change && drop ? slides(snap, done, drop) : null;
      for (const key of lifted) {
        const el = els.get(key);
        if (!el) continue;
        el.classList.remove('lifted');
        const to = slide?.get(key) ?? 0;
        el.style.transform = to ? `translateY(${to}px)` : '';
      }
      item = null;
      pointer = -1;
      if (!change) {
        // Dropped where it began: everything slides back.
        for (const el of els.values()) el.style.transform = '';
        timer = window.setTimeout(() => clear(false), springDuration() === 1 ? 0 : 320);
        return;
      }
      timer = window.setTimeout(
        () => {
          latest.current.onChange(change);
          // If the move changes nothing on screen (desktop wouldn't take it), the list springs back instead of staying where it was dropped.
          timer = window.setTimeout(() => clear(true), 1200);
        },
        springDuration() === 1 ? 0 : 240,
      );
    };
    const up = end(true);
    const cancel = end(false);
    const menu = (e: Event) => {
      if (item || (e.target as HTMLElement).closest?.('.el-handle')) e.preventDefault();
    };
    list.addEventListener('pointerdown', down);
    list.addEventListener('pointermove', move);
    list.addEventListener('pointerup', up);
    list.addEventListener('pointercancel', cancel);
    list.addEventListener('contextmenu', menu);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      list.removeEventListener('pointerdown', down);
      list.removeEventListener('pointermove', move);
      list.removeEventListener('pointerup', up);
      list.removeEventListener('pointercancel', cancel);
      list.removeEventListener('contextmenu', menu);
    };
  }, [listRef]);
}
