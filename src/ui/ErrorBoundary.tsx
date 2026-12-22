import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  readonly children: ReactNode;
}
interface BoundaryState {
  readonly error: Error | null;
}

/**
 * Last-resort screen for an unexpected render error. Everything DraftForge shows is computed in the browser, so the
 * honest message is: nothing left your machine, reload to start from the synthetic pack. The details stay visible so
 * a bug report can include them.
 */
export class ErrorBoundary extends Component<Props, BoundaryState> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("DraftForge render error:", error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="fatal" role="alert" aria-labelledby="fatal-title">
        <h1 id="fatal-title">DraftForge hit an unexpected error</h1>
        <p>Nothing was sent anywhere: all data stays in this browser. Reload to start again from the synthetic pack.</p>
        <p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload DraftForge
          </button>
        </p>
        <details>
          <summary>Technical details</summary>
          <pre>{error.message}</pre>
        </details>
      </main>
    );
  }
}
