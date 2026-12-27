// The icons of a category's menu (touch and hold a row), drawn as the bar menu's are: one stroked path each, in the
// spirit of the SF Symbols YNAB's iPhone app uses for the same items.
import { menuIcon } from '../../kit';

export const categoryMenuIcons = {
  add: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8'),
  activity: menuIcon('M4 19h16M5 15l4-5 4 3 6-7'),
  pay: menuIcon('M3 5.5h18v13H3zM3 10h18M7 15h4'),
  move: menuIcon('M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4'),
  target: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12.01V12'),
  note: menuIcon('M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5'),
  edit: menuIcon('M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4'),
  hide: menuIcon(
    'M4 4l16 16M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.8 3.5M6.2 7.6A15.5 15.5 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.1-1M10.2 10.3a2.5 2.5 0 0 0 3.5 3.5',
  ),
  show: menuIcon(
    'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  ),
  remove: menuIcon('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5'),
  details: menuIcon('M9 7h11M9 12h11M9 17h11M4.5 7h.5M4.5 12h.5M4.5 17h.5'),
};
