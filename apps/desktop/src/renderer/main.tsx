import {
  createEndpointTables,
  expectSuccess,
} from "@workspace/platform";
import { getOrCreateBootTransport } from "./shared/session/bootTransport";
import {
  createHashHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter/opsz.css";
import "@fontsource-variable/inter/opsz-italic.css";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/newsreader/opsz-italic.css";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "./App.css";
import "@workspace/ui/styles/globals.css";
import "@workspace/ui/styles/typography.css";
import "@workspace/ui/styles/editor.css";
import "@workspace/ui/styles/obsidian-bridge.css";
import "@workspace/ui/styles/sash.css";
import { startThemeSync } from "./shared/session/themeSync";
import { AppearanceEffects } from "./features/settings";
import { ttiMark } from "./app-shell/tti";

// TTI: first executable mark. Note: ES module imports hoist above this, so
// bundle-eval cost before this line is not captured — acceptable; the
// webview navigation start remains the frontend clock's zero.
ttiMark("js_entry");
// The window is created hidden and revealed by the main process on
// ready-to-show via showInactive, so dev HMR reloads here never request
// activation from the compositor. A second launch focuses this window
// instead of dying in the single-instance lock (Rust: core/single_instance.rs).

// The visible "Loading Basalt…" splash covers everything before the first
// React paint — including bundle fetch+eval, which this log quantifies
// (window.__basaltStart is stamped by an inline script in index.html, before
// any module was fetched).
const basaltStart = window.__basaltStart ?? performance.now();
// Route renderer console output through the Rust stdout relay so the app can
// be driven/inspected from the terminal without a devtools window attached.
// Keeping the local console available too so devtools stay usable.
// In release builds BASALT_DEV_CONSOLE
// is unset and the console call is a no-op on the Rust side.
if (import.meta.env.DEV) {
  const devEndpoints = createEndpointTables(getOrCreateBootTransport());
  for (const level of ["log", "info", "warn", "error"] as const) {
    const orig = console[level];
    console[level] = (...args: unknown[]) => {
      orig(...args);
      try {
        void devEndpoints.queries
          .dev_console({
            msg: args
              .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
              .join(" "),
          })
          .then(expectSuccess);
      } catch {}
    };
  }
}

console.log(
  `[boot] bundle fetch+eval: ${(performance.now() - basaltStart).toFixed(1)} ms (splash visible since nav start)`,
);

// Agent tool layer (scripts/agent): installed for dev and bench builds only.
// The import MUST stay dynamic — a static import keeps the tool modules
// reachable in a production graph, and the gate would then skip only the call
// while shipping every tool body. Never re-export this from `shared/index.ts`.
if (import.meta.env.DEV || __VITE_BENCH__) {
  void import("./shared/agent")
    .then((agent) =>
      agent.install({ allowMutate: import.meta.env.VITE_AGENT_MUTATE !== "0" }),
    )
    .catch((error: unknown) => {
      // Silent failure would make `agent:doctor` blame the build instead.
      console.error("[agent] tool layer failed to install:", error);
    });
}

import { routeTree } from "./routeTree.gen";
import { isInitialMountComplete } from "./shared/actions/appRuntimeRef";

// Packaged builds load the renderer from a `file://` URL, where the pathname is
// `/…/app.asar/dist/renderer/index.html` and browser history can never match
// the single `/` route (the window rendered "Not Found"). Hash history keeps
// the same route table but resolves against the fragment, so the packaged app
// boots identically to dev.
const router = createRouter({
  routeTree,
  history: createHashHistory(),
});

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

startThemeSync();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement, {
  onCaughtError: (err, info) => {
    console.error("[React:caught]", err, info.componentStack);
  },
  onUncaughtError: (err, info) => {
    console.error("[React:uncaught]", err, info.componentStack);
  },
}).render(
  <React.StrictMode>
    <AppearanceEffects />
    <RouterProvider router={router} />
  </React.StrictMode>,
);
