// The phone app's error boundary: a render error shows a calm card instead of a blank screen, with a Reload button in
// the app's usual button class. It never offers to restore or reset budget data.
import { Component, type ReactNode } from 'react';
import { ReportLink } from '../sheets/settings/report-problem';
import { dropStill } from './launch/drop-still';

interface State {
  message: string | null;
  error?: unknown;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error), error };
  }

  componentDidCatch() {
    dropStill();
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div className="app" role="alert">
        <div className="screen center">
          <div className="card center">
            <h1>Something went wrong</h1>
            <p className="muted small">{this.state.message}</p>
            <button type="button" className="ios-empty-button" onClick={() => window.location.reload()}>
              Reload
            </button>
            <ReportLink what="crash" crash={this.state.error} />
          </div>
        </div>
      </div>
    );
  }
}
