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
  // EditorController was hoisted into the entry by Rollup; keep the engine and
  // its eagerly-used language tables in their own bucket.
  {
    name: "editor-controller",
    test: /[\\/]features[\\/]editor[\\/]lib[\\/](controller|pruneCache|adapter)/,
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
    test: /[\\/]packages[\\/]ui[\\/]src[\\/]index\.ts|[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/](paths|utils|media|format)\.ts|[\\/]packages[\\/]editor[\\/]src[\\/]pure[\\/]|[\\/]packages[\\/]editor[\\/]src[\\/](lib[\\/]task-line|input[\\/]task-signifier(?:s|-schema))\.ts|[\\/]features[\\/]editor[\\/](store|lib[\\/](pluginRuntime|frontmatter|frontmatter-wasm|registry|saveManager|pasteAsPicker))|[\\/]packages[\\/]utils[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/]asset-formats\.generated\.ts|[\\/]features[\\/]editor[\\/]components[\\/]frontmatter\.wasm|[\\/]node_modules[\\/](zustand|clsx|tailwind-merge|class-variance-authority|dompurify)[\\/]|vite\/wasm-helper/,
  },
  // [hypothesis] Rolldown's automatic chunking hoists feature modules Rollup
  // kept lazy into the entry (unarchived observation: 164 modules, +305 kB on
  // the boot path; no committed scorecard backs it). Re-assert those boundaries
  // under the names the baseline bundle already emitted.
  {
    name: "editor-controller",
    test: /[\\/]packages[\\/]editor[\\/]src[\\/]|[\\/]packages[\\/]views[\\/]src[\\/]|[\\/]packages[\\/]benchmarks[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]components[\\/]icons[\\/]|[\\/]features[\\/]editor[\\/]lib[\\/](composerOverlay|noteIO)|[\\/]node_modules[\\/]@lezer[\\/](markdown|html|css|javascript)[\\/]|[\\/]node_modules[\\/]@codemirror[\\/](lang-(css|html|javascript|markdown)|language-data)[\\/]/,
  },
  // Boot-needed graph leaf registry stays out: one shared command imports it,
  // and co-hosting it with the graph UI would drag the whole chunk into the
  // entry graph (same shape as the bases commands exclusion below).
  {
    name: "index",
    test: /[\\/]features[\\/]graph[\\/](?!lib[\\/]graphLeafRegistry\.ts$)|[\\/]packages[\\/]graph[\\/]/,
  },
  // Boot-needed bases commands stay out so they do not co-host with select-using BasesView UI.
  { name: "index", test: /[\\/]features[\\/]bases[\\/](?!lib[\\/]commands\.ts$)/ },
  // Boot-needed tags store stays out; only UI/components belong in the lazy Tags chunk.
  // Boot-needed tags store/color-styles stay out; only lazy tag UI belongs in Tags chunk.
  { name: "Tags", test: /[\\/]features[\\/]tags[\\/](?!vaultTagsStore\.ts$|store\.ts$|types\.ts$|components[\\/]TagColorStyles\.tsx$|lib[\\/])/ },
  // Outgoing wins when a path mentions both directions, as in the old rule.
  {
    name: "OutgoingLinks",
    test: /[\\/]features[\\/]vault[\\/].*outgoing|[\\/]shared[\\/]hooks[\\/]useOutgoing/i,
  },
  {
    name: "Backlinks",
    test: /[\\/]features[\\/]vault[\\/].*(backlink|outgoing)|[\\/]shared[\\/]hooks[\\/]use(Backlink|Outgoing)/i,
  },
  // Boot-needed search store/commands/api stay out; only UI/components belong in the lazy SearchView chunk.
  { name: "SearchView", test: /[\\/]features[\\/]search[\\/](?!store\.ts$|types\.ts$|lib[\\/])/ },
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
    // @radix-ui/@floating-ui land here, NOT in an entry band: their only live
    // consumer in the emitted bundle is excalidraw itself (`@radix-ui/react-
    // popover` + `react-tabs`; @floating-ui arrives via react-popper). Baseline
    // build (2026-12-10, #393 audit; ADR-0130): 73 radix + 5
    // floating modules, all inside the old ui-vendor bucket next to dompurify.
    // @base-ui emitted ZERO modules (no live importer) — its old regex
    // alternative was dead and is removed, not carried over.
    name: "excalidraw-vendor",
    test: /[\\/]node_modules[\\/]@excalidraw[\\/]excalidraw[\\/]|[\\/]node_modules[\\/](roughjs|perfect-freehand|points-on-curve|pica|image-blob-reduce)[\\/]|[\\/]node_modules[\\/](@radix-ui|@floating-ui)[\\/]/,
  },
  // @ui-sdk bands, cut along the adapter seam from the emitted module lists
  // (baseline sourcemap build, #393 audit). Adapters in packages/ui stay
  // automatic chunks; these rules capture only vendor modules.
  //
  // ui-core = what the shell mounts at boot: button/input/checkbox/switch/
  // separator/tooltip/toggle/progress/label/menu vendor plus the shared engines
  // those primitives import
  // (react popup/use-primitive/render-element/controller-target/field-context/
  // text-control helpers; core kernel/forms/shortcuts/platform subset and the
  // non-sheet foundation/popups engine tooltip drives). React textarea
  // vendor deliberately stays automatic (lazy consumers only, spec §6.6);
  // its core input primitive already groups here via components/input/.
  // Slider/tabs/accordion/
  // scroll-area vendor deliberately stays automatic: measured emitted chunks
  // load them with their lazy settings/palette features, and coalescing them
  // into this boot file would make boot download them.
  // Menu vendor is in this band (not its own ui-menu chunk): the shell mounts
  // menus statically, so a separate chunk saved no boot bytes — but the
  // cross-chunk cycle ui-core -> shared -> dropdown-menu -> ui-menu -> ui-core
  // made ESM evaluate ui-menu before ui-core, and menu-parts' top-level
  // selects() hit the kernel's isReader var before its assignment ran
  // (packaged-app crash: "en is not a function").
  {
    name: "ui-core",
    test: /[\\/]node_modules[\\/]@ui-sdk[\\/]react[\\/]dist[\\/](button|input|checkbox|switch|separator|tooltip|popup|use-primitive|render-element|controller-target|field-context|text-control|toggle|progress|label|menu|menubar-context|children)\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]components[\\/](button|input|checkbox|switch|separator|tooltip|toggle|progress|label|menu)[\\/]|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/](kernel|forms|shortcuts)[\\/]|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]platform[\\/](platform|scrollbar|layers|anchoring|moves|position|button)\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]text[\\/]accessible-name\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]focus[\\/](tabbable|roving-focus)\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]popups[\\/](?!sheet|theme-color|safe-area|modal-attribute)|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]popups[\\/](safe-area|modal-attribute)\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]direct-manipulation[\\/]hold\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]text[\\/]name-check-stub\.js$/,
  },
  // ui-menu band merged into ui-core above: a separate chunk formed a cycle
  // (ui-core -> shared -> dropdown-menu -> ui-menu) that evaluated ui-menu
  // before ui-core, crashing packaged boot (kernel var isReader uninitialized).
  // ui-list = combobox/autocomplete vendor only (#404, spec §6.5), placed
  // immediately above ui-popup so its own files win over the popup band.
  // Shared engines these entries import (popup, list-text/list-items,
  // foundation lists) keep their existing ui-core/ui-popup homes.
  // The spec candidate foundation/text/text-match.js alternative is omitted:
  // the baseline sourcemap build emitted zero text-match modules (combobox
  // vendor sat in the automatic filterable-picker chunk) and neither vendor
  // entry imports it — a dead alternative, not carried over. Combobox has a
  // live adapter today, so this band emits from combobox alone; autocomplete
  // joins it when its adapter lands. Ceiling + never-preload guard live in
  // chunks.test.ts.
  {
    name: "ui-list",
    test: /[\\/]node_modules[\\/]@ui-sdk[\\/]react[\\/]dist[\\/](combobox|autocomplete)\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]components[\\/](combobox|autocomplete)[\\/]/,
  },
  // ui-popup = popup-heavy vendor only lazy features mount (settings selects,
  // editor calendar/dialog, font-picker popover): react select/popover/dialog/
  // calendar/segmented-control/alert-dialog + their exclusive helpers, core
  // select/popover/dialog/calendar/segmented-control components, and the
  // foundation modules emitted only inside those chunks
  // (lists/listbox engine, date for calendar, focus recovery helpers).
  // core/renderer.js and core/index.js emit ZERO modules in the baseline
  // build (tree-shaken) — no regex alternative for them. The sheet/motion
  // engine (foundation/popups/sheet-*, foundation/motion/*) stays automatic:
  // it already loads as its own lazy chunk with its feature, and grouping it
  // here would drag it into every popup consumer.
  // Alert-dialog contingency (spec §6.4, #404): alert-dialog ships here
  // (its core side already under components/dialog/). If a post-build entry
  // graph ever shows it statically reachable from the entry, move the
  // react+core match to ui-core instead and re-measure both ceilings; the
  // map cases in chunks.test.ts flip to ui-core in the same change.
  {
    name: "ui-popup",
    test: /[\\/]node_modules[\\/]@ui-sdk[\\/]react[\\/]dist[\\/](select|popover|dialog|calendar|calendar-context|dialog-parts|form-inputs|list-items|list-text|segmented-control|alert-dialog)\.js$|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]components[\\/](select|popover|dialog|calendar|segmented-control)[\\/]|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]lists[\\/](listbox|composition)|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]date[\\/]|[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]dist[\\/]foundation[\\/]focus[\\/](press-keeps-focus|focus-recovery)\.js$/,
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
