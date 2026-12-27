// Import on a register: files, as YNAB 4 takes them, and the linked bank accounts.
import { useRef, useState } from 'react';
import type { Account } from '../../engine/budget/model';
import { BANK_WORDS } from '../../engine/bank';
import { type FileAccount, readFiles } from '../../engine/edit';
import { useDevice, useOpenBudget, useView } from '../data/context';
import { Text } from '../kit';
import { ImportDialog } from './ImportDialog';

export function useImport(account: Account | null | undefined) {
  const view = useView();
  const open = useOpenBudget();
  const { bank } = useDevice();
  const picker = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState<{ files: FileAccount[]; problems: string[] } | null>(null);
  const [pulling, setPulling] = useState(false);
  // Import from Bank (docs/bank-import.md): the linked bank accounts pulled, then the same Import Transactions as a file's.
  const pullBank = async () => {
    setPulling(true);
    const got = await bank.pull(open.path, view.currency, account?.id);
    setPulling(false);
    setImporting(got);
  };
  const parts = (
    <>
      {/* Desktop's Import: QIF, OFX, QFX and CSV files, several at once. */}
      <input
        ref={picker}
        type="file"
        accept=".qif,.ofx,.qfx,.csv"
        multiple
        hidden
        aria-label="Choose files to import"
        onChange={async (e) => {
          const chosen = [...(e.target.files ?? [])];
          e.target.value = '';
          if (!chosen.length) return;
          const files = await Promise.all(
            chosen.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
          );
          const read = readFiles(files, view.currency.digits);
          setImporting({ files: read.accounts, problems: read.problems });
        }}
      />
      {pulling && <Text style={{ color: 'var(--d-muted)', marginRight: 10 }}>{BANK_WORDS.pulling}</Text>}
      {importing && (
        <ImportDialog
          files={importing.files}
          problems={importing.problems}
          accountId={account ? account.id : null}
          onClose={() => setImporting(null)}
        />
      )}
    </>
  );
  return { pickFiles: () => picker.current?.click(), pullBank, pulling, parts };
}
