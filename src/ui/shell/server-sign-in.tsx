import { useState } from 'react';
import type { Account } from '../../engine/prefs/device';

/** The self-hosted server's first screen: its password, and why it is asked for again when the server ended the sign-in. */
export function ServerSignIn({ account }: { account: Account }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const signIn = async () => {
    setBusy(true);
    setFailure('');
    try {
      await account.signIn(password);
    } catch (e) {
      setFailure(String((e as Error)?.message ?? e));
      setBusy(false);
    }
  };
  return (
    <main className="server-sign-in">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void signIn();
        }}
      >
        <h1>Dollar Duty</h1>
        <p>
          {account.accessEnded()
            ? 'The server signed this device out. Sign in again; your changes are saved on this device.'
            : 'Your budgets are kept on this server.'}
        </p>
        <label className="key-field">
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onInput={(e) => setPassword(e.currentTarget.value)}
          />
        </label>
        {failure && <p role="alert">{failure}</p>}
        <button type="submit" className="primary" disabled={busy || !password}>
          {busy ? 'Signing In…' : 'Sign In'}
        </button>
      </form>
    </main>
  );
}
