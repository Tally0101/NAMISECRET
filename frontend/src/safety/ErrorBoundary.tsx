/** Catches a React crash: tells the player what happened, logs it, and reports it only with consent. */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError, track } from "./safetyApi";

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError("react", error.message, `${error.stack ?? ""}\n${info.componentStack ?? ""}`, "App");
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="safety-screen" role="alert">
        <div className="safety-card">
          <h2>Oops, NAMI hit a bug.</h2>
          <p>Your chats and memories are safe. Reload to carry on.</p>
          <p className="hint">The error was written to NAMI's log file (data/logs/nami.log). If crash reports are
            on in Settings, it was also sent, without your chats or name.</p>
          <div className="safety-actions">
            <button className="pill-btn" onClick={() => { track({ name: "crash_recovered", props: { where: "app" } }); location.reload(); }}>reload</button>
          </div>
        </div>
      </div>
    );
  }
}
