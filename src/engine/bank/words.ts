/** The words both views use for it. Desktop writes menu items in sentence case ("Import from bank…"), as its others. */
export const BANK_WORDS = {
  setting: 'Bank Import',
  pull: 'Import from Bank',
  /** Desktop's account menu item, in its sentence case. */
  pullMenu: 'Import from bank…',
  token: 'SimpleFIN Setup Token',
  connect: 'Connect',
  connecting: 'Connecting…',
  disconnect: 'Disconnect',
  refresh: 'Refresh Bank Accounts',
  pulling: 'Importing from Bank…',
  linked: 'Linked Account',
  notLinked: 'Not Linked',
  off: 'Off',
  connected: 'Connected to SimpleFIN.',
  about:
    'Bank Import brings in your bank’s transactions through SimpleFIN Bridge (US and Canadian banks, a small yearly fee paid to SimpleFIN). They wait for your approval, as an imported file’s do. Paste the setup token from SimpleFIN Bridge: it stays in this browser, never in your budget or Dropbox.',
  linkHelp:
    'Link each bank account to the account in this budget its transactions go into. Links are kept in this browser, for this budget.',
  noLinks: 'Connect SimpleFIN and link this budget’s accounts in Settings → Bank Import first.',
  noAccounts: 'SimpleFIN has no bank accounts for this connection yet. Add one at SimpleFIN Bridge, then refresh.',
} as const;
