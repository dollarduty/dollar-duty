// The desktop app's error boundary: keeps the app as it was as a still backdrop and puts the crash in a dialog over it.
// Reload starts fresh; the report has the app's own words and the error, and never offers to restore or reset budget data.
import { Component, type ReactNode } from 'react';
import { Button, Dialog, Paragraph, Stack } from '../kit';
import { ReportLink } from './ReportProblem';

interface State {
  message: string | null;
  error?: unknown;
  /** The app's DOM before React unmounted it: the background behind the crash dialog. */
  background?: Node[];
}

/** Captured in getDerivedStateFromError, before React commits the dialog over the old screen. */
function screenBefore(): Node[] | undefined {
  if (typeof document === 'undefined') return undefined;
  const root = document.getElementById('root');
  return root?.firstChild ? Array.from(root.childNodes, (node) => node.cloneNode(true)) : undefined;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error), error, background: screenBefore() };
  }

  private holdBackground = (el: HTMLDivElement | null) => {
    if (el) for (const node of this.state.background ?? []) el.append(node);
  };

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div role="alert">
        {this.state.background && <div className="dd-crash-bg" aria-hidden="true" inert ref={this.holdBackground} />}
        <Dialog title="Something went wrong" width={460}>
          <Stack style={{ gap: 16 }}>
            <Paragraph tone="muted" style={{ margin: 0 }}>
              {this.state.message}
            </Paragraph>
            <Stack row gap={8}>
              <Button variant="primary" autoFocus onPress={() => window.location.reload()}>
                Reload
              </Button>
              <ReportLink what="crash" crash={this.state.error} />
            </Stack>
          </Stack>
        </Dialog>
      </div>
    );
  }
}
