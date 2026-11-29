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
  // graph is evaluated. Keep it out of the shared entry chunk.
  {
    name: "early-ipc",
    test: /[\\/]renderer[\\/]earlyIpc\.ts$|[\\/]packages[\\/]platform[\\/]src[\\/]/,
  },
  // EditorController was hoisted into the entry by Rollup; keep the engine and
  // its eagerly-used language tables in their own bucket.
  {
    name: "editor-controller",
    test: /[\\/]features[\\/]editor[\\/]lib[\\/](controller|pruneCache|adapter)/,
  },
  // Shared deps of BOTH the entry graph and editor-controller. Rollup otherwise
  // absorbs them into editor-controller and puts heavy vendor chunks on the
  // modulepreload critical path. This rule precedes the broader editor rules.
  {
    name: "app-shared",
    test: /[\\/]packages[\\/]ui[\\/]src[\\/]index\.ts|[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/](paths|utils|media|format)\.ts|[\\/]packages[\\/]editor[\\/]src[\\/]pure[\\/]|[\\/]features[\\/]editor[\\/](store|lib[\\/](pluginRuntime|frontmatter|frontmatter-wasm|registry|saveManager|pasteAsPicker))|[\\/]packages[\\/]utils[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/]asset-formats\.generated\.ts|[\\/]features[\\/]editor[\\/]components[\\/]frontmatter\.wasm|[\\/]node_modules[\\/](zustand|clsx|tailwind-merge|class-variance-authority)[\\/]|vite\/wasm-helper/,
  },
  // [hypothesis] Rolldown's automatic chunking hoists feature modules Rollup
  // kept lazy into the entry (unarchived observation: 164 modules, +305 kB on
  // the boot path; no committed scorecard backs it). Re-assert those boundaries
  // under the names the baseline bundle already emitted.
  {
    name: "editor-controller",
    test: /[\\/]packages[\\/]editor[\\/]src[\\/]|[\\/]packages[\\/]views[\\/]src[\\/]|[\\/]packages[\\/]benchmarks[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]components[\\/]icons[\\/]|[\\/]features[\\/]editor[\\/]lib[\\/](composerOverlay|noteIO)|[\\/]node_modules[\\/]@lezer[\\/](markdown|html|css|javascript)[\\/]|[\\/]node_modules[\\/]@codemirror[\\/](lang-(css|html|javascript|markdown)|language-data)[\\/]/,
  },
  { name: "index", test: /[\\/]features[\\/]graph[\\/]|[\\/]packages[\\/]graph[\\/]/ },
  { name: "index", test: /[\\/]features[\\/]bases[\\/]/ },
  { name: "Tags", test: /[\\/]features[\\/]tags[\\/]/ },
  // Outgoing wins when a path mentions both directions, as in the old rule.
  {
    name: "OutgoingLinks",
    test: /[\\/]features[\\/]vault[\\/].*outgoing|[\\/]shared[\\/]hooks[\\/]useOutgoing/i,
  },
  {
    name: "Backlinks",
    test: /[\\/]features[\\/]vault[\\/].*(backlink|outgoing)|[\\/]shared[\\/]hooks[\\/]use(Backlink|Outgoing)/i,
  },
  { name: "SearchView", test: /[\\/]features[\\/]search[\\/]/ },
  { name: "BookmarksView", test: /[\\/]features[\\/]bookmarks[\\/]/ },
  { name: "AssetsView", test: /[\\/]features[\\/]assets[\\/]/ },
  { name: "editorBench", test: /[\\/]benchmarks[\\/]editorBench/ },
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
    test: /[\\/]node_modules[\\/](@xyflow|classcat|internmap)[\\/]|d3-(array|axis|color|delaunay|dispatch|drag|ease|format|hierarchy|interpolate|path|sankey|scale|scale-chromatic|selection|shape|time|time-format|timer|transition|zoom)|delaunator|robust-predicates/,
  },
  // Precedes excalidraw-vendor: a broad @excalidraw match would drag mermaid
  // core + dagre + elk into the drawing chunk and onto every editor open.
  {
    name: "mermaid-vendor",
    test: /[\\/]node_modules[\\/]@excalidraw[\\/]mermaid-to-excalidraw[\\/]|[\\/]node_modules[\\/](mermaid|@mermaid-js|pele)[\\/]/,
  },
  {
    name: "excalidraw-vendor",
    test: /[\\/]node_modules[\\/]@excalidraw[\\/]excalidraw[\\/]|[\\/]node_modules[\\/](roughjs|perfect-freehand|points-on-curve|pica|image-blob-reduce)[\\/]/,
  },
  // dompurify is statically imported by the entry graph and must never
  // co-host in a lazy feature vendor chunk.
  {
    name: "ui-vendor",
    test: /[\\/]node_modules[\\/](@base-ui|@radix-ui|@floating-ui)[\\/]|[\\/]node_modules[\\/](dompurify|tabbable|reselect)[\\/]/,
  },
  {
    name: "tanstack-vendor",
    test: /[\\/]node_modules[\\/](@tanstack|tiny-invariant|tiny-warning|use-sync-external-store)[\\/]/,
  },
];

export const chunkGroups: ChunkGroup[] = rules.map((rule, index) => ({
  name: rule.name,
  test: rule.test,
  priority: rule.priority ?? rules.length - index,
}));
