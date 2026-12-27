# Security

## Report a problem

Report it privately with [a security advisory](https://github.com/dollarduty/dollar-duty/security/advisories/new), not in a public issue. Include the steps, the version (in Settings) and what someone could do with it.

Please report these privately:

- a way to read or change someone else's budget, or to get their Dropbox sign-in
- a budget file or import file that runs code, or writes outside its folder
- a way to make the command line do something its user didn't ask for
- anything that silently loses or damages a budget

Never include a real budget, a sign-in or a token.

Fixes go into the newest version only: the site always runs it, and `npx -y dollar-duty@latest setup` updates the command line.

## If your budget looks wrong

1. Stop making changes to it, in Dollar Duty and in YNAB 4.
2. Copy the whole budget folder somewhere safe.
3. Go back to a backup with *Load Another Version*, in Dollar Duty's settings or YNAB 4's File menu. The backups are the `.y4backup` files in the budget folder.

Then report it, privately if you think it could happen to others.

## What to know

- Your budget goes between your device and your own Dropbox. There is no Dollar Duty server that stores it. The [privacy page](https://dollarduty.org/privacy) lists everything that is sent anywhere.
- Your Dropbox sign-in, and the bank connection if you add one, are kept on your device: in the browser's storage, or in `~/.dollar-duty` for the command line. Anyone who can use your account on that device can use it.
- A plugin runs with your full access to your computer. Only add ones you trust.
