import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";
import { manualChunks } from "./vite/manualChunks";
import {
  assertCleanEntryPreload,
  bundleExcalidrawFonts,
  debugChunkEdges,
  injectReactProbeEntry,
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
  ...(process.env.BASALT_VITE_CACHE_DIR
    ? { cacheDir: path.resolve(process.env.BASALT_VITE_CACHE_DIR) }
    : {}),
  // The renderer lives in its own subtree so `src/main` and `src/preload`
  // (Node bundles) are never swept into the browser build.
  root: rendererRoot,
  publicDir: fileURLToPath(new URL("./src/renderer/public", import.meta.url)),
  // Relative asset URLs: the unreachable-dev-server fallback loads
  // `index.html` over `file://`, where an absolute `/assets/...` resolves to
  // the filesystem root. `./` keeps every emitted URL document-relative.
  base: "./",
  plugins: [
    injectReactProbeEntry(),
    bundleExcalidrawFonts(),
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
    // Two React instances in one page is unrecoverable (`useState` of null,
    // "Invalid hook call"), and a workspace + hoisted layout is exactly how
    // that happens: `packages/ui` resolves React through its own path while
    // the renderer resolves another, and no amount of module identity matching
    // saves a hook call bound to the wrong dispatcher. Pin the singletons.
    dedupe: ["react", "react-dom"],
    alias:
      process.env.VITE_BENCH === "1"
        ? [{ find: "react-dom/client", replacement: "react-dom/profiling" }]
        : undefined,
  },

  // Pre-bundle every runtime dep of `packages/ui` at cold start. The dev
  // scanner only walks what the entry graph can reach eagerly, and this
  // package's Chrome (settings content, recovery/switcher modals, the export
  // dialog) sits behind `React.lazy` boundaries — so `@radix-ui/react-scroll-area`
  // was discovered mid-session, Vite re-optimized while the page was live, the
  // reloaded page mixed two optimizer generations (`deps/chunk-*.js?v=A` next to
  // `deps/*.js?v=B`), and the Radix copy's React dispatcher was null inside
  // ScrollArea. Listing them here is the same work the scanner would do, just
  // deterministic — and an explicit entry can never trigger a re-optimize.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "@radix-ui/react-scroll-area",
      "@base-ui/react/accordion",
      "@base-ui/react/button",
      "@base-ui/react/checkbox",
      "@base-ui/react/context-menu",
      "@base-ui/react/dialog",
      "@base-ui/react/input",
      "@base-ui/react/menu",
      "@base-ui/react/popover",
      "@base-ui/react/select",
      "@base-ui/react/separator",
      "@base-ui/react/slider",
      "@base-ui/react/switch",
      "@base-ui/react/tabs",
      "@base-ui/react/tooltip",
      "clsx",
      "tailwind-merge",
      "class-variance-authority",
    ],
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
    // live in docs/performance-baseline.md.
    modulePreload: false,

    chunkSizeWarningLimit: 800,
    // Stage-1 bundler trial (#241): `vite` resolves to rolldown-vite so the
    // renderer builds on the Rust engine. Same-machine `vite build`, 3 runs
    // each: Rollup 220.9/133.4/192.5 s vs Rolldown 187.1/179.2/132.3 s
    // (median 192.5 -> 179.2 s). With the parity rules below the emitted
    // entry is 682,782 bytes (Rollup baseline 702,956) and every named
    // bucket is within ~5% of its baseline size.
    rollupOptions: {
      output: {
        // Rolldown turns function-form `manualChunks` into one advancedChunks
        // group that also captures dependencies. Rollup's rule table relies
        // on its own absorption, so turn recursion off and state it in the
        // rules instead. Pin the preload helper first so it keeps its own
        // micro-chunk regardless of what imports it.
        advancedChunks: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: "vite-preload",
              test: "vite/preload-helper",
              priority: 10,
            },
            { name: (id: string) => manualChunks(id) ?? null },
          ],
        },
      },
    },
  },

  // Dev-server contract with `scripts/build/dev-electron.mjs`: fixed port so the
  // harness can wait for readiness and hand the URL to Electron; a taken port
  // is a hard error rather than a silent second port the harness never finds.
  clearScreen: false,
  server: {
    port: devPort,
    strictPort: true,
    host: "127.0.0.1",
  },
}));
