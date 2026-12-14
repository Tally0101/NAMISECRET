import { jsx as _jsx } from "react/jsx-runtime";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { ErrorBoundary } from "./safety/ErrorBoundary";
import { installGlobalErrorReporting } from "./safety/safetyApi";
import "./styles.css";
installGlobalErrorReporting(); // logged locally; sent only if the player opted in to crash reports
createRoot(document.getElementById("root")).render(_jsx(StrictMode, { children: _jsx(ErrorBoundary, { children: _jsx(App, {}) }) }));
