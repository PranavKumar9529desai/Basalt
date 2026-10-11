import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import "./App.css";
import "@workspace/ui/styles/globals.css";
import "@workspace/ui/styles/editor.css";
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
// A second launch of the app focuses this window instead of dying in CEF's
// process singleton (Rust: core/single_instance.rs). A compositor that refuses
// an activate request still gets the window back on screen.
const currentWindow = getCurrentWindow();
requestAnimationFrame(() => {
  void currentWindow.show();
});

void listen<void>("app://instance-focus", () => {
  void currentWindow.show();
  void currentWindow.setFocus();
});

// DEV diagnostic — log every Ctrl/Shift keydown AND keyup so we can see
// exactly what CEF delivers on the FIRST press vs auto-repeat (key repeat),
// and whether the keyup carries the modifiers (the recovery path). Symptom
// under investigation: Ctrl+Shift+T only fires after holding because the
// first keydown is swallowed as a Chromium accelerator. Remove once the
// root cause is confirmed and fixed.
if (import.meta.env.DEV) {
  const logKey = (phase: string) => (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      console.log(
        `[kb-diag] ${phase} key=${JSON.stringify(e.key)} code=${JSON.stringify(e.code)} ` +
          `ctrl=${e.ctrlKey} shift=${e.shiftKey} meta=${e.metaKey} alt=${e.altKey} repeat=${e.repeat}`,
      );
    }
  };
  window.addEventListener("keydown", logKey("keydown"));
  window.addEventListener("keyup", logKey("keyup"));
}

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

// TEMP (sandbox A/B experiment): auto-run the graph surface in VITE_BENCH
// builds so GPU-vs-software numbers can be captured without hand-clicking the
// palette. Revert once the measurement is done.
if (__VITE_BENCH__) {
  void (async () => {
    await import("./shared/benchmarks/registrations");
    await import("./shared/commands/devBenchmarks");
    const w = window as unknown as { runBench?: (id: string) => void };
    const tick = setInterval(() => {
      if (typeof w.runBench === "function") {
        clearInterval(tick);
        // Let the vault finish loading before the graph opens.
        setTimeout(() => w.runBench?.("graph"), 15000);
      }
    }, 500);
  })();
}
