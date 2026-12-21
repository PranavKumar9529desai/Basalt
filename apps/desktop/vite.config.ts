import path from "node:path";
import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";
import { chunkGroups } from "./vite/manualChunks.ts";
import {
  assertCleanEntryPreload,
  bundleExcalidrawFonts,
  debugChunkEdges,
  injectReactProbeEntry,
  resolveTailwindSources,
  severEntryPreloadEdges,
} from "./vite/plugins.ts";
const devPort = Number(process.env.PORT ?? 1425);
// Absolute so the config is correct regardless of the caller's cwd (Vite
// resolves a relative `root` against process.cwd(), which differs between
// `--cwd apps/desktop` scripts and repo-root invocations).
const rendererRoot = fileURLToPath(new URL("./src/renderer", import.meta.url));
// Vite 8 does not set NODE_ENV for `vite build`; derive production from the
// config environment so the dev-only commit tap and bench commands cannot be
// registered in a stock release bundle.
export default defineConfig(async ({ command, mode }) => {
  const productionBuild = command === "build" && mode === "production";
  const benchBuild = process.env.VITE_BENCH === "1";

  return {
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
      // Dev and VITE_BENCH=1 register the commit tap; a stock release build
      // gets no hook and no counter in any emitted chunk.
      ...(benchBuild || !productionBuild ? [injectReactProbeEntry()] : []),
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
      // @vitejs/plugin-react v6 handles Fast Refresh with Oxc and removed its
      // inline `babel` option. The compiler stays active through the exported
      // preset on the Babel bridge.
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      wasm(),
    ],
    worker: { format: "es" as const },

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
      alias: benchBuild
        ? [{ find: "react-dom/client", replacement: "react-dom/profiling" }]
        : undefined,
    },

    // Pre-bundle every runtime dep of `packages/ui` at cold start. The dev
    // scanner only walks what the entry graph can reach eagerly, and this
    // package's Chrome (settings content, recovery/switcher modals, the export
    // dialog) sits behind `React.lazy` boundaries — so a lazily-discovered
    // primitive subpath used to trigger a mid-session re-optimize, the reloaded
    // page mixed two optimizer generations (`deps/chunk-*.js?v=A` next to
    // `deps/*.js?v=B`), and the vendor copy's React dispatcher was null inside
    // the primitive. Listing the `@ui-sdk/react` subpaths actually imported by
    // the adapters (grep of apps/packages src, #393 audit) is the same work the
    // scanner would do, just deterministic — and an explicit entry can never
    // trigger a re-optimize. `@ui-sdk/core` is reached through these entries;
    // no src module imports it directly.
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "@ui-sdk/react/accordion",
        "@ui-sdk/react/alert-dialog",
        "@ui-sdk/react/autocomplete",
        "@ui-sdk/react/button",
        "@ui-sdk/react/calendar",
        "@ui-sdk/react/checkbox",
        "@ui-sdk/react/combobox",
        "@ui-sdk/react/dialog",
        "@ui-sdk/react/input",
        "@ui-sdk/react/label",
        "@ui-sdk/react/menu",
        "@ui-sdk/react/popover",
        "@ui-sdk/react/progress",
        "@ui-sdk/react/scroll-area",
        "@ui-sdk/react/segmented-control",
        "@ui-sdk/react/select",
        "@ui-sdk/react/separator",
        "@ui-sdk/react/slider",
        "@ui-sdk/react/switch",
        "@ui-sdk/react/tabs",
        "@ui-sdk/react/textarea",
        "@ui-sdk/react/toggle",
        "@ui-sdk/react/tooltip",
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
      __VITE_BENCH__: JSON.stringify(benchBuild),
    },

    build: {
      // Emitted into `dist-bench/renderer` for VITE_BENCH=1 so benchmark
      // builds never overwrite `dist/renderer` or break production chunk tests.
      outDir: fileURLToPath(
        new URL(benchBuild ? "./dist-bench/renderer" : "./dist/renderer", import.meta.url),
      ),
      emptyOutDir: true,
      // Off: measured on the Chromium-152 webview 2026-10-10, interleaved 3+3
      // A/B, no difference in `nav: responseEnd -> js_entry` (229.7 vs 229.4 ms)
      // or TTI webview (739.9 vs 732.0). The hint only hides chunk *discovery*
      // delay; siblings fetch in ~1 ms from the localhost cache. A/B numbers
      // live in docs/performance-baseline.md.
      modulePreload: false,

      // Vite's default `baseline-widely-available` targets Chrome 111+; the
      // packaged runtime is Electron 45's Chromium 156. Target the runtime so
      // syntax the webview parses natively is not lowered. [hypothesis] Oxc
      // lowers syntax and injects no polyfills, so a material bundle-size
      // regression against the baseline target is not expected; no committed
      // scorecard backs that expectation.
      target: "chrome156",

      // Lazy vendor chunks (mermaid + excalidraw) are intentionally large and
      // bounded by per-band ceilings in vite/chunks.test.ts; keep the build
      // reporter from flagging those known bands on every build.
      chunkSizeWarningLimit: 4_300,
      // Vite 8 bundles with Rolldown. `codeSplitting` replaces both the
      // deprecated function-form `manualChunks` shim and `advancedChunks`;
      // the verified rule table lives in ./vite/manualChunks.ts. Dependency
      // recursion is off so a feature group cannot absorb the vendor buckets.
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: chunkGroups,
          },
          // esbuild's `drop` became an Oxc minifier option in Vite 8. Only a
          // stock production build strips console/debugger; dev and the bench
          // binary keep them.
          minify: productionBuild
            ? { compress: { dropConsole: true, dropDebugger: true } }
            : undefined,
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
  };
});
