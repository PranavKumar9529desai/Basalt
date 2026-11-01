import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";
import { manualChunks } from "./vite/manualChunks";
import {
  assertCleanEntryPreload,
  debugChunkEdges,
  resolveTailwindSources,
  severEntryPreloadEdges,
} from "./vite/plugins";
// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async () => ({
  // Relative asset URLs: the packaged Electron app loads `index.html` over
  // `file://`, where an absolute `/assets/...` would resolve to the filesystem
  // root. `./` keeps every emitted URL relative to the document.
  base: "./",
  plugins: [
    severEntryPreloadEdges(),
    assertCleanEntryPreload(),
    process.env.BUILD_DEBUG_CHUNKS && debugChunkEdges(),

    resolveTailwindSources(),
    tailwindcss(),
    TanStackRouterVite(),
    react({
      babel: {
        plugins: [
          [
            "babel-plugin-react-compiler",
            {
              target: "19",
              sources: (filename: string) => {
                return (
                  !filename.includes("node_modules") &&
                  (filename.includes("/src/") ||
                    filename.includes("/packages/"))
                );
              },
            },
          ],
        ],
      },
    }),
    wasm(),
  ],
  worker: { format: "es" },
  esbuild: {
    drop: process.env.NODE_ENV === "production" ? ["console", "debugger"] : [],
  },

  // The prod-benchmark build (VITE_BENCH=1) measures real release-binary
  // numbers, and render-commit attribution (`<Profiler>` via RenderProbe) is
  // disabled in stock production React. Swap react-dom/client for the
  // official profiling build ONLY in the bench binary (alias at build time,
  // per react.dev); plain prod keeps the fast incremental build. Both pull
  // react-dom 19.2.4 from the workspace catalog — no version skew.
  resolve: {
    alias:
      process.env.VITE_BENCH === "1"
        ? [{ find: "react-dom/client", replacement: "react-dom/profiling" }]
        : undefined,
  },

  // The prod-benchmark flag: `VITE_BENCH=1` bakes benchmark commands
  // (dev:watchdog, dev:editor-benchmark, …) into a release binary. Defined
  // as a literal boolean so plain prod builds fold the registration blocks
  // to dead code and tree-shake them entirely (a bare
  // `import.meta.env.VITE_BENCH === "1"` check survives minification as
  // dead-but-shipped code).
  define: {
    __VITE_BENCH__: JSON.stringify(process.env.VITE_BENCH === "1"),
  },

  build: {
    // Off: measured on CEF (Chromium 152) 2026-10-10, interleaved 3+3 A/B, no
    // difference in `nav: responseEnd -> js_entry` (229.7 vs 229.4 ms) or TTI
    // webview (739.9 vs 732.0). The hint only hides chunk *discovery* delay;
    // siblings fetch in ~1 ms from the localhost cache. A/B numbers live in
    // docs/performance-baseline.md. The old WebKitGTK-preload-warning reason
    // is gone now that the bare entry edges are severed.
    modulePreload: false,

    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
