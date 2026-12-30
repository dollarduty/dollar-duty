// The category table's bodies: each master category with its categories, the hidden ones, and Uncategorized.
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { type Category, type CategoryGroup, type Month, UNCATEGORIZED } from '../../engine/budget/model';
import { cellOf, groupTotals } from '../../engine/budget/totals';
import { useChange, useView } from '../data/context';
import { Money } from '../ui/Money';
import { Icon } from '../kit';
import { dragProps, useDrop } from './drag';
import { GroupName, NewNameField } from './CategoryNames';
import { useInspect, usePicked } from './Inspector';
import { addedOne } from '../model/new-group';
import { UNCATEGORIZED_GROUP_NAME } from './uncategorized';
import { focusBack } from '../ui/focus-back';
import { BalancePill } from './BalancePill';
import { CategoryRow } from './CategoryRow';
import { GroupPick, PickBox } from './PickBoxes';
import { caretBox, cellText, groupCell, groupHeadBox, nameBox, nameText, pickedBox } from './table-look';

/** Credit Card Payments' total, in words: what its "Payment" says. */
const CARD_PAYMENT_TIP = 'What the payment categories hold toward paying the cards, after this month’s card spending';

/** A month's three cells with nothing in them, so a row that only has a name still draws each month's panel. */
export function EmptyMonths({ months }: { months: Month[] }) {
  return months.map((m) => (
    <Fragment key={m.month}>
      <td className="num m-start" />
      <td className="num" />
      <td className="num m-end" />
    </Fragment>
  ));
}

/** A master category's band: its name and totals in bold, its categories under it, a table body of its own. */
export function GroupBody({
  group,
  months,
  bars,
  fresh,
  onReveal,
  collapsed,
  onToggle,
}: {
  group: CategoryGroup;
  months: Month[];
  bars: boolean;
  fresh: boolean;
  onReveal: () => void;
  collapsed: boolean;
  onToggle: (every?: boolean) => void;
}) {
  const view = useView();
  const { currency } = view;
  // New YNAB's Credit Card Payments: its total is what the cards' payment categories hold toward paying them, labelled
  // so, in the text's colour, as YNAB's "PAYMENT" (without this, a bare red −$730.00 read as overspending); its rows carry
  // no bar or caption, as YNAB's don't.
  const cards = view.rules === 'nynab' && group.debt;
  const { selected, month } = usePicked();
  const change = useChange();
  const [adding, setAdding] = useState(false);
  const drop = useDrop({ group: group.id });
  const row = useRef<HTMLTableRowElement>(null);
  // Every category the group has, the ones a search or filter leaves out too: a new one's name must differ from them all.
  const all = (view.groups.find((g) => g.id === group.id) ?? group).categories;
  // The categories before an add, so the one it made can be found, scrolled to and lit for a moment, as a new group is.
  const addedFrom = useRef<string[] | null>(null);
  const [freshCategory, setFreshCategory] = useState<string | null>(null);
  useEffect(() => {
    if (!addedFrom.current) return;
    const id = addedOne(
      addedFrom.current,
      all.map((c) => c.id),
    );
    if (!id) return;
    addedFrom.current = null;
    setFreshCategory(id);
    row.current?.parentElement
      ?.querySelector(`[data-category-row="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [all]);
  useEffect(() => {
    if (!freshCategory) return;
    const t = setTimeout(() => setFreshCategory(null), 1600);
    return () => clearTimeout(t);
  }, [freshCategory]);
  // Closed, focus goes back to what opened it: the ⊕ after the group's name, or the name if that has gone.
  const addedWith = useRef<HTMLElement | null>(null);
  const closeAdding = () => {
    setAdding(false);
    const back = addedWith.current;
    focusBack(() => (back?.isConnected ? back : row.current?.querySelector<HTMLElement>('[data-name-edit]')));
  };
  return (
    <tbody>
      <tr
        ref={row}
        className="dd-group"
        data-group-row={group.id}
        data-debt={group.debt || undefined}
        data-fresh={fresh || undefined}
        {...drop}
      >
        {/* The row's head, named by the group alone: a screen reader says "Family" moving along its totals. */}
        <th scope="row" className="dd-name" aria-label={group.name}>
          <GroupHeader
            name={group.name}
            collapsed={collapsed}
            onToggle={onToggle}
            dragged={{ group: group.id }}
            pick={<GroupPick name={group.name} ids={group.categories.map((c) => c.id)} />}
          >
            <GroupName
              group={group}
              onAddCategory={(from) => {
                addedWith.current = from;
                if (collapsed) onToggle();
                onReveal();
                // Already open: back to its field, keeping what is typed there.
                if (adding) row.current?.parentElement?.querySelector<HTMLElement>('.dd-new-name input')?.focus();
                else setAdding(true);
              }}
            />
          </GroupHeader>
        </th>
        {months.map((m) => {
          // The whole group's totals, whatever a search or filter leaves out: a filter chooses rows, never a figure (as the
          // phone's visibleGroups keeps them).
          const t = groupTotals(
            m,
            all.map((c) => c.id),
            currency,
          );
          return (
            <Fragment key={m.month}>
              <td className="num m-start">
                <Money amount={t.budgeted} style={groupCell} symbol zero="subdued" />
              </td>
              <td className="num">
                <Money amount={t.activity} style={groupCell} symbol zero="subdued" />
              </td>
              <td className="num m-end">
                {cards ? (
                  <span className="dd-payment-total" title={CARD_PAYMENT_TIP}>
                    <span className="dd-payment-word">
                      <Icon name="info" size={12} />
                      Payment
                    </span>
                    <Money amount={t.available} style={{ ...groupCell, padding: 0, lineHeight: 'inherit' }} symbol />
                  </span>
                ) : (
                  <Money amount={t.available} style={groupCell} symbol colored />
                )}
              </td>
            </Fragment>
          );
        })}
      </tr>
      {!collapsed &&
        group.categories.map((c) => (
          <CategoryRow
            key={c.id}
            category={c}
            picked={selected.includes(c.id)}
            month={month}
            debt={group.debt}
            months={months}
            bars={bars && !cards}
            fresh={c.id === freshCategory}
          />
        ))}
      {/* Where the new category will be: at the end of its group, as YNAB 4 adds one (fields.ts addCategory). */}
      {adding && (
        <tr className="dd-cat">
          <td className="dd-name">
            <NewNameField
              kind="category"
              taken={all.map((c) => c.name)}
              within={group.name}
              onClose={closeAdding}
              onAdd={(name) => {
                addedFrom.current = all.map((c) => c.id);
                const { saved } = change({ addCategory: { name, masterId: group.id } });
                if (!saved) addedFrom.current = null;
                return saved;
              }}
            />
          </td>
          <EmptyMonths months={months} />
        </tr>
      )}
    </tbody>
  );
}

/** Hidden categories, shown on request at the end as Actual shows them: dimmed, their amounts read only, Show or Delete in the name's card. */
export function HiddenBody({
  categories,
  months,
  collapsed,
  onToggle,
}: {
  categories: Category[];
  months: Month[];
  collapsed: boolean;
  onToggle: (every?: boolean) => void;
}) {
  // Its totals are every hidden category's, whatever a search or filter leaves out, as a group's are (GroupBody).
  const { currency, hiddenCategories } = useView();
  const { selected, month } = usePicked();
  return (
    <tbody className="dd-hidden">
      <tr className="dd-group">
        <th scope="row" className="dd-name" aria-label="Hidden Categories">
          <GroupHeader
            name="Hidden Categories"
            collapsed={collapsed}
            onToggle={onToggle}
            pick={<GroupPick name="Hidden Categories" ids={categories.map((c) => c.id)} />}
          >
            <span>Hidden Categories</span>
          </GroupHeader>
        </th>
        {months.map((m) => {
          const t = groupTotals(
            m,
            hiddenCategories.map((c) => c.id),
            currency,
          );
          // Shut, the row draws Available alone: money left in categories out of sight is the one figure to see; Budgeted
          // and Activity come with the categories when it is opened.
          return (
            <Fragment key={m.month}>
              <td className="num m-start">
                {!collapsed && <Money amount={t.budgeted} style={groupCell} symbol zero="subdued" />}
              </td>
              <td className="num">
                {!collapsed && <Money amount={t.activity} style={groupCell} symbol zero="subdued" />}
              </td>
              <td className="num m-end">
                <Money amount={t.available} style={groupCell} symbol colored />
              </td>
            </Fragment>
          );
        })}
      </tr>
      {!collapsed &&
        categories.map((c) => (
          <CategoryRow key={c.id} category={c} picked={selected.includes(c.id)} month={month} hidden months={months} />
        ))}
    </tbody>
  );
}

/**
 * Uncategorized Transactions, first as YNAB lists it: money and spending with no category (an uncategorised inflow, say,
 * or a transaction an import couldn't place). One row, as new YNAB draws it, not a group holding one row: a group would
 * show the same figures twice, in two styles. Read only: nothing is budgeted to it; categorising the transactions moves
 * the money. Its checkbox shows it in the inspector; among several picked it is left out, as YNAB leaves it out.
 */
export function UncategorizedBody({ months }: { months: Month[] }) {
  const { pick } = useInspect();
  const { selected } = usePicked();
  const { currency } = useView();
  const picked = selected.includes(UNCATEGORIZED);
  return (
    <tbody className="dd-uncategorized">
      <tr className="dd-cat" data-uncategorized-row="" data-selected={picked || undefined}>
        <th scope="row" className="dd-name" aria-label={UNCATEGORIZED_GROUP_NAME}>
          <div data-name-row="" className={`${nameBox} ${pickedBox}`}>
            {/* Picked, the inspector shows what its Available is made of, as YNAB's does: it has no target to set. */}
            <span className="dd-pick-slot">
              <PickBox
                label={`Select ${UNCATEGORIZED_GROUP_NAME}`}
                state={picked ? 'all' : 'none'}
                onChange={() => pick([UNCATEGORIZED], !picked)}
              />
            </span>
            {/* One line, as every row's name: trimmed with "…" when short of room, never wrapped to a taller row. */}
            <span className={nameText} title={UNCATEGORIZED_GROUP_NAME}>
              {UNCATEGORIZED_GROUP_NAME}
            </span>
          </div>
        </th>
        {months.map((m) => {
          const [budgeted, activity, available, overspending] = cellOf(m, UNCATEGORIZED);
          return (
            <Fragment key={m.month}>
              <td className="num m-start">
                {/* Nothing can be budgeted to it: a dash, as YNAB shows, unless a YNAB 4 budget has put something there. */}
                {currency.sign(budgeted) === 0 ? (
                  <span
                    style={cellText}
                    className="dd-cant-budget"
                    title="Nothing is budgeted to Uncategorized Transactions"
                  >
                    <span aria-hidden="true">–</span>
                    <span className="dd-visually-hidden">Can’t be budgeted</span>
                  </span>
                ) : (
                  <Money amount={budgeted} style={cellText} symbol />
                )}
              </td>
              <td className="num">
                <Money amount={activity} style={cellText} symbol zero="subdued" />
              </td>
              <td className="num m-end">
                {/* Card spending left uncategorized is owed on the card: yellow, as YNAB and the phone show it. */}
                <BalancePill
                  available={available}
                  carry={overspending === 'carry'}
                  credit={overspending === 'credit'}
                  uncategorized
                />
              </td>
            </Fragment>
          );
        })}
      </tr>
    </tbody>
  );
}

/** A master category's row: the chevron opens or shuts it (as does a click beside the name; ⌥ with either, every group), and the name opens its card. */
function GroupHeader({
  name,
  collapsed,
  onToggle,
  dragged = null,
  pick,
  children,
}: {
  name: string;
  collapsed: boolean;
  onToggle: (every: boolean) => void;
  dragged?: { group: string } | null;
  pick?: ReactNode;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: the chevron button is the keyboard's way
    <div
      data-name-row=""
      {...dragProps(dragged)}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (t.closest('button,input,textarea,[role="dialog"]') || (!e.altKey && t.closest('[data-name-edit]'))) return;
        onToggle(e.altKey);
      }}
      className={groupHeadBox}
    >
      {/* A fixed 20px column at the table's left edge, so every group's chevron sits in one line. */}
      <button
        type="button"
        onClick={(e) => onToggle(e.altKey)}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${name}`}
        aria-expanded={!collapsed}
        className={caretBox}
      >
        <Icon name="caret" size={10} style={{ flexShrink: 0, transform: collapsed ? 'rotate(-90deg)' : undefined }} />
      </button>
      <span className="dd-pick-slot">{pick}</span>
      {children}
    </div>
  );
}
