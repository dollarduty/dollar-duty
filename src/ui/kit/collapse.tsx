// A section's rows opening and closing on the system spring, the one fold every list on the phone uses: the Budget
// tab's groups, Accounts' groups and the Scheduled Transactions band. The rows stay mounted while closed (hidden, so
// out of the tab order and the accessibility tree), so a swipe or an edit in progress survives a close and reopen.
// The CSS is .ios-collapse in ios/components.css.
import type { ReactNode } from 'react';

export function Collapse({
  open,
  className = '',
  children,
}: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`ios-collapse ${className} ${open ? '' : 'closed'}`}>
      <div className="ios-collapse-inner">{children}</div>
    </div>
  );
}
