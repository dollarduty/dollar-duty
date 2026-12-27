// A first read of the budget that stopped: the non-Budget phone tabs show this instead of an endless loading skeleton,
// with the same words the Budget tab uses for that problem (firstOpenWords / problemWords).
import type { Problem } from '../../../engine/budget/session';
import { firstOpenWords, problemWords } from '../../../engine/words/problem';

export function OpenProblemCard({ problem }: { problem: Problem | null }) {
  if (problem?.kind === 'failed') {
    return (
      <div className="card muted center" role="alert">
        Could not load your budget yet.
        <p>{problemWords(problem)}</p>
      </div>
    );
  }
  return (
    <div className="card muted center" role="alert">
      {problem ? firstOpenWords(problem) : 'Could not load your budget yet.'}
    </div>
  );
}
