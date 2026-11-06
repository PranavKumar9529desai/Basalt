import { invoke } from "@workspace/platform";
import { getCurrentWindow } from "@workspace/platform";
import {
  createHashHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import "./App.css";
import "@workspace/ui/styles/globals.css";
import "@workspace/ui/styles/typography.css";
import "@workspace/ui/styles/editor.css";
import "@workspace/ui/styles/obsidian-bridge.css";
import { ThemeProvider } from "./app-shell/ThemeProvider";
import { AppearanceEffects } from "./features/settings";
import { ttiMark } from "./app-shell/tti";
import { appEventBridge } from "./shared/events";

// TTI: first executable mark. Note: ES module imports hoist above this, so
// bundle-eval cost before this line is not captured — acceptable; the
// webview navigation start remains the frontend clock's zero.
ttiMark("js_entry");
// Show the main window once the dark inline splash has painted. The window is
// created `visible: false`, so the native/CEF white first frame never reaches
// the screen (Electron's `show:false` → `ready-to-show` pattern; CEF#3841
// confirmed background_color cannot be trusted for this on CEF 152).
// A second launch of the app focuses this window instead of dying in CEF's
// process singleton (Rust: core/single_instance.rs). A compositor that refuses
// an activate request still gets the window back on screen.
const currentWindow = getCurrentWindow();
void currentWindow.show();

void appEventBridge.init(null);
appEventBridge.subscribe("app:focus", () => {
  void currentWindow.show();
  void currentWindow.setFocus();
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
import {
  registerRouterInvalidator,
  isInitialMountComplete,
} from "./shared/services/routerInvalidator";

// Packaged builds load the renderer from a `file://` URL, where the pathname is
// `/…/app.asar/dist/renderer/index.html` and browser history can never match
// the single `/` route (the window rendered "Not Found"). Hash history keeps
// the same route table but resolves against the fragment, so the packaged app
// boots identically to dev.
const router = createRouter({
  routeTree,
  history: createHashHistory(),
});
registerRouterInvalidator(() => router.invalidate());

let routerTransitionFn: ((fn: () => void) => void) | null = null;
Object.defineProperty(router, "startTransition", {
  configurable: true,
  enumerable: true,
  get() {
    return (fn: () => void) => {
      if (!isInitialMountComplete()) {
        fn();
      } else if (routerTransitionFn) {
        routerTransitionFn(fn);
      } else {
        React.startTransition(fn);
      }
    };
  },
  set(fn: (cb: () => void) => void) {
    routerTransitionFn = fn;
  },
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement, {
  onCaughtError: (err, info) => {
    console.error("[React:caught]", err, info.componentStack);
  },
  onUncaughtError: (err, info) => {
    console.error("[React:uncaught]", err, info.componentStack);
  },
}).render(
  <React.StrictMode>
    <ThemeProvider>
      <AppearanceEffects />
      <RouterProvider router={router} />
    </ThemeProvider>
  </React.StrictMode>,
);
