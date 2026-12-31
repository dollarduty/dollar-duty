/**
 * What a person pastes into their AI assistant, from the home page's button
 * (copy-prompt.tsx). Short on purpose: what to do on a computer whose browser is
 * elsewhere is said by setup itself (src/cli), and how to keep the budget by the guide.
 */
export const SETUP_PROMPT = `Set up Dollar Duty, my budget app, by running \`npx -y dollar-duty@latest setup\`. I'll approve the Dropbox sign-in, or your own Dropbox connector if setup uses that.

If Node 18 or newer is missing, install it and resume setup.

Once setup succeeds, run \`npx -y dollar-duty@latest guide\` and follow it. Then ask what I want to do: bring over a YNAB4, nYNAB or Actual budget, or start from bank statements or from scratch. If I've already told you, proceed with that.`;

export const COPY_LABEL = 'Copy setup prompt';
export const COPIED_LABEL = 'Copied to clipboard';
