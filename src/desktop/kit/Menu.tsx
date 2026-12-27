// A menu of actions (react-aria's Menu: arrow keys, Home and End, typing a letter, Enter, Escape). Items are given as
// data, with Menu.line between groups and Menu.label for a group's heading, so a page lists what it offers and the kit
// draws it.
import type { ReactNode } from 'react';
import { Header, Menu as AriaMenu, MenuItem, MenuSection, Separator } from 'react-aria-components';
import { LABEL, LINE, type MenuAction as ItemAction, type MenuHeading } from '../model/menu-items';

export type { MenuHeading } from '../model/menu-items';
/** An item as the kit draws it: its icon and text may be any React content; `textValue` is what a search matches when text isn't plain. */
export type MenuAction<Name> = Omit<ItemAction<Name, ReactNode>, 'text'> & { text: ReactNode; textValue?: string };
export type MenuItemData<Name> = MenuAction<Name> | MenuHeading | typeof LINE;

type Section<Name> = { id: string; heading?: string; items: [number, MenuAction<Name>][] };

function sectionsOf<Name>(items: MenuItemData<Name>[]): Section<Name>[] {
  const sections: Section<Name>[] = [{ id: 'start', items: [] }];
  items.forEach((item, i) => {
    if (item === LINE) sections.push({ id: `after-${i}`, items: [] });
    else if (item.type === LABEL) sections.push({ id: `after-${i}`, heading: String(item.text), items: [] });
    else sections[sections.length - 1].items.push([i, item]);
  });
  return sections.filter((s) => s.items.length > 0 || s.heading);
}

// `focusFirst` false focuses the menu with no item lit, as a menu opened by the mouse is: Down then lights the first.
export function Menu<const Name = string>({
  items,
  onMenuSelect,
  label = 'Menu',
  focusFirst = true,
}: {
  items: MenuItemData<Name>[];
  onMenuSelect?: (name: Name) => void;
  label?: string;
  focusFirst?: boolean;
}) {
  const sections = sectionsOf(items);
  const disabled = items.flatMap((item, i) =>
    item !== LINE && item.type !== LABEL && item.disabled ? [String(i)] : [],
  );
  return (
    <AriaMenu
      aria-label={label}
      autoFocus={focusFirst ? 'first' : true}
      className="k-menu"
      disabledKeys={disabled}
      onAction={(key) => {
        const item = items[Number(key)];
        if (item && item !== LINE && item.type !== LABEL) onMenuSelect?.(item.name);
      }}
    >
      {sections.flatMap((s, n) => [
        ...(n > 0 ? [<Separator key={`line-${s.id}`} className="k-menu-line" />] : []),
        <MenuSection key={s.id} className="k-menu-section">
          {s.heading && <Header className="k-menu-heading">{s.heading}</Header>}
          {s.items.map(([i, item]) => (
            <MenuItem
              key={i}
              id={String(i)}
              textValue={item.textValue ?? (typeof item.text === 'string' ? item.text : '')}
              className="k-menu-item"
            >
              {/* The icon is drawn, not read: a ✓ would make the item's name "check mark Progress bars". */}
              {item.icon && (
                <span className="k-menu-icon" aria-hidden="true">
                  {item.icon}
                </span>
              )}
              <span className="k-menu-text">{item.text}</span>
              {item.key && <kbd className="k-menu-key">{item.key}</kbd>}
              {item.figure && <span className="k-menu-key money">{item.figure}</span>}
            </MenuItem>
          ))}
        </MenuSection>,
      ])}
    </AriaMenu>
  );
}

Menu.line = LINE as typeof LINE;
Menu.label = LABEL as typeof LABEL;
