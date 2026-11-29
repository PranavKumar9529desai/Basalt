export function manualChunks(id: string) {
  // Early IPC must fire as its own module script, before the entry's React
  // graph is evaluated. Keep it out of the shared entry chunk.
  if (
    /[\\/]renderer[\\/]earlyIpc\.ts$/.test(id) ||
    /[\\/]packages[\\/]platform[\\/]src[\\/]/.test(id)
  )
    return "early-ipc";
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
    /[\\/]features[\\/]editor[\\/]lib[\\/](controller|pruneCache|adapter)/.test(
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
    /[\\/]packages[\\/]editor[\\/]src[\\/]pure[\\/]/.test(id) ||
    /[\\/]features[\\/]editor[\\/](store|lib[\\/](pluginRuntime|frontmatter|frontmatter-wasm|registry|saveManager|pasteAsPicker))/.test(
      id,
    ) ||
    /[\\/]packages[\\/]utils[\\/]/.test(id) ||
    /[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/]asset-formats\.generated\.ts/.test(
      id,
    ) ||
    /[\\/]features[\\/]editor[\\/]components[\\/]frontmatter\.wasm/.test(id) ||
    /[\\/]node_modules[\\/](zustand|clsx|tailwind-merge|class-variance-authority)[\\/]/.test(
      id,
    ) ||
    id.includes("vite/wasm-helper")
  )
    return "app-shared";
  // Rolldown's global dependency recursion would let a feature group absorb
  // the vendor buckets. With recursion off, state Rollup's absorption of the
  // remaining forced-bucket dependencies explicitly (measured against the
  // emitted Rollup bundle: 200 editor modules, 17 views, 15 utils, 9 platform).
  if (
    /[\\/]packages[\\/]editor[\\/]src[\\/]/.test(id) ||
    /[\\/]packages[\\/]views[\\/]src[\\/]/.test(id) ||
    /[\\/]packages[\\/]benchmarks[\\/]/.test(id) ||
    /[\\/]packages[\\/]ui[\\/]src[\\/]components[\\/]icons[\\/]/.test(id) ||
    /[\\/]features[\\/]editor[\\/]lib[\\/](composerOverlay|noteIO)/.test(id) ||
    // Only the four eagerly-used language tables Rollup placed here; the
    // other lang-* wrappers stay lazy (they were separate chunks in the
    // baseline and forcing them in here grew this bucket by ~650 kB).
    /[\\/]node_modules[\\/]@lezer[\\/](markdown|html|css|javascript)[\\/]/.test(
      id,
    ) ||
    /[\\/]node_modules[\\/]@codemirror[\\/](lang-(css|html|javascript|markdown)|language-data)[\\/]/.test(
      id,
    )
  )
    return "editor-controller";
  // Rolldown's automatic chunking hoists feature modules that Rollup kept in
  // lazy chunks into the entry (measured: 164 modules, +305 kB on the boot
  // path). Re-assert those boundaries under the names the baseline bundle
  // already emitted. These sit after the app-shared rules so forced shared
  // modules keep their smaller bucket.
  if (/[\\/]features[\\/]graph[\\/]|[\\/]packages[\\/]graph[\\/]/.test(id))
    return "index";
  if (/[\\/]features[\\/]bases[\\/]/.test(id)) return "index";
  if (/[\\/]features[\\/]tags[\\/]/.test(id)) return "Tags";
  if (/[\\/]features[\\/]vault[\\/].*(backlink|outgoing)/i.test(id))
    return /outgoing/i.test(id) ? "OutgoingLinks" : "Backlinks";
  if (/[\\/]shared[\\/]hooks[\\/]use(Backlink|Outgoing)/.test(id))
    return /Outgoing/i.test(id) ? "OutgoingLinks" : "Backlinks";
  if (/[\\/]features[\\/]search[\\/]/.test(id)) return "SearchView";
  if (/[\\/]features[\\/]bookmarks[\\/]/.test(id)) return "BookmarksView";
  if (/[\\/]features[\\/]assets[\\/]/.test(id)) return "AssetsView";
  if (/[\\/]benchmarks[\\/]editorBench/.test(id)) return "editorBench";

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
    /[\\/]node_modules[\\/]@lezer[\\/](common|lr|highlight)[\\/]/.test(id) ||
    /[\\/]node_modules[\\/](@uiw|codemirror)[\\/]/.test(id) ||
    /[\\/]node_modules[\\/](style-mod|w3c-keyname|crelt|@marijn[\\/]find-cluster-break)[\\/]/.test(
      id,
    )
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
    /[\\/]node_modules[\\/](@xyflow|classcat|internmap)[\\/]/.test(id) ||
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
    /[\\/]node_modules[\\/](mermaid|@mermaid-js|pele)[\\/]/.test(id)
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
  // UI component primitives. dompurify (ADR-104 HTML sanitizer via
  // preview/html-sanitize.ts) is statically imported by the entry
  // graph — it must never co-host in a feature vendor chunk for the
  // same reason as vite-preload-helper above.
  if (
    /[\\/]node_modules[\\/](@base-ui|@radix-ui|@floating-ui)[\\/]/.test(id) ||
    /[\\/]node_modules[\\/](dompurify|tabbable|reselect)[\\/]/.test(id)
  )
    return "ui-vendor";
  // TanStack Router & Virtualizer (plus the shims Rollup absorbed here)
  if (
    /[\\/]node_modules[\\/](@tanstack|tiny-invariant|tiny-warning|use-sync-external-store)[\\/]/.test(
      id,
    )
  )
    return "tanstack-vendor";
  return undefined; // let Rollup place the rest (app code stays in entry)
}
