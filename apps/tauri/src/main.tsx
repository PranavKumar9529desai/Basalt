import { invoke } from "@tauri-apps/api/core";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import "./App.css";
import "../../../packages/ui/src/styles/globals.css";
import "../../../packages/ui/src/styles/editor.css";
import { ThemeProvider } from "./app-shell/ThemeProvider";
import { AppearanceEffects } from "./features/settings";
import { ttiMark } from "./app-shell/tti";

// TTI: first executable mark. Note: ES module imports hoist above this, so
// bundle-eval cost before this line is not captured — acceptable; the
// webview navigation start remains the frontend clock's zero.
ttiMark("js_entry");
// Show the main window once the dark inline splash has painted. The window is
// created `visible: false`, so the native/CEF white first frame never reaches
// the screen (Electron's `show:false` → `ready-to-show` pattern; CEF#3841
// confirmed background_color cannot be trusted for this on CEF 152).
import { getCurrentWindow } from "@tauri-apps/api/window";
requestAnimationFrame(() => {
  void getCurrentWindow().show();
});

// The visible "Loading Basalt…" splash covers everything before the first
// React paint — including bundle fetch+eval, which this log quantifies
// (window.__basaltStart is stamped by an inline script in index.html, before
// any module was fetched).
const basaltStart = window.__basaltStart ?? performance.now();
// Route webview console output through the Rust stdout relay so the app can be
// driven/inspected from the terminal without opening the WebKitGTK devtools
// (which can't be attached to from a script). Keeping the local console
// available too so devtools stay usable. In release builds BASALT_DEV_CONSOLE
// is unset and the invoke is a no-op on the Rust side.
if (import.meta.env.DEV) {
  for (const level of ["log", "info", "warn", "error"] as const) {
    const orig = console[level];
    console[level] = (...args: unknown[]) => {
      orig(...args);
      try {
        void invoke("dev_console", {
          msg: args
            .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
            .join(" "),
        });
      } catch {}
    };
  }
}

console.log(
  `[boot] bundle fetch+eval: ${(performance.now() - basaltStart).toFixed(1)} ms (splash visible since nav start)`,
);

import { routeTree } from "./routeTree.gen";

const router = createRouter({ routeTree });

// Augment the router's Register interface so typed `router`/Link helpers
// resolve route params at compile time.
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <AppearanceEffects />
      <RouterProvider router={router} />
    </ThemeProvider>
  </React.StrictMode>,
);
