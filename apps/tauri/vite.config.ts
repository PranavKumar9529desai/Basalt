import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";
import path from "node:path";
import type { Plugin } from "vite";
// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
// Tailwind v4: `@source` paths in App.css are relative to the vite root.
// The compiler resolves relative `@source` strings against a base that is
// neither the CSS dir nor the vite root (known resolution quirk), silently
// dropping sources. Rewrite them to absolute paths at build time — this is
// the form that provably compiles (verified vs relative forms).
function resolveTailwindSources(): Plugin {
  let root = "";
  return {
    name: "resolve-tailwind-sources",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
    },
    transform(code, id) {
      if (!/\.[cm]?css($|\?)/.test(id) || !code.includes("@source")) return;
      return code.replace(/@source\s+"([^"]+)"/g, (match, p) =>
        /\//.test(p) && !p.startsWith("/")
          ? `@source "${path.resolve(root, p).split(path.sep).join("/")}"`
          : match,
      );
    },
  };
}
export default defineConfig(async () => ({
  plugins: [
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
    // Desktop app: chunks load from local disk, no HTTP cache concerns.
    // Vendor separation = parallel parse of independent chunks at startup
    // and a smaller entry chunk (ADR-020 move 3).
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          // Precise matches — a broad `includes("react")` would sweep
          // @tanstack/react-* and friends into the React chunk.
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id))
            return "react-vendor";
          // Core CM only. Three traps live here (all verified the hard way):
          //  - @codemirror/lang-*  → lazy mode wrappers
          //  - language-data       → dynamic-import hub (issue rollup#5627:
          //    hub in a manual chunk merges every mode in with it)
          //  - legacy-modes        → ~80 stream-language modes
          //  - @lezer/<language>   → generated parser tables (BIG); only
          //    common/lr/highlight are true core.
          if (
            /[\\/]node_modules[\\/]@codemirror[\\/](?!lang-|language-data|legacy-modes)/.test(
              id,
            ) ||
            /[\\/]node_modules[\\/]@lezer[\\/](common|lr|highlight)[\\/]/.test(
              id,
            ) ||
            /[\\/]node_modules[\\/](@uiw|codemirror)[\\/]/.test(id) ||
            /[\\/]node_modules[\\/](style-mod|w3c-keyname|crelt)[\\/]/.test(id)
          )
            return "codemirror-vendor";
          if (/[\\/]node_modules[\\/]@tabler[\\/]/.test(id)) return "icons";
          // Canvas graph and layout dependencies — isolated from main note view
          if (/[\\/]node_modules[\\/](@xyflow|d3-|internmap)[\\/]/.test(id))
            return "xyflow-vendor";
          // Excalidraw whiteboard runtime & dependencies — isolated from main note view
          if (
            /[\\/]node_modules[\\/](@excalidraw|roughjs|perfect-freehand|points-on-curve|pica|image-blob-reduce)[\\/]/.test(
              id,
            )
          )
            return "excalidraw-vendor";
          // UI component primitives
          if (
            /[\\/]node_modules[\\/](@base-ui|@radix-ui|@floating-ui)[\\/]/.test(
              id,
            )
          )
            return "ui-vendor";
          // TanStack Router & Virtualizer
          if (/[\\/]node_modules[\\/]@tanstack[\\/]/.test(id))
            return "tanstack-vendor";
          // Tauri IPC and plugins
          if (/[\\/]node_modules[\\/]@tauri-apps[\\/]/.test(id))
            return "tauri-vendor";
          return undefined; // let Rollup place the rest (app code stays in entry)
        },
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
