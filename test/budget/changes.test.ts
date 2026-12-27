// The changes a budget session tells its watchers of: each one hears of every change with the budget it was for and the
// receipts of that change, and a watcher can come and go while changes are being told.
import { describe, expect, it, vi } from 'vitest';
import { createChanges } from '../../src/engine/budget/session/changes';
import type { Receipt } from '../../src/engine/budget/session/types';

const undone = (entry: string): Receipt => ({ kind: 'undone', entry });

describe('the changes a session tells its watchers of', () => {
  it('tells every watcher of each emit, with its budget and its receipts', () => {
    const changes = createChanges();
    const heard = vi.fn();
    changes.watch(heard);
    changes.emit('/A', [undone('e1')]);
    changes.emit(null);
    expect(heard).toHaveBeenNthCalledWith(1, { budget: '/A', told: [undone('e1')] });
    expect(heard).toHaveBeenNthCalledWith(2, { budget: null, told: [] });
  });

  it('sends an empty list of receipts when the emit has none', () => {
    const changes = createChanges();
    const heard = vi.fn();
    changes.watch(heard);
    changes.emit('/A');
    expect(heard).toHaveBeenCalledWith({ budget: '/A', told: [] });
  });

  it('stops telling a watcher once its stop function is called', () => {
    const changes = createChanges();
    const heard = vi.fn();
    const stop = changes.watch(heard);
    stop();
    changes.emit('/A');
    expect(heard).not.toHaveBeenCalled();
  });

  it('does not tell a watcher added during an emit about that same emit', () => {
    const changes = createChanges();
    const late = vi.fn();
    changes.watch(() => changes.watch(late));
    changes.emit('/A');
    expect(late).not.toHaveBeenCalled();
    changes.emit('/A');
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('a watcher that stops during an emit does not stop the others', () => {
    const changes = createChanges();
    const other = vi.fn();
    let stop = () => {};
    stop = changes.watch(() => stop());
    changes.watch(other);
    changes.emit('/A');
    expect(other).toHaveBeenCalledTimes(1);
  });
});
