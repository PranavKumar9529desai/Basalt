import {
  createEndpointTables,
  expectSuccess,
} from "@workspace/platform";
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
import { createBasaltHost } from "./app-shell/basaltHost";
import { ttiMark } from "./app-shell/tti";
import { getOrCreateBootTransport } from "./shared/session/bootTransport";

ttiMark("js_entry");

const basaltStart = window.__basaltStart ?? performance.now();

const DEV_CONSOLE_GUARD_KEY = "__BASALT_DEV_CONSOLE_INSTALLED__";
if (import.meta.env.DEV) {
  const win = window as unknown as Record<string, unknown>;
  if (!win[DEV_CONSOLE_GUARD_KEY]) {
    win[DEV_CONSOLE_GUARD_KEY] = true;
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
}

console.log(
  `[boot] bundle fetch+eval: ${(performance.now() - basaltStart).toFixed(1)} ms (splash visible since nav start)`,
);

const host = createBasaltHost();

if (import.meta.env.DEV || __VITE_BENCH__) {
  void import("./shared/agent")
    .then((agent) =>
      agent.install({
        allowMutate: import.meta.env.VITE_AGENT_MUTATE !== "0",
        devBridge: host.devBridge,
      }),
    )
    .catch((error: unknown) => {
      console.error("[agent] tool layer failed to install:", error);
    });
}

void host.boot().catch((error: unknown) => {
  console.error("[boot] BasaltHost failed to boot:", error);
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    host.dispose();
  });
}
