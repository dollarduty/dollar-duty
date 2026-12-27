// The YNAB access token taken from this computer's clipboard, so a person only has to press Copy in YNAB: it is never
// typed in a chat, put in a command or kept in a file. Nothing here prints it.
import { execFileSync } from 'node:child_process';

const READERS: Partial<Record<NodeJS.Platform, [string, string[]][]>> = {
  darwin: [['pbpaste', []]],
  win32: [['powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw']]],
};
const LINUX: [string, string[]][] = [
  ['wl-paste', ['--no-newline']],
  ['xclip', ['-selection', 'clipboard', '-o']],
  ['xsel', ['--clipboard', '--output']],
];

export function readClipboard(platform = process.platform): string {
  for (const [command, args] of READERS[platform] ?? LINUX) {
    try {
      return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      // Not on this computer, or nothing to read: the next one.
    }
  }
  throw new Error(
    'The clipboard could not be read here. Save the token in a file instead, and pass --token-file <file>.',
  );
}

/** The token in the clipboard's text. Anything else copied is refused before it is sent anywhere, and isn't shown. */
export function tokenFrom(clipboard: string): string {
  const text = clipboard.trim();
  if (!/^[\w-]{40,100}$/.test(text)) {
    throw new Error(
      'What was copied last isn’t a YNAB access token. Copy the whole token from the top of YNAB’s Developer Settings page (it is only shown whole once, right after Generate), copy nothing else, and run this again.',
    );
  }
  return text;
}
