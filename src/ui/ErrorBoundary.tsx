import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  readonly children: ReactNode;
  /** Recovery action. Defaults to reopening the app at its own path, which drops any ?demo=... query and #route hash. */
  readonly onRecover?: () => void;
}
interface BoundaryState {
  readonly failed: boolean;
  readonly detail: string;
}

const MAX_DETAIL = 500;

/** Anything can be thrown in JavaScript (even an Error whose message getter throws): keep a short, safe text for the details. */
function describeThrown(value: unknown): string {
  try {
    const text = value instanceof Error ? value.message || value.name : value;
    if (typeof text === "string" && text !== "") return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL)}...` : text;
  } catch {
    // fall through to the generic text
  }
  return "Unknown error";
}

/** Reopen the app at its own origin and path, without query or hash (a broken ?demo= scenario cannot crash it again). */
function reopenApp(): void {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  window.location.assign(url.href);
}

/**
 * Last-resort screen for an unexpected render error, so the user never sees a blank page. The recovery action reopens the
 * app without URL parameters (a broken ?demo= scenario cannot crash it again). The details stay collapsed.
 */
export class ErrorBoundary extends Component<Props, BoundaryState> {
  override state: BoundaryState = { failed: false, detail: "" };
  private heading: HTMLHeadingElement | null = null;

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failed: true, detail: describeThrown(error) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("DraftForge render error:", error, info.componentStack);
  }

  override componentDidMount(): void {
    // The failure can happen on the very first render, when the boundary mounts directly in its failed state.
    if (this.state.failed) this.heading?.focus();
  }

  override componentDidUpdate(_prev: Props, prevState: BoundaryState): void {
    if (this.state.failed && !prevState.failed) this.heading?.focus();
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="fatal">
        <div role="alert">
          <h1
            id="fatal-title"
            tabIndex={-1}
            ref={(el) => {
              this.heading = el;
            }}
          >
            DraftForge could not display this view
          </h1>
          <p>
            Your data is processed locally in this browser. Reloading will discard any unsaved changes.
          </p>
        </div>
        <p>
          <button type="button" className="btn btn-primary" onClick={this.props.onRecover ?? reopenApp}>
            Reload DraftForge
          </button>
        </p>
        <details>
          <summary>Technical details</summary>
          <pre>{this.state.detail}</pre>
        </details>
      </main>
    );
  }
}
