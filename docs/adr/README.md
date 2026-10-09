# ADR Index — One-Line Decisions

Read this before opening any ADR. Each row is the decision in one line; open
the full ADR only for rationale, alternatives, and consequences.

| ADR                                                        | Decision                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [002](002-sat-css-theme-tokens.md)                         | All colors via `--sat-*` CSS custom properties; no raw hex/Tailwind colors                                            |
| [003](003-shadcn-radix-over-raw-html.md)                   | shadcn/Radix primitives over raw Tailwind markup; machine-checked by oxlint                                           |
| [004](004-state-driven-navigation.md)                      | Navigation is state-driven; one route `/`, tabs/panels never get URLs                                                 |
| [005](005-zustand-feature-state.md)                        | Zustand for feature state; one store per feature, selector pattern                                                    |
| [007](007-typescript-rust-responsibilities.md)             | Heavy compute (parse, search, index) → Rust; TS owns UI/orchestration                                                 |
| [008](008-native-search-architecture.md)                   | Native search: Tantivy full-text + Nucleo fuzzy, two-stage scoring                                                    |
| [009](009-rust-crate-restructure.md)                       | Rust crates restructured: hyphenated names, single responsibility each                                                |
| [010](010-obsidian-style-note-creation.md)                 | Obsidian-style instant note creation (no modal, no dialog)                                                            |
| [011](011-prose-typography-system.md)                      | Prose typography system: Inter, heading scale, editor font wiring                                                     |
| [017](017-benchmark-infrastructure.md)                     | Criterion benchmark infrastructure; gates at 5k and 25k vault scale                                                   |
| [018](018-registry-driven-workbench.md)                    | Registry-driven workbench: viewRegistry/leafRegistry/commandService; the architectural spine                          |
| [019](019-editor-decoration-pipeline.md)                   | Editor decorations via single-pass pipeline (collector → deco)                                                        |
| [020](020-desktop-tier-performance.md)                     | Desktop-tier performance architecture: <16 ms input, <800 ms TTI                                                      |
| [021](021-graph-view-architecture.md)                      | Graph view: Rust compute + WebGL2 renderer, WASM force sim                                                            |
| [022](022-frontmatter-engine.md)                                    | Frontmatter: structured, typed, first-class properties (`TypedValue`; `FrontmatterValue` is an alias)
| [023](023-inline-title-rename.md)                          | Inline note title rendered from first H1; scroller-injected, rename surface                                           |
| [024](024-editor-surface-typography.md)                    | Editor surface typography and spatial rhythm standards                                                                |
| [025](025-tab-lifecycle-and-persistence.md)                | Tab lifecycle + workspace persistence (session restore)                                                               |
| [026](026-html-rendering-in-markdown.md)                   | HTML in markdown: sanitization + rendering pipeline                                                                   |
| [027](027-dql-query-engine.md)                             | DQL query engine: `basalt-tables` crate (boolean FROM, WHERE/SORT/LIMIT)                                              |
| [028](028-dql-aggregation.md)                              | DQL aggregation: GROUP BY, FLATTEN, aggregate functions                                                               |
| [029](029-single-renderer-architecture.md)                 | Single renderer: one CM6 view unifies edit and reading modes                                                          |
| [030](030-rust-crates-quality-refactor.md)                 | Rust quality-hardening: typed errors, module splits, value-type unification                                           |
| [031](031-pdf-export-snapshot-reading-mode.md)             | PDF export: snapshot of reading mode through a print `@page` pipeline                                                 |
| [032](032-split-pane-layout-tree.md)                       | Split pane layout as serializable tree: VS Code grid + Obsidian flexibility                                           |
| [033](033-syntax-registry.md)                              | Syntax registry: single-parser grammar manifests across surfaces                                                      |
| [034](034-embed-rendering.md)                              | Embed rendering: real media (img/video/audio) in every surface                                                        |
| [035](035-infinite-canvas.md)                              | Infinite canvas: spatial note layout, JSON Canvas 1.0 format                                                          |
| [036](036-core-plugin-architecture.md)                     | Core plugin architecture: self-contained first-party plugins (templates, dailies)                                     |
| [037](037-settings-system-architecture.md)                 | Registry-driven settings modal with declarative per-section specs                                                     |
| [038](038-file-decomposition-structural-clarity.md)        | File decomposition for structural clarity; frozen import surfaces                                                     |
| [039](039-mermaid-math-rendering.md)                       | Mermaid diagrams + KaTeX math via widget registry, content-keyed caches                                               |
| [040](040-editor-typing-latency-optimization.md)           | Typing-latency pipeline optimization: p95 ≤ 2 ms @ 100 KB target                                                      |
| [041](041-zero-ast-parser-simd-optimization.md)            | Zero-AST scanner + SIMD: memchr3, ASCII fast path, in-place dedup                                                     |
| [042](042-vault-parallel-indexing.md)     | Parallel indexing: Rayon `prepare_note_batch` + deferred asset hashing + SmallVec edges (cache half superseded by ADR-060)                                                               |
| [043](043-full-text-and-fuzzy-search-architecture.md)      | Full-text + fuzzy search: MmapDirectory BM25, nucleo scoring, SIMD snippets                                           |
| [044](044-graph-view-layout-and-wasm-simulation.md)        | Graph WASM force sim: Barnes-Hut quadtree, C-ABI, WebGL2 double-buffering                                             |
| [045](045-dql-query-engine-execution-and-optimization.md)  | DQL execution: Schwartzian sort, streaming top-K, predicate push-down, 3VL                                            |
| [046](046-instant-two-tier-boot-and-decoupled-indexing.md)         | Instant two-tier boot: cheap header check + background hydration (redb) or fused background index
| [047](047-native-drawing-infinite-canvas.md)               | Native drawing: Excalidraw format (`*.excalidraw.md`), marker-routed leaf                                             |
| [048](048-native-task-management-system.md)                | Native tasks: Rust scanner + signifiers + `tasks` queries (Obsidian Tasks-parity)                                     |
| [049](049-clipboard-service-architecture.md)               | Clipboard service: VS Code model, typed session clipboard, rich paste                                                 |
| [050](050-native-kanban-board.md)                          | Native kanban: obsidian-kanban format compat with a Rust core (`basalt-kanban`)                                       |
| [051](051-obsidian-style-side-dock.md)                     | Obsidian-style side docks: dock groups, icon strips, view affordances                                                 |
| [052](052-leaf-kind-resolution.md)                                  | Leaf-kind resolution: single Rust authority materialized at index time; calendar + plugin `Custom` arms
| [053](053-benchmark-framework.md)                          | Unified benchmark framework: declarative surface specs (tiers/phases/reps) on a restoration kernel, paint-gated stats |
| [054](054-wasm-plugin-host.md)                             | WASM plugin host: Wasmtime component model, versioned WIT contract, capability sandbox                                |
| [055](055-paste-cleaning-format-paste.md)                  | Paste cleaning & format paste: terminal-to-markdown reconstruction on insert                                          |
| [056](056-plugin-workbench-integration-and-runtime.md)     | Plugin workbench integration: structural registries vs UI state, CM6 reconstructor, event bus                         |
| [057](057-dynamic-plugin-leaf-types.md)                    | Dynamic plugin leaf types: extensible `LeafKind`, `register-leaf` WIT, `PluginLeafHost` container                     |
| [058](058-sandboxed-iframe-leaf-ui.md)                     | Sandboxed iframe leaf UI: plugins ship a self-contained `ui/` bundle, bridged over `postMessage`                      |
| [059](059-core-calendar-markdown-notes.md)                 | Core calendar: marker Markdown notes (`.md` + fenced `ics`), Rust core `basalt-calendar` — not the `.ics` plugin      |
| [060](060-incremental-acid-vault-cache-redb.md)            | Incremental ACID vault cache: `VaultDb` with `redb`, atomic single-row saves, sub-0.05 ms graph neighborhood queries  |

**Note:** the missing numbers (001, 006, 012–016) never existed or were
superseded before this index was maintained.

## Keeping this index honest

The canonical WIT world is `basalt:plugin@0.2.0`; ADR-054/056/057 track it.
ADRs carry their own status line. Anything described as a _proposal_ that
never shipped is marked `not implemented` in place — a proposal is a record of
a decision, not a claim that code exists. When a decision is replaced, the ADR
says so explicitly (see the `Supersedes` / `Extends` headers) rather than
silently drifting.
