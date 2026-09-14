# Feature Status

> The authoritative "what's done / what's next" table, extracted from
> `AGENTS.md` (2026-09-14 refactor) so the always-loaded agent-rules file stays
> lean. `docs/CURRENT_WORK.md` tracks the active workstream; if this table
> disagrees with CURRENT_WORK, CURRENT_WORK wins and this table must be
> updated.

|Area|Status|
|---|---|
|Four-layer architecture|✅ Established|
|CommandService + KeybindingService (registry pattern)|✅ Complete|
|Workspace grid + unified header band (`HeaderBandRule`)|✅ Complete|
|Tab system (single pane, DnD, persistence, overflow dropdown)|✅ Complete|
|Theming (`--sat-*` tokens) + ThemeProvider (injectable persistence)|✅ Complete|
|Command palette / quick switcher / search (tantivy + nucleo)|✅ Complete|
|File tree / sidebar / note creation (Obsidian-style instant)|✅ Complete|
|**View registry + generic side docks (ADR-018 Phase 1)**|✅ Complete|
|**Leaf registry + uncontrolled CM6 editor (ADR-018 Phase 2)**|✅ Complete|
|Layout as serializable tree / pane splits (ADR-032)|✅ Complete — root layout tree, per-pane tab bars, DnD between panes, v2 persistence, resize sashes (persisted `size` ratios), edge-drop split zones|
|Editor perf campaign (typing-latency harness, ADR-019/020)|✅ Gate passed — prod full-stack p95 = 3.10 ms @ 100KB (recorded; gate ≤ 4 ms)|
|**Inline title + rename (ADR-023)**|✅ Complete|
|**Single renderer (ADR-029)**|✅ Complete — one CM6 view, `readingExtensions()`; `Reading.tsx` deleted; search preview full parity|
|Graph view (ADR-021)|✅ Complete (leaf + WASM force sim, perf pass done); UI in features/graph, renderer in packages/graph, compute in crates/basalt-graph|
|**Tab lifecycle & persistence (ADR-025)**|✅ Complete|
|**Rust quality-hardening (ADR-030)**|✅ Complete (all phases 0–5: typed errors, module splits, `NodeId`/`QueryColumnType`, search `SearchError`, perf: HashMap `group_rows`, `eq_ignore_ascii_case`, hoisted `AhoCorasick`; Phase 2 value-type unification — `FrontmatterValue` collapsed into the internally-tagged `TypedValue`)|
|**Embed rendering (ADR-034)**|✅ Complete — real media (img/video/audio) in reading + live preview + rich table cells; Linux loopback Range server (Part A), table embeds (B), live-preview media in every caret state (C), reading-mode link bracket slicing + table-link navigation (D), stem-aware `resolveAsset` (E)|
|**DQL query engine (ADR-027/028)**|✅ Complete — `basalt-tables` (boolean FROM, WHERE/SORT/LIMIT, GROUP BY/FLATTEN, aggregates), `TypedValue::List`, typed `AppError` wrapper|
|**PDF export (ADR-031)**|✅ Complete — `features/export`: reading-mode snapshot via `readingExtensions()` into a print `@page` pipeline; page size/orientation/font, theme + no-theme, include toggles|
|**Infinite canvas (ADR-035)**|✅ Complete — `@xyflow/react` leaf over `basalt-canvas` (JSON Canvas v1.0), custom nodes/edges, alignment guidelines; legacy viewport primitive deprecated (dir `packages/canvas`)|
|**Templates + Daily notes core plugins (ADR-036)**|✅ Complete — `features/templates` (picker, TS date/template expansion) + `commands/{templates,dailies}` (Rust list/read/open-or-create), settings sections, ribbon + palette entries|
|**File decomposition (ADR-038)**|✅ Complete — 5 phases, one commit each (`3e8036b` · `3147787` · `d40231b` · `1c6d21c` · phase-5 gate); pure structure, import surfaces frozen, entry barrels re-export identical symbols; **2026-09-08 pass:** `packages/editor` module splits (`table-*` role modules, per-widget `*-theme.ts`, `frontmatter/` + `perf/` folders)|
|**File DnD (tree → editor, tree → canvas)**|✅ Complete — pointer-drag notes insert `[[wikilink]]` at caret or spawn a canvas file node; surfaces survey in `CURRENT_WORK.md`|
|**Backlinks panel (ADR-039 branch)**|✅ Complete — context snippets + link resolution + rich panel|
|**Mermaid + KaTeX math (ADR-039)**|✅ Complete — lazy mermaid/katex via widget registry, strict securityLevel, content-keyed cache (phase 5 gate)|
|**Brand + typography (volcanic theme)**|✅ Complete — custom typography architecture, volcanic theme, asset suite|
|**Tags (sidebar + tag: search + #tag pills)**|✅ Complete — Tags dock + tantivy `tag:` operator + clickable `#tag` pills open prefilled search|
|**Typing latency pipeline (ADR-040)**|✅ Complete — collector switch-dispatch, O(1) code-block cursor, heading-7 bypass, deco caches, pre-allocated list widgets, 48KB lazy path + hysteresis; `perf/benchmark.ts` + watchdog|
|**Zero-AST parser + SIMD (ADR-041)**|✅ Complete — memchr3 scan, ASCII Tier-1 fast path, SpanCursor Tier-2, in-place sort+dedup; >500k notes/s @ 25k gate unverified|
|**Parallel indexing + binary cache (ADR-042)**|✅ Complete — Rayon map-reduce, deferred asset hashing, `BSLT` bincode cache (magic + atomic rename); cold ≤250 ms / warm ≤15 ms @ 25k gates unverified|
|**Full-text + fuzzy search (ADR-043)**|✅ Complete — MmapDirectory BM25, nucleo two-stage scoring, SIMD snippet prefilter, 10s commit delay; switcher < 16 ms target unverified|
|**Graph WASM force sim (ADR-044)**|✅ Complete — Barnes-Hut quadtree, C-ABI wasm, WebGL2 double-buffered renderer; graph_step 25k = 13.70 ms (≤ 16.6 ms gate passes); binary IPC snapshot decoding wired|
|**DQL query engine exec (ADR-045)**|✅ Complete — Schwartzian sort, streaming top-K heap selection, predicate push-down, 3VL|
|**Two-tier boot (ADR-046)**|✅ Complete — instant O(1) warm boot (<20ms) + `fast_scan_flat_tree` + fused worker (`core/indexing.rs`) + background mtime sync + progress toast|
|**Native task management (ADR-048)**|✅ Complete — Rust task scanner + query engine + IPC (`commands/tasks/{line,signifiers,serializer}.rs`), ```tasks block widget, editor signifier decorations, create/edit modal, settings + commands + keybindings (CURRENT_WORK archived; kanban excluded by user); `basalt-task` crate + CSS-drawn checkboxes landed later|
|**Task query engine perf (ADR-030/041/045/046/048 gates)**|✅ Complete — queries off main thread, Schwartzian sort + deterministic ties, streaming top-K `LIMIT`, fused collect+filter push-down, O(1) amortized task line numbers, single-flight frontend dedup, allocation-free case-insensitive filters; first criterion `basalt-task` benches, 25k gates closed: collect_all 41.5 ms / panel_query 8.5 ms (< 50 ms)|
|**Clipboard pipeline (VS Code model)**|✅ Complete (phases 1–6) — `shared/clipboardService` typed session clipboard (session-only, cleared on boot), unified rich paste (image save → embed, atomic undo), canvas node/edge copy-paste + context menu, file-tree copy/cut/copy-as, paste-mode settings (`defaultPasteMode`/`pastedUrlMode`), smart URL paste (`[text](url)`); drawing paste fallback (`a89e2ca`) probes the OS clipboard when Excalidraw's paste event carries no image|
|**Native drawing (ADR-047, Excalidraw format)**|✅ Complete — `.excalidraw.md` shell emitter, marker-authoritative leaf routing, legacy `.drawing.md` removed (round-trip harness over 13 real fixtures), WebKit canvas-filter shim for dark-mode image invert, `features/drawing/README.md`|
|Calendar sidebar (Obsidian plugin parity)|✅ Complete — shadcn Calendar dock (`features/calendar/` + `shared/useCalendar`), Rust `calendar_activity` batch scan (word-count + unfinished-task dots, date-format compiler — no regex dep), locale week start, dailies-section settings, `calendar:open-today` command. Committed `980ddfc`|
|Native Kanban board (ADR-050)|✅ Complete — obsidian-kanban format compat leaf: `crates/basalt-kanban` (lossless round-trip parse/serialize, 15 tests), marker-routed `features/kanban/` leaf (autosave, @dnd-kit multiple-containers DnD — cards sort/cross-lane, lane reorder, DragOverlay previews, keyboard sensor — settings popover, card menu, archive panel, 34 vitest tests), `kanban:create-board`/`open-as-markdown`; 6 phase commits `033e2e3`…`8cb9908`|
|Rust acceleration (batched IPC)|⏳ Deferred — the real vehicle is the deferred cross-vault task dock (ADR-048 §8) + `board_snapshot` batched IPC, not the per-file board leaf (see ADR-050 §2.8)|
|Plugin host (ADR-018 Phase 5)|⏳ Not started — do not build before phases 1–4|

**Direction:** the shell renders from registries, not hardcoded imports
(ADR-018). New panels = `registerView()` calls in
`app-shell/registrations.ts`, never shell surgery. Views read app state via
`useAppContext()`.