import { createRouter, RouterProvider } from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import "./App.css";
import "../../../packages/ui/src/styles/globals.css";
import "../../../packages/ui/src/styles/editor.css";
import { ThemeProvider } from "./app-shell/ThemeProvider";
import { AppearanceEffects } from "./features/settings/lib/appearance-effects";
import { ttiMark } from "./shared/tti";

// TTI: first executable mark. Note: ES module imports hoist above this, so
// bundle-eval cost before this line is not captured — acceptable; the
// webview navigation start remains the frontend clock's zero.
ttiMark("js_entry");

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
