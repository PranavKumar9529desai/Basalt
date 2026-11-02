import { fileURLToPath } from "node:url";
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
const devPort = Number(process.env.PORT ?? 1425);
// Absolute so the config is correct regardless of the caller's cwd (Vite
// resolves a relative `root` against process.cwd(), which differs between
// `--cwd apps/desktop` scripts and repo-root invocations).
const rendererRoot = fileURLToPath(new URL("./src/renderer", import.meta.url));
// Typed as the engine's literal union: a widened `string[]` fails the config
// type check, so the build silently loses its dead-code strip.
const PROD_ESBUILD_DROP: ("console" | "debugger")[] = ["console", "debugger"];

export default defineConfig(async () => ({
  // The renderer lives in its own subtree so `src/main` and `src/preload`
  // (Node bundles) are never swept into the browser build.
  root: rendererRoot,
  publicDir: fileURLToPath(new URL("./src/renderer/public", import.meta.url)),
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
    // Paths are resolved against the vite root (`src/renderer`), not the
    // package root: the generator's `./src/routes` default would otherwise
    // point at `src/renderer/src/routes`.
    TanStackRouterVite({
      routesDirectory: "./routes",
      generatedRouteTree: "./routeTree.gen.ts",
    }),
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
  worker: { format: "es" as const },
  esbuild: {
    drop: process.env.NODE_ENV === "production" ? PROD_ESBUILD_DROP : [],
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
    // Emitted into the package's own `dist/`, next to `dist/main` and
    // `dist/preload`, so electron-builder ships `dist/**` unchanged.
    outDir: fileURLToPath(new URL("./dist/renderer", import.meta.url)),
    emptyOutDir: true,
    // Off: measured on the Chromium-152 webview 2026-10-10, interleaved 3+3
    // A/B, no difference in `nav: responseEnd -> js_entry` (229.7 vs 229.4 ms)
    // or TTI webview (739.9 vs 732.0). The hint only hides chunk *discovery*
    // delay; siblings fetch in ~1 ms from the localhost cache. A/B numbers
    // live in docs/performance-baseline.md. The old WebKitGTK-preload-warning
    // reason is gone now that the bare entry edges are severed.
    modulePreload: false,

    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },

  // Dev-server contract with `scripts/dev-electron.mjs`: fixed port so the
  // harness can wait for readiness and hand the URL to Electron; a taken port
  // is a hard error rather than a silent second port the harness never finds.
  clearScreen: false,
  server: {
    port: devPort,
    strictPort: true,
    host: "127.0.0.1",
  },
}));
