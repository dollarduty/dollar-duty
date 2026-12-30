// The title bar's months control: how many months the budget shows. It is a calendar with the choice beside it, and one
// click steps to the next choice (one, two, three, then one again). The page shows that many whatever the window's
// width, scrolling sideways where they don't fit (budget-grid.ts shownMonths). Off the budget there is none.
import { Button, Icon, Tooltip } from '../kit';
import { MOST_MONTHS } from '../model/budget-grid';
import { useMonths } from '../ui/commands';

export function MonthsButton() {
  const months = useMonths();
  if (!months) return null;
  const { most, choose } = months;
  const next = (most % MOST_MONTHS) + 1;
  return (
    <Tooltip text="Months shown">
      <Button
        variant="bare"
        className="dd-quiet dd-bar-btn dd-months-btn k-btn-medium"
        aria-label={`Months shown: ${most}`}
        onPress={() => choose(next)}
      >
        <Icon name="calendar" size={14} />
        <span className="dd-months-count">{most}</span>
      </Button>
    </Tooltip>
  );
}
