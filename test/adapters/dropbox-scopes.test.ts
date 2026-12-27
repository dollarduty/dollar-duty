// Dropbox sign-in asks for the fewest permissions the app needs (2026-12-21). Dropbox can't limit an app to one
// folder without moving the budget out of /YNAB, so the app asks only for kinds of access it uses: listing folders,
// reading and writing files, and the account's email. No sharing, file requests, contacts or account changes.
import { expect, it } from 'vitest';
import { createDropbox, DROPBOX_SCOPES } from '../../src/adapters/dropbox';
import { memoryKeyValue } from '../../src/engine/kv';

it('asks Dropbox for exactly the four scopes the app uses', async () => {
  const { url } = await createDropbox(memoryKeyValue()).beginSignIn('key', 'https://example.test/');
  const scopes = new URL(url).searchParams.get('scope')?.split(' ').sort();
  expect(scopes).toEqual(['account_info.read', 'files.content.read', 'files.content.write', 'files.metadata.read']);
  expect([...DROPBOX_SCOPES].sort()).toEqual(scopes);
});
