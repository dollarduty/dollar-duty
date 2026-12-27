// The register's new-transaction row: open or not, and what it opens with.
import { useEffect, useRef, useState } from 'react';
import { type CardPayment, cardPayment } from '../../engine/budget/plan';
import { useView } from '../data/context';
import { takePayment } from '../model/start-payment';
import { type Reopen, stillReopened, takeReopen, watchReopen } from '../model/undone-add';

export function useNewRow(accountId: string) {
  const view = useView();
  const [adding, setAdding] = useState(false);
  /** A row added here and undone, reopened with what was typed (model/undone-add.ts); its key remounts the new row. */
  const [reopened, setReopened] = useState<Reopen | null>(null);
  /** Record payment: the payment the new row starts with, as it was when pressed. */
  const [payment, setPayment] = useState<CardPayment | null>(null);
  const startPayment = () => {
    setPayment(cardPayment(view, accountId));
    setAdding(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked for on the way here (model/start-payment.ts), once
  useEffect(() => {
    if (takePayment(accountId)) startPayment();
  }, [accountId]);
  const reopenedNow = useRef<Reopen | null>(null);
  reopenedNow.current = reopened;
  useEffect(() => {
    const look = () => {
      const back = takeReopen(accountId);
      if (back) {
        setPayment(null);
        setReopened(back);
        setAdding(true);
      } else if (reopenedNow.current && !stillReopened(reopenedNow.current.entry)) {
        // Redo brought the transaction back: its draft closes.
        setReopened(null);
        setAdding(false);
      }
    };
    look();
    return watchReopen(look);
  }, [accountId]);
  const close = () => {
    setAdding(false);
    setPayment(null);
    setReopened(null);
  };

  return {
    adding,
    start: () => setAdding(true),
    startPayment,
    close,
    reopened,
    payment,
  };
}

export type NewRowState = ReturnType<typeof useNewRow>;
