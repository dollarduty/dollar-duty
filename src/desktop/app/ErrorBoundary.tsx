// The desktop app's error boundary: the same calm words as the phone's, with the desktop kit's primary button. It never
// offers to restore or reset budget data.
import { Component, type ReactNode } from 'react';
import { Button, Paragraph } from '../kit';
import { Centered } from './Centered';
import { ReportLink } from './ReportProblem';

interface State {
  message: string | null;
  error?: unknown;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error), error };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <Centered>
        <div role="alert">
          <Paragraph style={{ fontSize: 'var(--fs-title)', fontWeight: 'var(--fw-semibold)', marginBottom: 8 }}>
            Something went wrong
          </Paragraph>
          <Paragraph tone="muted" style={{ fontSize: 'var(--fs-small)' }}>
            {this.state.message}
          </Paragraph>
          <Button variant="primary" onPress={() => window.location.reload()}>
            Reload
          </Button>{' '}
          <ReportLink what="crash" crash={this.state.error} />
        </div>
      </Centered>
    );
  }
}
