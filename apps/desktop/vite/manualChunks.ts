/**
 * Renderer chunk groups in Rolldown's replacement `codeSplitting` API.
 *
 * [derived] from the pre-migration Rollup rule table and its emitted-bundle
 * assertion in `apps/desktop/vite/chunks.test.ts` (git d2374742): the names and
 * boundaries below restate that baseline declaratively instead of as a
 * deprecated function-form `manualChunks` shim. Earlier rules get a higher
 * priority so overlapping ids resolve in the same order as the old rule table.
 */
export interface ChunkGroup {
  name: string;
  test: string | RegExp;
  priority: number;
}

interface ChunkRule {
  name: string;
  test: string | RegExp;
  priority?: number;
}

const rules: readonly ChunkRule[] = [
  // Vite's virtual `vite/preload-helper` backs EVERY dynamic import
  // (`__vitePreload`). Pin it first so it keeps its own micro-chunk instead of
  // being co-hosted inside a fat vendor chunk on the boot critical path.
  { name: "vite-preload", test: "vite/preload-helper", priority: 100 },
  // Early IPC must fire as its own module script, before the entry's React
  // graph is evaluated. Keep it out of the shared entry chunk. The boot
  // transport lives in this chunk too: earlyIpc imports it and it imports
  // platform, so pinning it elsewhere would close a static cycle.
  {
    name: "early-ipc",
    test: /[\\/]renderer[\\/]earlyIpc\.ts$|[\\/]shared[\\/]session[\\/]bootTransport\.ts$|[\\/]packages[\\/]platform[\\/]src[\\/]/,
  },
  // Shared deps of BOTH the entry graph and editor-controller. Rollup otherwise
  // absorbs them into editor-controller and puts heavy vendor chunks on the
  // modulepreload critical path. This rule precedes the broader editor rules.
  // dompurify joins the entry-shared vendor set (it is statically imported by
  // the entry graph via editor-controller/mermaid and must never co-host in a
  // lazy feature chunk); tabbable/reselect left with the old ui-vendor bucket
  // — baseline build emitted zero of their modules (only @base-ui depended on
  // them), so they are dead alternatives, not moved. The task-line /
  // task-signifier modules ride along: pure/index re-exports them, and
  // leaving them in editor-controller closes an app-shared ->
  // editor-controller cycle that TDZ-crashes packaged boot.
  {
    name: "app-shared",
    test: /[\\/]packages[\\/]ui[\\/]src[\\/]index\.ts|[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/](paths|utils|media|format)\.ts|[\\/]packages[\\/]editor[\\/]src[\\/]pure[\\/]|[\\/]packages[\\/]editor[\\/]src[\\/](lib[\\/]task-line|input[\\/]task-signifier(?:s|-schema))\.ts|[\\/]packages[\\/]utils[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/]asset-formats\.generated\.ts|[\\/]node_modules[\\/](clsx|tailwind-merge|class-variance-authority|dompurify)[\\/]|vite\/wasm-helper/,
  },
  // Explicit editor package/vendor group: the editor engine packages and
  // eagerly-used language tables stay in their own bucket.
  {
    name: "editor-controller",
    test: /[\\/]packages[\\/]editor[\\/]src[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]components[\\/]icons[\\/]|[\\/]node_modules[\\/]@lezer[\\/](markdown|html|css|javascript)[\\/]|[\\/]node_modules[\\/]@codemirror[\\/](lang-(css|html|javascript|markdown)|language-data)[\\/]/,
  },
  // Precise vendor matches — a broad `react` rule would sweep @tanstack/react-*
  // into the React chunk.
  { name: "react-vendor", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
  // Core CM only: @codemirror/lang-* stay lazy, language-data is a dynamic hub,
  // legacy-modes are ~80 stream languages and @lezer/<language> are the big
  // generated parser tables.
  {
    name: "codemirror-vendor",
    test: /[\\/]node_modules[\\/]@codemirror[\\/](?!lang-|language-data|legacy-modes)|[\\/]node_modules[\\/]@lezer[\\/](common|lr|highlight)[\\/]|[\\/]node_modules[\\/](@uiw|codemirror)[\\/]|[\\/]node_modules[\\/](style-mod|w3c-keyname|crelt|@marijn[\\/]find-cluster-break)[\\/]/,
  },
  { name: "icons", test: /[\\/]node_modules[\\/]@tabler[\\/]/ },
  // The d3 match is deliberately anchor-free: shared d3 modules reach the
  // canvas through mermaid's prebundled dist maps. This rule precedes mermaid
  // so the canvas's d3 wins over mermaid's.
  {
    name: "xyflow-vendor",
    test: /[\\/]node_modules[\\/](@xyflow|classcat|internmap|zustand|use-sync-external-store)[\\/]|d3-(array|axis|color|delaunay|dispatch|drag|ease|format|hierarchy|interpolate|path|sankey|scale|scale-chromatic|selection|shape|time|time-format|timer|transition|zoom)|delaunator|robust-predicates/,
  },
  // Precedes excalidraw-vendor: a broad @excalidraw match would drag mermaid
  // core + dagre + elk into the drawing chunk and onto every editor open.
  {
    name: "mermaid-vendor",
    test: /[\\/]node_modules[\\/]@excalidraw[\\/]mermaid-to-excalidraw[\\/]|[\\/]node_modules[\\/](mermaid|@mermaid-js|pele)[\\/]/,
  },
  {
    // @radix-ui/@floating-ui land here, NOT in an entry band: their only live
    // consumer in the emitted bundle is excalidraw itself (`@radix-ui/react-
    // popover` + `react-tabs`; @floating-ui arrives via react-popper). Baseline
    // build (2026-12-10, #393 audit; ADR-0130): 73 radix + 5
    // floating modules, all inside the old ui-vendor bucket next to dompurify.
    // @base-ui emitted ZERO modules (no live importer) — its old regex
    // alternative was dead and is removed, not carried over.
    name: "excalidraw-vendor",
    test: /[\\/]node_modules[\\/]@excalidraw[\\/]excalidraw[\\/]|[\\/]node_modules[\\/](roughjs|perfect-freehand|points-on-curve|pica|image-blob-reduce|jotai|jotai-scope|aria-hidden|react-remove-scroll|react-remove-scroll-bar|react-style-singleton|use-callback-ref|use-sidecar|tunnel-rat|fuzzy|lodash\.debounce)[\\/]|[\\/]node_modules[\\/](@radix-ui|@floating-ui)[\\/]/,
  },
  // Framework-agnostic `@ui-sdk/core` lives in its own chunk; all first-party
  // React adapters were deleted in Stage 4 (the remaining React exists only in
  // the lazy vendor islands and the host escape root).
  {
    name: "ui-sdk-core",
    test: /[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]/,
  },
  // `@tanstack/virtual-core` is the vanilla virtualizer used by DOM bindings;
  // React Router/TanStack React vendors were removed in Stage 4.
  {
    name: "tanstack-vendor",
    test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
  },
];

export const chunkGroups: ChunkGroup[] = rules.map((rule, index) => ({
  name: rule.name,
  test: rule.test,
  priority: rule.priority ?? rules.length - index,
}));
