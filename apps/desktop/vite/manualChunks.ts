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

// Desktop boot chunks are fetched from local disk over the `app://` IPC
// handler, not a CDN: every fragment costs a protocol round-trip and a V8
// script-cache lookup, and `modulePreload: false` discovers them as a chain.
// Keep the eager entry closure and the Phase-A `hostVaultLoader` closure in a
// few coarse chunks instead of dozens of micro-chunks. Heavy/optional islands
// stay in their own lazy buckets below.
const APP_SHARED_TEST = new RegExp(
  [
    String.raw`[\\/]packages[\\/]ui[\\/]src[\\/]index\.ts`,
    String.raw`[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/](?:paths|utils|media|format|theme|theme-transition|theme-bundle|contrast-level|dom-hit|dom-signals|sashBorder|afterPaint|reducedMotion)\.ts`,
    String.raw`[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/]asset-formats\.generated\.ts`,
    String.raw`[\\/]packages[\\/]app-api[\\/]src[\\/](?:domain|events)\.ts`,
    String.raw`[\\/]packages[\\/]editor[\\/]src[\\/]pure[\\/]`,
    String.raw`[\\/]packages[\\/]editor[\\/]src[\\/](?:lib[\\/]task-line|input[\\/]task-signifier(?:s|-schema))\.ts`,
    String.raw`[\\/]packages[\\/](?:utils|commands|keybindings|icons|theme)[\\/]`,
    String.raw`[\\/]node_modules[\\/](?:clsx|tailwind-merge|class-variance-authority|dompurify)[\\/]`,
    String.raw`vite\/wasm-helper`,
    String.raw`[\\/]renderer[\\/]shared[\\/](?:session[\\/](?:hostRef|liveEndpoints|themeSync|vaultSwitchState|wasmService)|actions[\\/](?:appRuntimeRef|openSettings)|dev[\\/]noopDevBridge|file-dnd[\\/]|services[\\/](?:contributionHostInstance|ContributionHost|clipboardService)|app[\\/](?:hostPresentation|SettingsClient)|benchmarks[\\/]tti[\\/])`,
    String.raw`[\\/]renderer[\\/]app-shell[\\/]tti\.ts$`,
    String.raw`[\\/]renderer[\\/]features[\\/]settings[\\/](?:runtime\.ts|lib[\\/](?:contrast-level|theme-bundle|settingsCore|editorWheelZoom|appearance-effects|commands|liveThemePreviewCore|communityPluginContext|settings-data|registry)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]editor[\\/](?:runtime\.ts|store[\\/]commandPaletteStore\.ts|lib[\\/](?:editorRuntime|registry|generationFlight|noteIOCache|pasteAsPicker)\.ts)`,
  ].join("|"),
);

// Static Phase-A dependencies of `hostVaultLoader` (workspace, vault tree,
// feature runtimes, shared clients). They are already required before the
// workspace mounts; folding them into one `vault-boot` chunk removes ~40
// `app://` fetches without pulling Phase-B/optional UI into the closure.
const VAULT_BOOT_TEST = new RegExp(
  [
    String.raw`[\\/]renderer[\\/]features[\\/]assets[\\/]lib[\\/]`,
    String.raw`[\\/]renderer[\\/]features[\\/]bases[\\/](?:runtime\.ts|lib[\\/](?:basesFeatureState|basesHost|basesRuntime|columnDrag|commands|formatCell|patchCore|rowIdentity|sparseIndexSpace|tableCore)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]bookmarks[\\/](?:runtime\.ts|lib[\\/](?:bookmarkService|collapsedStore|commandDeclarations|persistence)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]calendar[\\/](?:runtime\.ts|lib[\\/](?:calendarRuntime|engine|event-match|month-grid|resolveWeekStart)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]canvas[\\/](?:runtime\.ts|engine[\\/](?:camera|geometry|sceneStore|snapping)\.ts|lib[\\/](?:canvasFeatureState|canvasRuntime|colors|commands|fileType|guidelines)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]drawing[\\/](?:runtime\.ts|lib[\\/](?:activeDrawing|darkCanvasColorMath|drawingFeatureState|drawingRuntime|scene)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]editor[\\/](?:lib[\\/](?:composerGrid|composerOverlay|pluginRuntime|selectionStats|controller[\\/]paneStatus)\.ts|store[\\/]editorStatus\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]export[\\/](?:runtime\.ts|lib[\\/]contentFeatures\.ts|store\.ts|types\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]graph[\\/](?:runtime\.ts|lib[\\/](?:benchState|cameraKeys|cameraMotion|excerpt|forces|geometry|graphRuntime|graphSessionService|graphSessionWire|interactions|labels|spatialGrid|themeColors|wheelInput|zoom)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]onboarding[\\/](?:runtime\.ts|store\.ts|lib[\\/]onboardingController\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]plugins[\\/](?:index\.ts|runtime\.ts|store\.ts|(?:lib|components)[\\/])`,
    String.raw`[\\/]renderer[\\/]features[\\/]search[\\/](?:runtime\.ts|lib[\\/](?:commands|freshness|previewLoader|resultRows|searchApi|searchController|searchResultChannel)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]tags[\\/](?:runtime\.ts|lib[\\/]tagRecordsController\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]tasks[\\/](?:runtime\.ts|store\.ts|lib[\\/](?:commandMetadata|taskContext|taskRowService|tasksFeatureState)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]templates[\\/](?:runtime\.ts|store\.ts|lib[\\/](?:templateCommands|templateRuntime)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]vault[\\/](?:runtime\.ts|types\.ts|store[\\/]|lib[\\/](?:binaryTree|findNode|refreshTree|treeIndex|vaultTreeController|visibleNodes)\.ts)`,
    String.raw`[\\/]renderer[\\/]features[\\/]workspace[\\/](?:index\.ts|(?:core|dnd|persistence)[\\/])`,
    String.raw`[\\/]renderer[\\/]shared[\\/]actions[\\/](?:activeEditor|activeServices|closedLeaves|openEntry|quitFlush|repointPaths|workspaceActions|workspaceLeaves)\.ts`,
    String.raw`[\\/]renderer[\\/]shared[\\/]app[\\/](?:createApp|eventIngress|GraphClient|PluginHostClient|recentQuota|recents|SearchClient|TagRecordsClient|VaultClient|vaultPresentation|ViewRegistry|workspaceEvents)\.ts`,
    String.raw`[\\/]renderer[\\/]shared[\\/]commands[\\/](?:workspaceCommandRecents|workspaceCommandsPresentation|workspacePins)\.ts`,
    String.raw`[\\/]renderer[\\/]shared[\\/]hooks[\\/](?:useActiveNote|usePeriodicNotes)\.ts`,
    String.raw`[\\/]renderer[\\/]shared[\\/]session[\\/]shellCommands\.ts`,
    String.raw`[\\/]packages[\\/]app-api[\\/]src[\\/](?:document[\\/](?:authority|documentPath|fingerprint|types)|viewStateRegistry)\.ts`,
    String.raw`[\\/]packages[\\/]ui[\\/]src[\\/]lib[\\/](?:dialogClasses|dragGeometry)\.ts`,
    String.raw`[\\/]node_modules[\\/](?:quickselect|rbush)[\\/]`,
  ].join("|"),
);

const rules: readonly ChunkRule[] = [
  // Vite's virtual `vite/preload-helper` backs EVERY dynamic import
  // (`__vitePreload`). Pin it first so it keeps its own micro-chunk instead of
  // being co-hosted inside a fat vendor chunk on the boot critical path.
  { name: "vite-preload", test: "vite/preload-helper", priority: 100 },
  // Early IPC must fire as its own module script, before the entry graph is
  // evaluated. Keep it out of the shared entry chunk. The boot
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
    test: APP_SHARED_TEST,
  },
  // Coarse Phase-A vault boot closure: keep this below `app-shared` so any
  // module shared with the eager entry stays in `app-shared` (never folding
  // the whole vault-boot chunk into the entry closure).
  {
    name: "vault-boot",
    test: VAULT_BOOT_TEST,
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
  // Precedes excalidraw-vendor: a broad @excalidraw match would drag mermaid
  // core + dagre + elk into the drawing chunk and onto every editor open.
  // d3-* modules are reached solely through mermaid's prebundled dist maps.
  {
    name: "mermaid-vendor",
    test: /[\\/]node_modules[\\/]@excalidraw[\\/]mermaid-to-excalidraw[\\/]|[\\/]node_modules[\\/](mermaid|@mermaid-js|pele|internmap|dayjs)[\\/]|d3-(array|axis|color|delaunay|dispatch|drag|ease|format|hierarchy|interpolate|path|sankey|scale|scale-chromatic|selection|shape|time|time-format|timer|transition|zoom)|delaunator|robust-predicates/,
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
    test: /[\\/]node_modules[\\/]@ui-sdk[\\/]core[\\/]|[\\/]packages[\\/]ui[\\/]src[\\/]components[\\/]ui[\\/]vanilla-primitive[\\/]/,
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
