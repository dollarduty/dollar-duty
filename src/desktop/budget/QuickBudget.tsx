// Quick Budget, the phone's month fills, as a bolt on each month's card (YNAB 4 has it per month), or a labelled button
// where there is room. Its menu fills the month's budgets
// from the months before. Setting every budget to zero replaces the month's amounts, so it asks in a dialog that says so;
// the other fills ask in a question hung from the bolt.
import { useRef, useState } from 'react';
import { addMonths, type Month } from '../../engine/budget/model';
import {
  type AutoAssignOption,
  autoAssignInputs,
  autoAssignMonthLabel,
  autoAssignOptions,
  autoAssignQuestion,
  type QuickBudgetFill,
  quickBudgetFills,
  TARGET_WORDS,
} from '../../engine/budget/plan';
import { addUp } from '../../engine/budget/totals';
import { autoAssignChange, quickBudgetChange, underfundedChange } from '../../engine/edit';
import { useChange, useView } from '../data/context';
import { monthName } from '../model/months';
import { Button, Confirm, Dialog, Icon, Menu, Paragraph, Popover, Stack, Tooltip } from '../kit';

export function QuickBudget(props: { month: Month; compact?: boolean }) {
  const view = useView();
  return view.rules === 'nynab' ? <AutoAssign {...props} /> : <YnabQuickBudget {...props} />;
}

/**
 * New YNAB's Auto-Assign, in place of Quick Budget on a budget kept on new YNAB's rules: its options for the month, each
 * with the figure YNAB's panel shows, asked first in a question hung from the bolt.
 */
function AutoAssign({ month, compact = false }: { month: Month; compact?: boolean }) {
  const view = useView();
  const change = useChange();
  const { currency } = view;
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState<AutoAssignOption | null>(null);
  const options = menu ? autoAssignOptions(autoAssignInputs(view, month.month)) : [];
  const named = monthName(month.month, currency.dates);
  return (
    <>
      {compact ? (
        <Tooltip text="Auto-Assign">
          <Button
            ref={trigger}
            variant="bare"
            aria-haspopup="menu"
            aria-label={`Auto-Assign, ${named}`}
            onPress={() => setMenu(true)}
            style={{ padding: 4 }}
          >
            <Icon name="bolt" size={14} />
          </Button>
        </Tooltip>
      ) : (
        <Button ref={trigger} variant="bare" aria-haspopup="menu" onPress={() => setMenu(true)}>
          <Icon name="bolt" size={12} style={{ marginRight: 4 }} /> Auto-Assign
        </Button>
      )}
      <Popover triggerRef={trigger} isOpen={menu} onOpenChange={setMenu} placement="bottom start">
        <Menu
          label="Auto-Assign"
          items={options.flatMap((o) => [
            ...(o.kind === 'reset-available' ? ([Menu.line] as const) : []),
            {
              name: o.kind,
              text: autoAssignMonthLabel(o.kind),
              figure: currency.plain(o.figure),
              disabled: !Object.keys(o.assign).length,
            },
          ])}
          onMenuSelect={(n) => {
            setMenu(false);
            setAsking(options.find((o) => o.kind === n) ?? null);
          }}
        />
      </Popover>
      {asking && (
        <Confirm
          triggerRef={trigger}
          message={autoAssignQuestion(
            asking,
            named,
            monthName(addMonths(month.month, -1), currency.dates),
            currency.format,
          )}
          onConfirm={() => {
            const c = autoAssignChange(asking, month.month);
            if (c) change(c);
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}

function YnabQuickBudget({ month, compact = false }: { month: Month; compact?: boolean }) {
  const view = useView();
  const change = useChange();
  const { currency } = view;
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState<QuickBudgetFill | null>(null);
  // New YNAB's Auto-Assign "Underfunded": every target's shortfall this month, offered first while any falls short.
  const [askingUnderfunded, setAskingUnderfunded] = useState(false);
  const underfunded = menu || askingUnderfunded ? underfundedChange(month) : null;
  const shortBy = underfunded && 'underfunded' in underfunded ? Object.values(underfunded.underfunded) : [];
  const fills = menu
    ? quickBudgetFills(view.months, month.month, view.today, currency, (m) => monthName(m, currency.dates))
    : [];
  const named = monthName(month.month, currency.dates);
  const everyZero = (f: QuickBudgetFill) => f.kind === 'zero';
  return (
    <>
      {compact ? (
        <Tooltip text="Quick budget">
          <Button
            ref={trigger}
            variant="bare"
            aria-haspopup="menu"
            aria-label={`Quick budget, ${named}`}
            onPress={() => setMenu(true)}
            style={{ padding: 4 }}
          >
            <Icon name="bolt" size={14} />
          </Button>
        </Tooltip>
      ) : (
        <Button ref={trigger} variant="bare" aria-haspopup="menu" onPress={() => setMenu(true)}>
          <Icon name="bolt" size={12} style={{ marginRight: 4 }} /> Quick budget
        </Button>
      )}
      <Popover triggerRef={trigger} isOpen={menu} onOpenChange={setMenu} placement="bottom start">
        <Menu
          items={[
            ...(shortBy.length
              ? ([
                  {
                    name: 'underfunded',
                    text: TARGET_WORDS.fill,
                    figure: currency.plain(addUp(shortBy, currency.digits)),
                  },
                  Menu.line,
                ] as const)
              : []),
            ...fills.filter((f) => !everyZero(f)).map((f) => ({ name: f.kind, text: f.label })),
            ...fills.filter(everyZero).flatMap((f) => [Menu.line, { name: f.kind, text: f.label }] as const),
          ]}
          onMenuSelect={(n) => {
            setMenu(false);
            if (n === 'underfunded') return setAskingUnderfunded(true);
            setAsking(fills.find((f) => f.kind === n) ?? null);
          }}
        />
      </Popover>
      {asking && everyZero(asking) && (
        <Dialog title={`Budget for ${named}`} width={420} onClose={() => setAsking(null)}>
          <Paragraph>{asking.question}</Paragraph>
          <Stack row justify="flex-end" gap={8} style={{ marginTop: 16 }}>
            <Button onPress={() => setAsking(null)}>Cancel</Button>
            <Button
              variant="primary"
              autoFocus
              onPress={() => {
                change(quickBudgetChange(asking.kind, month.month, view.today));
                setAsking(null);
              }}
            >
              {asking.label}
            </Button>
          </Stack>
        </Dialog>
      )}
      {askingUnderfunded && (
        <Confirm
          triggerRef={trigger}
          message={TARGET_WORDS.fillQuestion(shortBy.length, named, currency.format(addUp(shortBy, currency.digits)))}
          onConfirm={() => {
            if (underfunded) change(underfunded);
            setAskingUnderfunded(false);
          }}
          onCancel={() => setAskingUnderfunded(false)}
        />
      )}
      {asking && !everyZero(asking) && (
        <Confirm
          triggerRef={trigger}
          message={asking.question}
          onConfirm={() => {
            change(quickBudgetChange(asking.kind, month.month, view.today));
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}
