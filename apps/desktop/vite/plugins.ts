import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";
import { findEagerClosureViolations, type BundleChunkLike } from "./chunkGraph.ts";

// Rolldown dropped Rollup's `implicitlyLoaded*` hints from its plugin types.
// The debug-only edge logger reads them when an engine provides them and
// degrades to an empty list otherwise; its output is diagnostic only.
interface ImplicitEdgeHints {
  implicitlyLoadedBefore?: string[];
  implicitlyLoadedAfterOneOf?: string[];
}

function implicitEdgeHints(value: object): ImplicitEdgeHints {
  return value as ImplicitEdgeHints;
}

/**
 * Excalidraw fetches its drawing fonts at runtime (`ExcalidrawFontFace`) and
 * falls back to the esm.sh CDN. The renderer CSP allows `font-src 'self'`, so
 * the fonts ship with the app: this plugin serves them in dev and emits them
 * next to the renderer bundle. `index.html` points
 * `window.EXCALIDRAW_ASSET_PATH` at this copy.
 */
export function bundleExcalidrawFonts(): Plugin {
  const entry = createRequire(import.meta.url).resolve("@excalidraw/excalidraw");
  // dist/prod and dist/dev carry the same hashed font names in 0.18.x, so one
  // copy covers the dev bundle and the production bundle.
  const fontsDir = path.join(path.dirname(entry), "fonts");
  // Excalidraw builds `./fonts/<family>/<file>` against this base, so the
  // mount and the emitted tree both sit one level above the font files.
  const mount = "/excalidraw-assets/fonts";

  return {
    name: "bundle-excalidraw-fonts",
    configureServer(server) {
      server.middlewares.use(mount, (req, res, next) => {
        let requestPath: string;
        try {
          requestPath = decodeURIComponent(
            new URL(req.url ?? "/", "http://localhost").pathname,
          );
        } catch {
          next();
          return;
        }
        const file = path.resolve(fontsDir, requestPath.replace(/^\/+/, ""));
        if (
          path.extname(file) !== ".woff2" ||
          !file.startsWith(fontsDir + path.sep)
        ) {
          next();
          return;
        }
        fs.readFile(file, (error, body) => {
          if (error) {
            next();
            return;
          }
          res.setHeader("Content-Type", "font/woff2");
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          res.end(body);
        });
      });
    },
    writeBundle(output) {
      if (!output.dir) return;
      fs.cpSync(fontsDir, path.join(output.dir, "excalidraw-assets", "fonts"), {
        recursive: true,
      });
    },
  };
}

// https://vite.dev/config/
// Tailwind v4: `@source` paths in App.css are relative to the vite root.
// The compiler resolves relative `@source` strings against a base that is
// neither the CSS dir nor the vite root (known resolution quirk), silently
// dropping sources. Rewrite them to absolute paths at build time — this is
// the form that provably compiles (verified vs relative forms).
export function resolveTailwindSources(): Plugin {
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
export function severEntryPreloadEdges(): Plugin {
  return {
    name: "sever-entry-preload-edges",
    generateBundle(_opts, bundle) {
      const chunkOf = new Map<string, string>();
      for (const [name, c] of Object.entries(bundle)) {
        if (c.type !== "chunk") continue;
        for (const m of c.moduleIds) chunkOf.set(m, name);
      }
      // ui-popup joins the heavy-lazy list (#393): select/popover/dialog/
      // calendar vendor loads with its lazy features, never the entry.
      // ui-menu is deliberately absent — the shell mounts menu adapters
      // (VaultProfile, FileExplorerToolbar), so that band is boot-transitive
      // through genuine binding imports this sever cannot (and must not) strip.
      const spuriousVendor = (f: string) =>
        /^assets\/(editor-controller|codemirror-vendor|mermaid-vendor|xyflow-vendor|excalidraw-vendor|ui-popup)-[^/]+\.js$/.test(f);
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.isEntry) continue;
        chunk.imports = chunk.imports.filter(
          (f) => !/^assets\/(editor-controller|codemirror-vendor|mermaid-vendor|xyflow-vendor|excalidraw-vendor|ui-popup)-/.test(f),
        );
        const stripped = chunk.code
          .replace(/import"\.\/editor-controller-[^"]+\.js";?/g, "")
          .replace(/import"\.\/codemirror-vendor-[^"]+\.js";?/g, "")
          .replace(/import"\.\/mermaid-vendor-[^"]+\.js";?/g, "")
          .replace(/import"\.\/xyflow-vendor-[^"]+\.js";?/g, "")
          .replace(/import"\.\/ui-popup-[^"]+\.js";?/g, "")
          .replace(/import"\.\/excalidraw-vendor-[^"]+\.js";?/g, "");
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
  };
}

export const FORBIDDEN_ENTRY_PATTERNS: readonly RegExp[] = [
  /react-vendor/,
  /ui-core/,
  /ui-popup/,
  /ui-list/,
  /zustand-vendor/,
  /excalidraw-vendor/,
  /codemirror-vendor/,
  /editor-controller/,
  /mermaid-vendor/,
  /xyflow-vendor/,
  /katex/,
];

/**
 * Pure check invoked by `assertCleanEntryPreload` and unit tests: returns
 * formatted error text when React, `react-dom`, `scheduler`, `@ui-sdk/react`,
 * or heavy lazy vendor chunks reach any entry or transitive eager chunk.
 */
export function formatEagerEntryViolations(
  bundle: Readonly<Record<string, BundleChunkLike>>,
): string | null {
  const violations = findEagerClosureViolations(bundle, FORBIDDEN_ENTRY_PATTERNS);
  if (violations.length === 0) return null;
  const lines = violations.map((v) =>
    v.reason === "react-module"
      ? `  [react-module] ${v.detail} in ${v.chunk} (chain: ${v.chain})`
      : `  [forbidden-chunk] ${v.chunk} matched ${v.detail} (chain: ${v.chain})`,
  );
  return (
    `\n🚨 [EAGER ENTRY / ZERO-REACT LEAK] Forbidden React or heavy lazy vendor reached eager entry closure:\n` +
    `${lines.join("\n")}\n` +
    `  Entry and eager chunks must remain pure Vanilla TS (no react, react-dom, scheduler, @ui-sdk/react, or heavy vendors).\n` +
    `  Move legacy React views/modals behind dynamic import() and keep feature runtime imports on runtime.ts.\n`
  );
}

export function assertCleanEntryPreload(): Plugin {
  return {
    name: "assert-clean-entry-preload",
    generateBundle(_opts, bundle) {
      const errorText = formatEagerEntryViolations(bundle);
      if (errorText !== null) {
        this.error(errorText);
      }
    },
  };
}

export function debugChunkEdges(): Plugin {
  return {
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
          (implicitEdgeHints(chunk).implicitlyLoadedBefore ?? []).join(","),
        );
        if (!chunk.isEntry) continue;
        for (const mod of chunk.moduleIds) {
          const info = this.getModuleInfo(mod);
          if (!info) continue;
          const hints = implicitEdgeHints(info);
          const implicitHits = [
            ...(hints.implicitlyLoadedBefore ?? []),
            ...(hints.implicitlyLoadedAfterOneOf ?? []),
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
  };
}

/**
 * The commit tap React needs before it evaluates.
 *
 * React reads `__REACT_DEVTOOLS_GLOBAL_HOOK__` once, at `react-dom` module
 * init, and the vendor chunk holding `react-dom` evaluates before any module
 * in the app chunk — so neither `main.tsx` nor a second HTML entry can install
 * the hook in time. A classic inline script in `<head>` can: it runs during
 * parse, before any module is fetched.
 *
 * The tap stays minimal (one counter + a forwarded root) and the fibre walk
 * lives in `shared/perf/reactCommitProbe.ts`, attached later by the agent
 * layer. Injected for dev and `VITE_BENCH=1` only, so a release build has no
 * hook and no counter.
 */
const REACT_COMMIT_TAP = `(function () {
  if (window.__REACT_DEVTOOLS_GLOBAL_HOOK__) return;
  var renderers = new Map();
  var nextId = 0;
  window.__basaltCommitCount = 0;
  var hook = {
    renderers: renderers,
    supportsFiber: true,
    inject: function (renderer) {
      renderers.set(++nextId, renderer);
      return nextId;
    },
    onCommitFiberRoot: function (_id, root) {
      window.__basaltCommitCount++;
      var tap = window.__basaltHookTap;
      if (!tap) return;
      try {
        tap(root);
      } catch (error) {
        /* a probe cannot break the app it measures */
      }
    },
    onCommitFiberUnmount: function () {},
    onPostCommitFiberRoot: function () {},
    onScheduleFiberRoot: function () {},
    checkDCE: function () {},
  };
  Object.defineProperty(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    value: hook,
    configurable: true,
  });
})();`;

export function injectReactProbeEntry(): Plugin {
  const enabled =
    process.env.VITE_BENCH === "1" || process.env.NODE_ENV !== "production";
  return {
    name: "inject-react-probe-entry",
    transformIndexHtml(html) {
      if (!enabled) return html;
      return {
        html,
        tags: [
          {
            tag: "script",
            children: REACT_COMMIT_TAP,
            injectTo: "head-prepend",
          },
        ],
      };
    },
  };
}
