import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Catches a React crash: tells the player what happened, logs it, and reports it only with consent. */
import { Component } from "react";
import { reportError, track } from "./safetyApi";
export class ErrorBoundary extends Component {
    state = { error: null };
    static getDerivedStateFromError(error) {
        return { error };
    }
    componentDidCatch(error, info) {
        reportError("react", error.message, `${error.stack ?? ""}\n${info.componentStack ?? ""}`, "App");
    }
    render() {
        if (!this.state.error)
            return this.props.children;
        return (_jsx("div", { className: "safety-screen", role: "alert", children: _jsxs("div", { className: "safety-card", children: [_jsx("h2", { children: "Oops, NAMI hit a bug." }), _jsx("p", { children: "Your chats and memories are safe. Reload to carry on." }), _jsx("p", { className: "hint", children: "The error was written to NAMI's log file (data/logs/nami.log). If crash reports are on in Settings, it was also sent, without your chats or name." }), _jsx("div", { className: "safety-actions", children: _jsx("button", { className: "pill-btn", onClick: () => { track({ name: "crash_recovered", props: { where: "app" } }); location.reload(); }, children: "reload" }) })] }) }));
    }
}
