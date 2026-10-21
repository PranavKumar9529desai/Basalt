# ADR Index — One-Line Decisions

Read this before opening any ADR. Each row is the decision in one line; open
the full ADR only for rationale, alternatives, and consequences.

| ADR                                                        | Decision                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [001](001-sat-css-theme-tokens.md)                         | All colors via `--sat-*` CSS custom properties; no raw hex/Tailwind colors                                            |
| [002](002-shadcn-radix-over-raw-html.md)                   | shadcn/Radix primitives over raw Tailwind markup; machine-checked by oxlint                                           |
| [003](003-state-driven-navigation.md)                      | Navigation is state-driven; one route `/`, tabs/panels never get URLs                                                 |
| [004](004-zustand-feature-state.md)                        | Zustand for feature state; one store per feature, selector pattern                                                    |
| [005](005-typescript-rust-responsibilities.md)             | Heavy compute (parse, search, index) → Rust; TS owns UI/orchestration                                                 |
| [006](006-native-search-architecture.md)                   | Native search: Tantivy full-text + Nucleo fuzzy, two-stage scoring                                                    |
| [007](007-rust-crate-restructure.md)                       | Rust crates restructured: hyphenated names, single responsibility each                                                |
| [008](008-obsidian-style-note-creation.md)                 | Obsidian-style instant note creation (no modal, no dialog)                                                            |
| [009](009-prose-typography-system.md)                      | Prose typography system: Inter, heading scale, editor font wiring                                                     |
| [010](010-benchmark-infrastructure.md)                     | Criterion benchmark infrastructure; gates at 5k and 25k vault scale                                                   |
| [011](011-registry-driven-workbench.md)                    | Unified viewRegistry + previewRegistry + commandService; the architectural spine                                      |
| [012](012-editor-decoration-pipeline.md)                   | Editor decorations via single-pass pipeline (collector → deco)                                                        |
| [013](013-desktop-tier-performance.md)                     | Desktop-tier performance architecture: <16 ms input, <800 ms TTI                                                      |
| [014](014-graph-view-architecture.md)                      | Graph view: Rust compute + WebGL2 renderer, WASM force sim                                                            |
| [015](015-frontmatter-engine.md)                                    | Frontmatter: structured, typed, first-class properties (`TypedValue`; `FrontmatterValue` is an alias)
| [016](016-inline-title-rename.md)                          | Inline note title rendered from first H1; scroller-injected, rename surface                                           |
| [017](017-editor-surface-typography.md)                    | Editor surface typography and spatial rhythm standards                                                                |
| [018](018-tab-lifecycle-and-persistence.md)                | Tab lifecycle + workspace persistence (session restore)                                                               |
| [019](019-html-rendering-in-markdown.md)                   | HTML in markdown: sanitization + rendering pipeline                                                                   |
| [020](020-dql-query-engine.md)                             | DQL query engine: `basalt-tables` crate (boolean FROM, WHERE/SORT/LIMIT)                                              |
| [021](021-dql-aggregation.md)                              | DQL aggregation: GROUP BY, FLATTEN, aggregate functions                                                               |
| [022](022-single-renderer-architecture.md)                 | Single renderer: one CM6 view unifies edit and reading modes                                                          |
| [023](023-rust-crates-quality-refactor.md)                 | Rust quality-hardening: typed errors, module splits, value-type unification                                           |
| [024](024-pdf-export-snapshot-reading-mode.md)             | PDF export: snapshot of reading mode through a print `@page` pipeline                                                 |
| [025](025-split-pane-layout-tree.md)                       | Split pane layout as serializable tree: VS Code grid + Obsidian flexibility                                           |
| [026](026-syntax-registry.md)                              | Syntax registry: single-parser grammar manifests across surfaces                                                      |
| [027](027-embed-rendering.md)                              | Embed rendering: real media (img/video/audio) in every surface                                                        |
| [028](028-infinite-canvas.md)                              | Infinite canvas: spatial note layout, JSON Canvas 1.0 format                                                          |
| [029](029-core-plugin-architecture.md)                     | Core plugin architecture: self-contained first-party plugins (templates, dailies)                                     |
| [030](030-settings-system-architecture.md)                 | Registry-driven settings modal with declarative per-section specs                                                     |
| [031](031-file-decomposition-structural-clarity.md)        | File decomposition for structural clarity; frozen import surfaces                                                     |
| [032](032-mermaid-math-rendering.md)                       | Mermaid diagrams + KaTeX math via widget registry, content-keyed caches                                               |
| [033](033-editor-typing-latency-optimization.md)           | Typing-latency pipeline optimization: p95 ≤ 2 ms @ 100 KB target                                                      |
| [034](034-zero-ast-parser-simd-optimization.md)            | Zero-AST scanner + SIMD: memchr3, ASCII fast path, in-place dedup                                                     |
| [035](035-full-text-and-fuzzy-search-architecture.md)      | Full-text + fuzzy search: MmapDirectory BM25, nucleo scoring, SIMD snippets                                           |
| [036](036-graph-view-layout-and-wasm-simulation.md)        | Graph WASM force sim: Barnes-Hut quadtree, C-ABI, WebGL2 double-buffering                                             |
| [037](037-dql-query-engine-execution-and-optimization.md)  | DQL execution: Schwartzian sort, streaming top-K, predicate push-down, 3VL                                            |
| [038](038-instant-two-tier-boot-and-decoupled-indexing.md)         | Instant two-tier boot: cheap header check + background hydration (redb) or fused background index
| [039](039-native-drawing-infinite-canvas.md)               | Native drawing: Excalidraw format (`*.excalidraw.md`), marker-routed leaf                                             |
| [040](040-native-task-management-system.md)                | Native tasks: Rust scanner + signifiers + `tasks` queries (Obsidian Tasks-parity)                                     |
| [041](041-clipboard-service-architecture.md)               | Clipboard service: VS Code model, typed session clipboard, rich paste                                                 |
| [042](042-native-kanban-board.md)                          | Native kanban: obsidian-kanban format compat with a Rust core (`basalt-kanban`)                                       |
| [043](043-obsidian-style-side-dock.md)                     | Obsidian-style side docks: dock groups, icon strips, view affordances                                                 |
| [044](044-leaf-kind-resolution.md)                                  | Leaf-kind resolution: single Rust authority materialized at index time; calendar + plugin `Custom` arms
| [045](045-benchmark-framework.md)                          | Unified benchmark framework: declarative surface specs (tiers/phases/reps) on a restoration kernel, paint-gated stats |
| [046](046-wasm-plugin-host.md)                             | WASM plugin host: Wasmtime component model, versioned WIT contract, capability sandbox                                |
| [047](047-paste-cleaning-format-paste.md)                  | Paste cleaning & format paste: terminal-to-markdown reconstruction on insert                                          |
| [048](048-plugin-workbench-integration-and-runtime.md)     | Plugin workbench integration: structural registries vs UI state, CM6 reconstructor, event bus                         |
| [049](049-dynamic-plugin-leaf-types.md)                    | Dynamic plugin leaf types: extensible `LeafKind`, `register-leaf` WIT, `PluginLeafHost` container                     |
| [050](050-sandboxed-iframe-leaf-ui.md)                     | Sandboxed iframe leaf UI: plugins ship a self-contained `ui/` bundle, bridged over `postMessage`                      |
| [051](051-core-calendar-markdown-notes.md)                 | Core calendar: marker Markdown notes (`.md` + fenced `ics`), Rust core `basalt-calendar` — not the `.ics` plugin      |
| [052](052-vault-indexing-and-acid-cache.md)            | Vault indexing + ACID cache: `prepare_note_batch` Rayon kernel, deferred asset hashing, `SmallVec` edges, and `redb` single-row saves |
| [053](053-tauri3-alpha-cef-migration.md)                | WebKitGTK → Tauri 3-alpha + CEF: one engine/version/GPU path; why not Electron/WebKitGTK |
| [054](054-boot-stage-readiness.md)                       | Boot-stage readiness: one generation-stamped state replaces the five boot readiness devices                           |
| [055](055-single-instance-focus-relay.md)                | Single instance: a relaunch focuses the running window — a pre-builder loopback relay, not the single-instance plugin |
| [056](056-workspace-database-redb.md)                 | Transactional workspace persistence: dedicated per-vault `WorkspaceDb` over redb; `VaultDb` remains disposable cache |
| [057](057-vault-relative-path-identity.md)                 | Vault-relative `VaultPath` is the sole file identity; absolute paths stay at the Rust filesystem seam |
| [061](0061-live-preview-mouse-selection-and-cursor-interactions.md) | Live Preview mouse selection: pointer-gated syntax reveal, non-occluded selection layer, sole scroll owner |
| [062](062-nested-palette-commands-and-quickpick.md)        | Declarative nested command steps & QuickPick architecture: headless services, declarative step registry |
| [063](063-atomic-write-choke-point-contract.md)        | Atomic write choke-point: marker before I/O → disk write → index upsert → rollback |
| [064](064-workspace-root-switch-lifecycle.md)          | Workspace root switch lifecycle: clean state teardown, non-blocking watcher, AppProvider key remount |
| [065](065-core-architectural-primitives-and-vault-session.md) | Core architectural primitives: VaultSession container, pointer-swap RCU & GenerationToken |
| [066](066-multi-pane-document-synchronization.md)      | Multi-pane document authority: native CM6 transaction forwarding via editorControllerRegistry |
| [067](067-in-memory-config-cache-and-autosave-latency.md) | In-memory ConfigCache: parking_lot::RwLock on AppState eliminates 300ms autosave disk I/O |
| [068](068-bounded-media-server-pool-and-socket-timeouts.md) | Bounded MediaServerPool: socket timeouts prevent video deadlocks, LRU eliminates 100+ syscalls |
| [069](069-read-lock-search-concurrency-and-preemption.md) | Read-lock search concurrency: thread-local matchers eliminate write lock, sequence preemption drops latency |
| [070](070-coalesced-watcher-batch-sink-and-transaction-choke.md) | Coalesced watcher batch sink: 1-pass Rayon + 1 ACID transaction fsync replaces 200 serialized fsyncs |
| [071](071-depth-bounded-preorder-tree-traversal.md)     | Depth-bounded pre-order tree traversal: 92x speedup (68µs) over O(N) string slicing in virtualized file tree |
| [072](072-graph-snapshot-cache-and-async-delivery.md)  | Session-scoped graph binary cache, content revisions, and asynchronous snapshot building                          |
| [073](073-active-document-mutation-coordinator.md)     | ActiveDocumentCoordinator: routes out-of-band task & metadata edits through live CM6 views |
| [074](074-windowed-tree-projection-and-memory-optimization.md) | Windowed tree projection: deletes 25k FileNode mappings, drops heap bloat from 45MB to <2MB |
| [075](075-boot-pipeline-optimization.md)               | Boot pipeline optimization: parallel cold walk, WASM pre-warm, layout skipping, bundle diet, and plugin pacing |
| [076](076-workspace-surface-hardening-macos-frame-hybrid-decorations-and-tab-reconciliation.md) | Workspace surface hardening: macOS 36px ribbon inset, hybrid CM6 viewport decorations, and external tab reconciliation |
| [077](077-entry-architecture-and-modern-router-stream.md) | Entry architecture modernization: session hydrator, trampoline collapse, and streaming router seed |
| [078](078-app-event-bridge-centralized-ipc-bus-and-event-coalescing.md) | AppEventBridge: centralized Tauri IPC hub, generation-aware filtering, and coalesced event batching |
| [079](079-filemetadata-layout-and-write-only-span-removal.md) | `FileMetadata` layout: drop write-only spans, box frontmatter, compact containers (360 → 80 B/note) |
| [080](080-frontmatter-interned-encoded-storage.md) | Frontmatter storage: append-only interned pool + per-note encoded blob instead of a resident YAML DOM (**proposed — not implemented**) |
| [083](083-obsidian-config-import-onboarding.md) | Two-tier settings (`config.json` ⊕ `WorkspaceDb::vault_settings`, `scope` per setting) + Obsidian config import: pure crate, thin commands, after settle, one toast |

**Note:** the sequence is contiguous `001`–`057`. It was renumbered on
2026-10-09: the historical gaps (001, 006, 012–016) never existed and were
closed, and ADR-042 (Vault Parallel Indexing) was folded into ADR-052 (Vault
Indexing & ACID Cache) when its persistence half was replaced by redb — so any
older reference to a 053+ number is one behind.

## Keeping this index honest

The canonical WIT world is `basalt:plugin@0.2.0`; ADR-046/048/049 track it.
ADRs carry their own status line. Anything described as a _proposal_ that
never shipped is marked `not implemented` in place — a proposal is a record of
a decision, not a claim that code exists. When a decision is replaced, the ADR
says so explicitly (see the `Supersedes` / `Extends` headers) rather than
silently drifting.
