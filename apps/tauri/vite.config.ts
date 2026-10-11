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
    // Rollup still emits BARE side-effect imports of editor-controller +
    // codemirror-vendor into the entry (verified: zero source-level value
    // edges, zero implicit deps, unmapped in sourcemap — chunk-header
    // generation only). Bare = no bindings, so stripping the statements
    // cannot break resolution; those chunks still load on first editor
    // open via the lazy EditorView dynamic import (+ its __vitePreload
    // deps). Filter chunk.imports too so index.html stops emitting
    // modulepreload links for them (html plugin reads this list later in
    // generateBundle — this plugin is first in the array).
    //
    // The same spurious bare edges land in LAZY leaf chunks (verified via
    // Rollup's own module graph: zero static/dynamic importers from the
    // drawing graph into either vendor chunk — the statements carry no
    // bindings any leaf code could reference). For non-entry chunks the
    // strip is guarded per chunk: drop a bare vendor import only when no
    // module in the chunk lists the target in its static importedIds, so
    // a leaf that genuinely side-effect-imports editor code keeps it.
    {
      name: "sever-entry-preload-edges",
      generateBundle(_opts, bundle) {
        const chunkOf = new Map<string, string>();
        for (const [name, c] of Object.entries(bundle)) {
          if (c.type !== "chunk") continue;
          for (const m of c.moduleIds) chunkOf.set(m, name);
        }
        const spuriousVendor = (f: string) =>
          /^assets\/(editor-controller|codemirror-vendor)-[^/]+\.js$/.test(f);
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk" || !chunk.isEntry) continue;
          chunk.imports = chunk.imports.filter(
            (f) => !/^assets\/(editor-controller|codemirror-vendor)-/.test(f),
          );
          const stripped = chunk.code
            .replace(/import"\.\/editor-controller-[^"]+\.js";?/g, "")
            .replace(/import"\.\/codemirror-vendor-[^"]+\.js";?/g, "");
          if (stripped !== chunk.code) chunk.code = stripped;
        }
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk" || chunk.isEntry) continue;
          const genuinelyImported = new Set<string>();
          for (const mod of chunk.moduleIds) {
            const info = this.getModuleInfo(mod);
            for (const dep of info?.importedIds ?? []) {
              const home = chunkOf.get(dep);
              if (home) genuinelyImported.add(home);
            }
          }
          const dropped = chunk.imports.filter(
            (f) => spuriousVendor(f) && !genuinelyImported.has(f),
          );
          if (dropped.length === 0) continue;
          chunk.imports = chunk.imports.filter((f) => !dropped.includes(f));
          for (const f of dropped) {
            const base = f.replace(/^assets\//, "");
            const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            chunk.code = chunk.code.replace(
              new RegExp(`import"\\./${escaped}";?`, "g"),
              "",
            );
          }
        }
      },
    },
    {
      name: "assert-clean-entry-preload",
      generateBundle(_opts, bundle) {
        const FORBIDDEN_ENTRY_PATTERNS = [
          /excalidraw-vendor/,
          /codemirror-vendor/,
          /editor-controller/,
          /mermaid-vendor/,
          /xyflow-vendor/,
          /katex/,
        ];
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk" || !chunk.isEntry) continue;
          const leaked = (chunk.imports || []).filter((f) =>
            FORBIDDEN_ENTRY_PATTERNS.some((pat) => pat.test(f)),
          );
          if (leaked.length > 0) {
            this.error(
              `\n🚨 [ENTRY PRELOAD LEAK] Heavy lazy vendor leaked into entry chunk '${chunk.fileName}':\n` +
                `  Leaked: ${leaked.join(", ")}\n` +
                `  Heavy leaf dependencies must stay off the boot critical path.\n` +
                `  Check for static imports of components or barrels in shared/ or app-shell/.\n`,
            );
          }
        }
      },
    },
    process.env.BUILD_DEBUG_CHUNKS && {
      name: "debug-chunk-edges",
      generateBundle(_opts, bundle) {
        for (const [name, chunk] of Object.entries(bundle)) {
          if (chunk.type !== "chunk") continue;
          if (chunk.isEntry)
            console.log(
              "ENTRY_IMPORTS",
              chunk.fileName,
              "->",
              (chunk.imports || []).join(","),
            );
          console.log(
            "IMPLICIT",
            chunk.fileName,
            "before:",
            (chunk.implicitlyLoadedBefore || []).join(","),
            "after:",
            (chunk.implicitlyLoadedAfter || []).join(","),
          );
          if (!chunk.isEntry) continue;
          for (const mod of chunk.moduleIds) {
            const info = this.getModuleInfo(mod);
            if (!info) continue;
            const implicitHits = [
              ...(info.implicitlyLoadedBefore || []),
              ...(info.implicitlyLoadedAfter || []),
            ]
              .map((id) => id.replace(/^.*Basalt\//, ""))
              .filter((id) =>
                /editor-controller|codemirror-vendor|components\/EditorView/.test(
                  id,
                ),
              );
            if (implicitHits.length)
              console.log(
                "IMPLICIT_MOD",
                mod.replace(/^.*Basalt\//, ""),
                "->",
                implicitHits.join(","),
              );
          }
          const entryMods = new Set(chunk.moduleIds);
          const chunkOf = new Map();
          for (const [n2, c2] of Object.entries(bundle))
            if (c2.type === "chunk")
              for (const m of c2.moduleIds) chunkOf.set(m, n2);
          for (const mod of chunk.moduleIds) {
            const info = this.getModuleInfo(mod);
            if (!info) continue;
            for (const dep of info.importedIds || []) {
              if (entryMods.has(dep)) continue;
              const home = chunkOf.get(dep) || "(none)";
              if (home !== name)
                console.log(
                  "EDGE",
                  mod.replace(/^.*Basalt\//, ""),
                  "->",
                  dep.replace(/^.*Basalt\//, ""),
                  "in",
                  home,
                );
            }
          }
        }
      },
    },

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
        manualChunks(id) {
          // Vite's virtual `vite/preload-helper` module backs EVERY dynamic
          // import (`__vitePreload`). It is not under node_modules, and if
          // left to default placement Rollup co-hosts it inside a fat manual
          // chunk (observed: excalidraw-vendor) — the entry must statically
          // import it, dragging the whole chunk onto the boot critical path.
          // Keep it in a dedicated micro-chunk.
          if (id.includes("vite/preload-helper")) return "vite-preload";
          // EditorController cluster: despite its only importer being the
          // lazy EditorView chunk, Rollup hoists it (and through it the whole
          // packages/editor engine + ~322 kB of @lezer/@codemirror lang
          // tables) into the entry chunk. Force it into its own chunk so the
          // boot critical path only sees it if a real static entry edge
          // remains (verify with: grep -oE 'from"\\./[a-zA-Z0-9_-]+\\.js"'
          // on the emitted index-*.js).
          if (
            /[\\/]features[\\/]editor[\\/]lib[\\/](controller|pruneCache|saveManager|pasteAsPicker)/.test(
              id,
            )
          )
            return "editor-controller";
          // Shared deps of BOTH the entry graph and editor-controller.
          // Rollup otherwise absorbs shared unassigned modules INTO the
          // forced editor-controller chunk and makes the entry statically
          // import from it (observed: path utils, activeNote store,
          // pluginRuntime, frontmatter, zustand, tailwind-merge — a 14-name
          // entry→editor-controller edge that kept codemirror-vendor on the
          // modulepreload critical path). Bucket them separately: entry and
          // editor-controller both import this tiny chunk instead.
          if (
            /[\\/]packages[\\/]ui[\\/]src[\\/]index\.ts/.test(id) ||
            /[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/](paths|utils|media|format)\.ts/.test(
              id,
            ) ||
            /[\\/]features[\\/]editor[\\/](store|lib[\\/](pluginRuntime|frontmatter|frontmatter-wasm))/.test(
              id,
            ) ||
            /[\\/]node_modules[\\/](zustand|clsx|tailwind-merge|class-variance-authority)[\\/]/.test(
              id,
            )
          )
            return "app-shared";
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
          // Canvas graph engine + the d3 family it renders with — isolated
          // from main note view. The d3 match is deliberately anchor-free
          // (substring, not node_modules-anchored): the shared d3 modules
          // reach the graph through paths the anchored rule never sees
          // (mermaid's prebundled dist maps), which previously stranded them
          // in mermaid-vendor and made every canvas open drag the 3MB
          // mermaid bundle. Must precede the mermaid-vendor rule below so
          // the graph's d3 wins over mermaid's.
          if (
            /[\\/]node_modules[\\/](@xyflow|classcat|internmap)[\\/]/.test(
              id,
            ) ||
            /d3-(array|axis|color|delaunay|dispatch|drag|ease|format|hierarchy|interpolate|path|sankey|scale|scale-chromatic|selection|shape|time|time-format|timer|transition|zoom)|delaunator|robust-predicates/.test(
              id,
            )
          )
            return "xyflow-vendor";
          // Mermaid conversion engine — imported DYNAMICALLY by Excalidraw's
          // TTD dialog (`await import("@excalidraw/mermaid-to-excalidraw")`)
          // and statically by the editor's mermaid widget. Must precede the
          // excalidraw-vendor rule: a broad `@excalidraw` match drags all of
          // mermaid core + dagre + elk into the drawing chunk (observed
          // 4.8MB/552 modules) and cross-links the drawing closure onto the
          // editor/codemirror/xyflow chunks via shared deps, so every drawing
          // open preloads ~6MB it never uses.
          if (
            /[\\/]node_modules[\\/]@excalidraw[\\/]mermaid-to-excalidraw[\\/]/.test(
              id,
            ) ||
            /[\\/]node_modules[\\/](mermaid|@mermaid-js)[\\/]/.test(id)
          )
            return "mermaid-vendor";
          // Excalidraw whiteboard runtime & dependencies — isolated from main note view
          if (
            /[\\/]node_modules[\\/]@excalidraw[\\/]excalidraw[\\/]/.test(id) ||
            /[\\/]node_modules[\\/](roughjs|perfect-freehand|points-on-curve|pica|image-blob-reduce)[\\/]/.test(
              id,
            )
          )
            return "excalidraw-vendor";
          // UI component primitives. dompurify (ADR-019 HTML sanitizer via
          // preview/html-sanitize.ts) is statically imported by the entry
          // graph — it must never co-host in a feature vendor chunk for the
          // same reason as vite-preload-helper above.
          if (
            /[\\/]node_modules[\\/](@base-ui|@radix-ui|@floating-ui)[\\/]/.test(
              id,
            ) ||
            /[\\/]node_modules[\\/]dompurify[\\/]/.test(id)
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
