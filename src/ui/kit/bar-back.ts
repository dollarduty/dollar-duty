/**
 * Sent on the document when a panel that covered the tab bar goes away, such as the Budget tab's number pad: the bar comes
 * back, as YNAB's does, whatever the list did meanwhile. The pad scrolls the list to lift its row, and that scroll down is
 * the app's, not the person's, so it must not leave the bar tucked away. Here in the kit so a tab can send it without
 * reaching into the shell, which listens (tab-bar-motion.ts).
 */
export const BAR_BACK = 'tab-bar-back';
