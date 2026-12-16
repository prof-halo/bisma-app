import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import { AuthProvider } from "./lib/auth";
import { captureInstallPrompt, isAndroidApp, isDesktopApp } from "./lib/install";
import App from "./App";
import "./index.css";

// Browsers and home-screen installs: offline copy via the service worker.
// Windows and Android apps load the live site every time, so they run without one
// (a refresh then never shows a half-updated offline copy).
if (isDesktopApp() || isAndroidApp()) {
  void navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => void r.unregister()));
} else {
  registerSW({ immediate: true });
}
captureInstallPrompt();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider><App /></AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
