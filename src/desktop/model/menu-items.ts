// The shape of a menu's items, as the kit's Menu takes them. It lives in the model, apart from the component, so model
// code (menubar.ts) can build menus as plain data without React: here an item's icon is text, and the kit's Menu widens
// it to any React content.

export const LINE: unique symbol = Symbol('menu-line');
export const LABEL: unique symbol = Symbol('menu-label');

export type MenuAction<Name, Icon = string> = {
  name: Name;
  text: string;
  disabled?: boolean;
  /** Drawn before the text (a flag's colour). */
  icon?: Icon;
  /** A key that does the same, drawn at the end. */
  key?: string;
  /** A figure drawn at the end (what a fill would budget), kept in its written order in right-to-left. */
  figure?: string;
  type?: undefined;
};
export type MenuHeading = { type: typeof LABEL; name: string; text: string };
export type MenuItemData<Name, Icon = string> = MenuAction<Name, Icon> | MenuHeading | typeof LINE;
