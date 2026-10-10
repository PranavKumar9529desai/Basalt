# Architecture Review — What Needs Improving

- **Date:** 2026-10-10
- **Scope:** whole repo — `apps/tauri/src` (features, shared, app-shell, routes), `apps/tauri/src-tauri/src` (Rust core + commands), `crates/`, `packages/`, `plugins/`
- **Method:** six read-only slice audits (features A/B, shared+shell, Rust core, crates, packages+plugins), each hunting shallow modules, seam leakage, locality failures, testability gaps, and ponytail findings (dead code, one-implementation abstractions, hand-rolled stdlib, shrinkable code). No code was changed.
- **Vocabulary:** module / interface / implementation / depth / seam / adapter / leverage / locality (per `codebase-design` skill). Tags: `shallow` `leak` `locality` `test` `delete` `yagni` `stdlib` `native` `shrink`.

## TL;DR

48 findings: 24 Strong, 20 Worth exploring, 4 Speculative. The dominant shape is **one decision implemented in N places** — the same class of bug that commit `9e7841d2` (five divergent tokenizers) and `d223303c` (two batch loops) already fixed.

> **⚠ Stale-snapshot warning (advisor-verified 2026-10-10):** the six audits ran against a tree that predates `5e0b935c` ("refactor(boot): one generation-stamped BootStage replaces the five readiness devices (ADR-054)"). The boot-readiness cluster — Rust core #3–#6, shared/shell #1, and the original "land ADR-054" top recommendation — is **already shipped at HEAD**. Details in the Corrections section below. The remaining ~40 findings were verified live at HEAD.

| Area | Findings | Strong | Ponytail net |
|---|---|---|---|
| Rust core (`src-tauri/src`) | 8 | 5 | −75 lines |
| Crates | 8 | 2 | — |
| Features A (editor/search/tabs/vault/settings/graph) | 8 | 4 | — |
| Features B (tasks/calendar/kanban/canvas/drawing/templates/export/assets/plugins) | 8 | 4 | −85 lines |
| Shared + app-shell | 8 | 3 | — |
| Packages + plugins | 8 | 3 | — |

**Top recommendation (corrected):** Rust core #1 — the `feed_tantivy` search-correctness bug. It is the only provable user-visible correctness bug in the set: files added while the app was closed never reach fuzzy file-search, and a reindex never purges tantivy docs for files deleted while closed.

---

## 1. Rust core — `apps/tauri/src-tauri/src`

1. `core/indexing.rs:499-510` — **locality** · `feed_tantivy` bulk search seam — **Strong** *(advisor-verified)*
   The bulk feed bypasses the full add/remove seam: `update_document_tantivy_only` never registers paths with nucleo (seeded only at `open_fast` from redb), so files added while the app was closed never reach fuzzy file-search; and `reindex_vault`'s prune (`commands/vault/mod.rs:47-61`) removes stale notes from the vault but never `search.remove_document`, so a reindex never purges tantivy docs for files deleted while closed — even though mtime-sync does exactly that (`core/indexing.rs:471-477`).
   *Fix:* route both bulk mutations through one seam; make the feed register unknown paths with nucleo and have reindex prune search for the same stale set.

2. `core/plugins/ports/vault.rs:1-51` — **locality** · plugin write-choke-point contract — **Strong** *(advisor-verified)*
   The marker→write→vault→search contract is implemented three times — `commands/common.rs:22-71`, `core/plugins/ports/vault.rs:21-51` (header admits "small duplicates… keep in lockstep"), and an inline fourth copy in `core/watcher.rs:99-121` — plus two identical owned-handle mirrors `TaskWriteState` (`commands/tasks/mod.rs:322-336`) and `DrawingWriteState` (`commands/drawing.rs:90-105`) exist only to smuggle `AppState` fields into `spawn_blocking`.
   *Fix:* move the canonical register/index_upsert/index_remove helpers plus one shared owned-handle struct down into `core`; delete all copies so lockstep is compiler-enforced.

3. `commands/boot.rs:590-599` — **delete** · `set_vault` warm switch double tree construction — **Strong** *(advisor-verified)*
   The warm branch spawns and joins a full `fast_scan_flat_tree` disk walk (340–450 ms at 25k) on the command thread, while the concurrently-spawned `spawn_background_cache_load` rebuilds the identical tree from redb with no walk — one tree is constructed twice. **Correction:** the sub-claim "the probe count at line 576 already replaces the walk-derived note_count" is false — `note_count` is computed from the walked tree (`boot.rs:600-604`), and the comment at 592-595 explicitly says the probe's cached count is "unused here".
   *Fix:* have the warm branch wait on the cache-loader's redb-derived publish instead of joining its own disk walk; use the walked tree's count (not the probe).

4. ~~`commands/boot.rs:578-671` — **shrink** · `set_vault` + `perform_boot` two-tier branches~~ — **STALE** *(advisor: PREBOOT/two-tier structure changed in `5e0b935c`)*
   ~~`set_vault`'s warm/cold branches duplicate the same ~40-line tail…~~ The ADR-054 landing restructured this area; the specific duplication cited no longer exists as described. Re-audit before acting.

5. ~~`commands/boot.rs:192-255` — **locality** · ADR-054 tree-readiness tracking~~ — **STALE** *(advisor: superseded by BootStage)*
   ~~"Is the sidebar tree ready for vault X" is decided in five places…~~ `5e0b935c` replaced all five devices with one `BootStage` enum in `AppState` (`core/app_state.rs:133-138`). No longer applicable.

6. ~~`commands/boot.rs:344-470` — **test** · generation staleness guards~~ — **FALSE at HEAD** *(advisor-verified)*
   ~~Zero tests in 690 lines…~~ At HEAD `boot.rs` is 713 lines with `#[cfg(test)] #[path = "boot_tests.rs"]` at line 699 and 13 `#[test]`s including a `publish_ready` generation-guard test. Only the `core/indexing.rs`/`core/watcher.rs` half of the finding survives — see crates #6.

7. `core/indexing.rs:264-276` — **delete** · `start_fused_indexing` — **Strong** *(advisor-verified)*
   Stale docs and a dead branch: line 204 promises "Saves .bincode cache" and line 272 says "persist both VaultDb and legacy cache" but no bincode code exists anywhere; the second generation check at 273 is unreachable-as-false right after the `!= generation → return` at 265-269.
   *Fix:* delete the .bincode/legacy-cache sentences and the redundant second generation check.

8. `docs/CURRENT_WORK.md:137` — **delete** · stale claim — **Strong** *(verified)*
   "config::last_vault_path_from_disk() is now dead code" — the symbol no longer exists (deleted in `d8c0e814`, which §6 itself records); zero references repo-wide. `APP_IDENTIFIER` (`core/config.rs:31,51`) remains live via `app_data_dir_from_disk`.
   *Fix:* rewrite the §1e sentence to "was dead code and was deleted in d8c0e814".

## 2. Crates — `crates/`

1. `crates/basalt-parser/src/task_scan.rs:173-182` — **locality** · task signifier scan ↔ task grammar — **Strong**
   The task grammar exists twice, synced only by comments ("matching the scanner") with zero parity harness, and the copies already disagree: `status_from_char` duplicates `status_from_symbol`; duplicate 🆔/🏁 overwrite in the parser but are first-wins in `basalt-task`; `#tag.` keeps the dot in one and stops at punctuation in the other; `recurrence_when_done` has no field in `Signifiers`; three checkbox-marker rules disagree (`+ [ ]` rejected by parser/task, accepted by kanban).
   *Fix (advisor-corrected):* route the shared decisions (status map, marker set, first-wins policy, tag-token boundary) through `basalt-types` for `basalt-parser` to consume. **Do not** add a `basalt-task` dependency to `basalt-parser` — the dependency direction is wrong (`basalt-parser` lists only `basalt-types`, `ropey`, `memchr`, `serde_yaml_ng`, `nom`, `thiserror`, `chrono`). Add one corpus test asserting both scanners yield equal `TaskData`.

2. `crates/basalt-task/src/serializer.rs:17-34` — **locality** · task line serializer — **Strong**
   `TaskLineParts` makes preservation opt-in per field per caller while `line.rs:95-103` truncates description at the first signifier token, so the toggle round-trip (`commands/tasks/mod.rs:181-196`, `tags: None`) silently strips every `#tag` — and any word after a signifier — from a task line, while the sibling update path hand-reimplements preservation.
   *Fix:* give `basalt-task` a single round-trip constructor (`TaskLineParts::from_parsed(&parsed, overrides…)`) that preserves all signifiers by default; migrate both callers.

3. `crates/basalt-task/src/signifiers.rs:186-211` — **locality** · signifier date grammar — **Worth exploring**
   Four `%Y-%m-%d` acceptors disagree on the same string — `basalt-task` takes glued values unvalidated, the byte scanner requires exact padding, frontmatter typing requires `len==10`, DQL date filters are chrono-lenient — so the index scan and the task modal can report different due dates for one line.
   *Fix (advisor-corrected):* the "existing value/date utils" in `basalt-types` do not exist (grep for `is_iso|iso_date|parse_iso` returns nothing). The predicate is net-new API — budget it as a small new module, not a one-line extension.

4. `crates/basalt-types/src/path_utils.rs:270-299` — **delete** · frontmatter timestamp scan — **Worth exploring**
   A second frontmatter fence scanner lives in the data-model crate (violating its "no parsing" charter) with divergent edge semantics (`find("---")` matches mid-line, `trim_start()` skews body offsets, unclosed fences swallow the file); its only real consumer is `basalt-drawing/src/lib.rs:39` (third element discarded).
   *Fix:* delete it; have `basalt-drawing` extract created/updated via `basalt_parser::parse_frontmatter`.

5. `crates/basalt-search/src/search_state.rs:58-70` — **locality** · index tag extraction — **Worth exploring**
   `tags_for_index` re-runs the full `extract_metadata` byte scan whenever the vault-declared tag list is empty — for every already-indexed untagged note at reindex time — even though `vault.metadata` holds the output of the identical function; the `unwrap_or_default().is_empty()` guard conflates "declared no tags" with "not indexed".
   *Fix:* fall back only when `vault.metadata(path)` is `None`, leaving the vault indexer the sole tag authority.

6. `crates/basalt-vault/src/watcher.rs:80-133` — **test** · vault watch batching — **Worth exploring**
   The 134-line watcher has zero tests, yet its pure decisions — event-kind filtering and the `needs_refresh = !was_indexed || !path.exists()` rule that drives tree refresh in the boot pipeline — are filesystem-independent. (The `core/indexing.rs`/`core/watcher.rs` half of the original Rust core #6 survives here — boot.rs itself now has 13 tests.)
   *Fix:* unit-test `handle_event` (constructible `notify::Events`); extract the refresh decision into a pure tested function.

7. `crates/basalt-types/src/metadata.rs:13-15` — **leak** · `FileMetadata` frontmatter field — **Speculative**
   The public field is `Option<serde_yaml_ng::Value>`, forcing `basalt-tables` to carry its own `serde_yaml_ng` dependency and re-walk YAML mappings for key projection, even though types already owns `yaml_to_typed`/`yaml_to_typed_pairs`.
   *Fix:* add a projected-pairs accessor on `FileMetadata`; drop `serde_yaml_ng` from `basalt-tables`.

8. `crates/basalt-types/src/task.rs:135-182` — **shrink** · `TaskData` — **Speculative**
   `TaskData` derives no `Default`, so every construction site hand-lists ~19 fields (production + three test fixtures); adding one field forces parallel edits across four crates.
   *Fix:* impl `Default` (`TaskStatus→Todo`, `TaskPriority→None`); build literals with `..Default::default()`.

## 3. Features A — editor, search, tabs, vault, settings, graph

1. `apps/tauri/src/features/search/store.ts:78-368` — **locality** · `SearchStore` — **Strong** *(advisor-verified)*
   Three near-identical async channels (`runSearch`, `runDockSearch`, `runSwitcher`) each re-implement trim/guard, seq-guard stale-drop, loading/error set; `openSearch`/`openSearchWithQuery` duplicate the same 10-field reset verbatim (comment admits it); `selectNext/Prev` copy twice more; `DockSearch.tsx:111-114` re-implements `countMatches` from `searchApi.ts:43-45`; the interface exposes ~48 members that are mostly channel boilerplate.
   *Fix:* one `createResultChannel(fn, limit, hasSelection)` factory instantiated three times, collapsing run/reset/select logic and the 8 module-level seq-guard exports.

2. `apps/tauri/src/features/tabs/store/core/open.ts:43-382` — **locality** · open slice — **Strong**
   `openInPreview`, `openPinned`, `openView` each copy the id-then-path existing-tab lookup and the focusOnOpen/renameOnOpen/stale-leafType reconcile blocks; the orphan self-heal fix ("tab exists but is in NO pane") was applied only to `openView` — `openInPreview`'s identical fast path still calls `activateTab` on a possibly-orphaned tab. Same divergent-fix class as the duplicate-tokenizer bugs.
   *Fix:* extract `findExistingTab(note)` + `reconcileIncoming(tab, note)` + one `insertTab` helper all three call.

3. `apps/tauri/src/features/graph/components/Graph.tsx:166` — **locality** · tab-title derivation — **Strong** *(advisor-verified)*
   Five sites derive a tab title from a path with divergent results — `Graph.tsx:166` passes `basename(path)` (keeps `.md`), `tabs/lib/ids.ts:18-20` `label()` strips, `AppProvider.tsx:97` uses `node.name` (includes extension), `useWorkspace.ts:136-137` strips, `QuickSwitcher.tsx:248` strips — so the same note opens as `api.md` from a graph click and `api` from the file tree, and `persistenceSync.ts:44` silently renames it on the next move.
   *Fix:* route every opener through the existing `label()` in `tabs/lib/ids.ts`.

4. `apps/tauri/src/features/settings/lib/specs/index.ts:48-59` — **delete** · `buildSearchIndex` + `SettingSearchEntry` — **Strong** *(verified)*
   Repo-wide grep: zero callers of `buildSearchIndex` (only its own type import); `SettingSearchEntry` (`settings/types.ts:90`) exists solely to serve it — a parallel search-index path superseded by `SettingsNav.tsx:45-53`'s inline `specMatches` counting.
   *Fix:* delete both.

5. `apps/tauri/src/features/search/components/QuickSwitcher.tsx:203-295` — **stdlib** · search-query debounce — **Worth exploring**
   Four hand-rolled ref+setTimeout+clearTimeout+unmount-cleanup timers with divergent delays (180/200/100/150 ms), each component owning its own copy; no shared hook exists.
   *Fix:* one `useDebouncedCallback(fn, ms)` hook in `features/search/lib/` consumed by all three components.

6. `apps/tauri/src/features/vault/hooks/useVaultController.ts:4-14` — **shrink** · vault hooks layer — **Worth exploring**
   Eight hooks for one feature (against the max-4 rule); three are spread only by `useVaultController`; `useVaultMutations()` is instantiated twice with independent state (`Shell.tsx:71` and `useWorkspace.ts:91`) — two `pendingDeletePaths`/`isLoading` sets that never agree.
   *Fix:* fold the controller-only sub-hooks into their single consumer; make mutations a store (or pass the one instance from Shell).

7. `apps/tauri/src/features/graph/hooks/use-graph-engine/interactions.ts:14-55` — **locality** · graph interactions adapter — **Worth exploring**
   `bindInteractions` copies ~35 `EngineContext` fields one-by-one into a parallel `InteractionsContext` that re-declares the same refs — adding one interaction input requires three coordinated edits; the 418-line React-free `lib/interactions.ts` has no test file while its sibling pure modules do.
   *Fix:* pass `EngineContext` (or a narrow structural subset type) directly to `createInteractions`; add the missing `interactions.test.ts`.

8. `apps/tauri/src/features/settings/lib/useLiveThemePreview.ts:48-51` — **leak** · `applyThemeToDOM` — **Worth exploring**
   The settings feature writes `documentElement.dataset.theme`/`themeMode` itself while `app-shell/ThemeProvider.tsx:90-92` owns the same attribute — two writers of one DOM state across a seam.
   *Fix:* expose an `applyTheme(themeId)` primitive from app-shell (or have preview drive ThemeProvider's store).

## 4. Features B — tasks, calendar, kanban, canvas, drawing, templates, export, assets, plugins

1. `apps/tauri/src/features/tasks/lib/commands.ts:66-81` — **delete** · task/signifier status mapping — **Strong** *(verified)*
   `statusFromMarker` is a byte-duplicate of `statusFromCheckboxChar` (`packages/editor/src/input/task-signifiers.ts:44-59`) inside a file that already imports from `@workspace/editor/task-signifiers`; the edit-modal re-guards with a redundant ternary though the authority already returns `"todo"` for `" "`.
   *Fix:* import `statusFromCheckboxChar`; call it at the two sites (102, 112); delete the local function and the ternary.

2. `apps/tauri/src/features/canvas/components/CanvasPreview.tsx:55-99`, `kanban/components/KanbanPreview.tsx:41-79`, `drawing/components/DrawingPreview.tsx:42-85` — **locality** · preview renderer — **Strong**
   All three hand-roll the identical load pipeline — cache probe, 50 ms debounce, cancelled flag, error string, LRU-50 eviction, cleanup — ~40 lines × 3.
   *Fix:* extract one `useCachedPreview(key, loader)` helper into the shared preview seam; have the three components call it.

3. `apps/tauri/src/features/kanban/hooks/useKanbanBoard.ts:17-81`, `calendar/hooks/useEventCalendar.ts:17-77` — **shrink** · document load/autosave hooks — **Strong**
   The two hooks are byte-identical modulo type/command names (60+ lines each; each doc-comment cites the other as "the pattern"), so fixes like load-failure-unblocks-UI must be applied twice.
   *Fix:* one generic `useDocumentModel<T>(readCmd, saveCmd)` in `@workspace/views` next to `useDebouncedDocument`; each feature hook shrinks to a ~10-line config call.

4. `apps/tauri/src/features/plugins/store.ts:36,86-94` + `hooks/usePlugins.ts:9-11` — **delete** · plugin host/adapter — **Strong**
   `store.runCommand` is dead — its only exposure is `usePlugins`' roster field, whose sole consumer types the context as `CommunityPluginRoster` (which omits `runCommand`) while the live path is `shared/usePluginBridge.tsx:62`, which duplicates the same `runPluginCommand` + error handling.
   *Fix:* delete `store.runCommand` and the hook field; keep the bridge's `runCommand` as the single path.

5. `apps/tauri/src/features/export/store.ts:50`, `templates/lib/split-frontmatter.ts:13` (same class: `features/graph/lib/excerpt.ts:7`) — **locality** · frontmatter detection — **Worth exploring**
   Three divergent hand-rolled `/^---\n[\s\S]*?\n---/` variants, none CRLF-safe while the Rust authority explicitly is (`crates/basalt-parser/src/frontmatter.rs:159`, `crlf_safe` test :346) — a CRLF template's frontmatter is not hoisted; export's `hasFrontmatter` gate silently disables include-properties on CRLF notes.
   *Fix:* one exported CRLF-safe `splitLeadingFrontmatter`/`hasLeadingFrontmatter` in `@workspace/editor` next to `syntax/frontmatter.ts`, used by both features.

6. `apps/tauri/src/features/canvas/components/AssetPickerModal.tsx:44-79` — **locality** · asset picker vs asset store — **Worth exploring**
   The canvas picker re-implements assets' fetch (duplicating `assets/lib/assetIPC.ts:11`) and filter (`file_name OR rel_path`) while `assets/store.ts:71-115` `filterAssets` searches `file_name` only — same data, two filters with divergent search semantics, forced apart because features may not import each other's logic.
   *Fix:* move fetch+filter into a shared/packages helper both features call.

7. `apps/tauri/src/features/kanban/components/Card.tsx:57,62`, `CardPreview.tsx:17,18`, `KanbanArchive.tsx:69`, `KanbanPreview.tsx:22,216` — **locality** · kanban board card display — **Worth exploring**
   Two parsing rules copy-pasted across four components — the block-id strip regex (×4) and the done predicate (×3) — and the strip diverges from the Rust authority `extract_block_id` (`crates/basalt-kanban/src/parse/metadata.rs:5-21`) which requires a preceding space, so `title^id` is stripped in one place and kept in the other.
   *Fix:* one `displayTitle(card)`/`isDone(card)` helper exported from `kanban/lib/board.ts` (already the feature's mutation authority), used by all four.

8. `apps/tauri/src/features/export/store.ts:48-56`, `export/lib/pdf.ts:13,144` — **test** · export feature + plugins store — **Worth exploring**
   The pure logic that gates export options (`detectFeatures`) and PDF output (`buildPrintStyles`, `sanitizeFileName`) is module-private; both features ship zero tests while sibling features (assets, calendar, kanban, canvas, tasks, templates) all test their libs.
   *Fix:* move `detectFeatures` to `export/lib/`, export the pdf helpers, test them through those interfaces.

## 5. Shared + app-shell

1. ~~`apps/tauri/src-tauri/src/commands/boot.rs:22-204` — **locality** · boot readiness handshake~~ — **FALSE at HEAD** *(advisor-verified)*
   ~~The five ADR-054 devices are all still live…~~ `5e0b935c` shipped the `BootStage` enum. `grep` for `treePublished|tree_published|cache-ready` returns zero `.ts/.tsx` hits; `Boot.tsx:20-22` hydrates on `vault::stage`; `commands/vault/mod.rs:84-98` reads `state.cached_tree_bytes`. There is no PREBOOT, no one-shot consume, no 2 s timer, no `treePublished` prop drill to delete. **Do not re-land ADR-054.**

2. `apps/tauri/src/shared/resolveLeafType.ts:24-46` — **locality** · leaf-kind resolution — **Strong** *(advisor-verified)*
   The extension→kind map exists in three FE copies that already diverge — `packages/ui/src/lib/paths.ts:87-127` predicates, `app-shell/registrations.ts:204-247` (drawing misses `.drawing.md` at 229; kanban/calendar `extensions:[]` at 236/243), and per-test fixtures (`shared/resolveLeafType.test.ts:23-27` registers `.drawing.md`, production does not) — so callers that bypass `resolveLeafType` and use `leafRegistry.leafTypeForPath` directly (`features/tabs/store/core/open.ts:154,251`, `search/components/SearchModal.tsx:88`, `bookmarks/components/BookmarkIcon.tsx:26`) silently resolve `.drawing.md`/`.kanban.md`/`.calendar.md` to `"markdown"`.
   *Fix:* make the registry table the single source (fix its extension lists, resolve registry-first); derive/retire the predicate and test copies.

3. `apps/tauri/src/shared/commands/devBenchmarks.ts:46-360` — **leak** · bench report-writing vs `benchServices` — **Strong**
   ADR-045's declared "only Tauri-touching seam" (`shared/benchmarks/services.ts:1-10`) is bypassed by five separate report writers — `devBenchmarks.ts:54,172,287,321,357` (two local helpers + three inline invokes), `shared/benchmarks/noteOpen.ts:90`, `features/graph/lib/trace.ts:87`, `app-shell/tti.ts:394` — plus `features/graph/lib/benchmark.ts:123` calling `invoke("set_workspace_key")` directly from a spec.
   *Fix:* add `writeReport` (and workspace-key reset) to `BenchServices`; route all eight call sites through `services.ts`.

4. `apps/tauri/src/app-shell/Shell.tsx:214-219` — **leak** · `renderLeaf` leaf-capability derivation — **Worth exploring**
   Shell re-decides per leaf type which chrome capabilities apply (`canRename = canvas|drawing|kanban`, `canToggleMode = markdown`) instead of reading capability flags off the leafRegistry descriptors it already consults, so adding a renameable leaf means editing the shell.
   *Fix:* carry `canRename`/`canToggleMode` flags in the leafRegistry descriptors registered in `registrations.ts`.

5. `apps/tauri/src/app-shell/Overlays.tsx:83-124` — **shallow** · `Overlays` — **Worth exploring**
   Its 42-line `OverlaysProps` restates hand-picked subsets of the context (contextMenu/mutations/controller/callbacks) that Shell plumbs from `useAppContext()` even though `Overlays` renders inside `AppProvider` — the interface is nearly as large as what the module consumes.
   *Fix:* have `Overlays` read `useAppContext()`/`useWorkspaceActions()` directly; shrink props to genuinely external inputs (previewDeps, taskModal).

6. `apps/tauri/src/shared/useWorkspace.ts:197-300` — **locality** · rename transactions — **Worth exploring**
   Two near-identical copies of "invoke `rename_note` → `refreshTree` → `updateTabPaths` → map errors to `{ok,error}`" live in one file (tree path incl. moved handling, inline-title path).
   *Fix:* extract one rename-and-repoint helper; both entry points call it.

7. `apps/tauri/src/app-shell/Ribbon.tsx:48-155` — **locality** · ribbon item list — **Worth exploring**
   Ribbon re-declares name/icon/command-id metadata that already lives in `viewRegistry`, calls `openView("graph",…)` directly instead of executing the existing `graph:open` command, and hardcodes `activeId = rightCollapsed ? null : "backlinks"`.
   *Fix:* derive dock-linked ribbon entries from `viewRegistry` + `commandService.execute`, leaving only the curated id order in the file.

8. `apps/tauri/src/shared/useShellCommands.ts:22-81` — **shrink** · shell command registration effect — **Worth exploring**
   The nine command ids are written three times (register/unregister/deps) and the deps include `ws.controller.*` callbacks recreated every render, so every Workspace render unregisters/re-registers all nine — unlike `shared/commands/editorCommands.tsx:335`, which registers once and resolves the active editor at execution time.
   *Fix:* register once at module scope (or from one id→handler table) with execution-time resolution through `useAppContext`.

## 6. Packages + plugins

1. `packages/commands/src/service.ts:29-45` + `packages/keybindings/src/keybindings.json:17-30` — **locality** · command registry / keybinding command-id contract — **Strong** *(advisor-verified)*
   `commands.json` is documented as "source of truth for ids" but 9 keybinding targets (`editor:bold`, `editor:find`, `editor:paste-formatted`, `editor:copy/cut/paste`, `editor:replace`, `editor:select-all`, `editor:italic`) don't exist in it — they register via the silent `register()` bypass at `apps/tauri/src/shared/commands/editorCommands.tsx:335` with inline metadata, while `registerCommand()` warns on unknown ids; two registration paths, zero compile-time link between keybinding command strings and the registry.
   *Fix:* collapse to one registration path (full metadata on `register()`, type-check keybindings against the registered id union); delete the `commands.json` gate or the bypass.

2. `packages/keybindings/src/keybindings.json:41-56` — **delete** · canvas entries — **Strong** *(verified)*
   Three bindings gated on `when:"canvasFocused"` can never fire — no code anywhere calls `setContext("canvasFocused", …)` (only `editorFocused` and `modalOpen` have producers); the canvas deletes via ReactFlow's own `deleteKeyCode` (`CanvasView.tsx:136`). Dead config masquerading as active bindings.
   *Fix:* delete the three entries (or wire a canvas focus producer if they were meant to work).

3. `packages/commands/package.json:11` + `packages/commands/src/service.ts:71-73` — **delete** · `CommandService` — **Strong** *(verified)*
   `zustand` is a declared dependency of `packages/commands` but nothing in the package imports it; `getMetadata()` (returns static JSON verbatim) has zero callers repo-wide.
   *Fix:* drop the dep and the method.

4. `packages/keybindings/src/hotkey-parser.ts:36-52` + `keybinding-service.ts:231-234` — **shallow** · hotkey parser — **Worth exploring**
   The documented interface promises Cmd/Meta = Meta-only and Ctrl = Ctrl-only, but the implementation maps cmd, meta, and ctrl onto one `cmdOrCtrl` boolean matched as `event.ctrlKey || event.metaKey` — the interface promises distinctions the implementation cannot express; latent only because the Hotkeys UI normalizes recordings to CmdOrCtrl while `setCustomBinding` accepts raw strings.
   *Fix:* encode separate meta/ctrl flags in `ParsedHotkey` and match them, or delete the false doc and reject non-CmdOrCtrl modifiers at `setCustomBinding`.

5. `packages/graph/src/renderer/sim.ts:129-175` — **test** · `GraphSim` build math — **Worth exploring**
   The golden-spiral seed, per-node degree/mass, and CSR offset construction are pure `Float32Array`/`Int32Array` computations but live inside `build()` interleaved with GL texture/FBO allocation, so a package with zero tests cannot exercise them headlessly.
   *Fix:* extract seed/degree/CSR as pure functions next to `DEFAULT_SIM_PARAMS`; add a small headless test; leave force kernels in shaders.

6. `packages/editor/src/block-widgets/dql-widget.ts:1-40` vs `task-query-widget.ts:1-25` (+ `editor-groups.ts:168-180`) — **locality** · block-widget query widgets — **Worth exploring**
   Two parallel query-widget systems (~2,700 lines task-query-* vs ~550 dql-*) each hand-wire the same lifecycle — bounded cache, `escapeHtml`, render-mode facet, code-toggle-button, `openLinkFacet`, theme merge, facet injection into `blockWidgetsFor` — so any lifecycle change must be made twice.
   *Fix:* extract one `createQueryBlockWidget` kernel owning cache/facet/toggle wiring, leaving only the distinct parsers and HTML renderers per system.

7. `packages/views/src/preview-registry.ts:15-35` — **shallow** · `PreviewRegistry` — **Speculative**
   A `Map` with register/unregister/get/getAll exposed as a class — interface ≈ implementation; unlike its siblings (`ViewRegistry` has listeners, `LeafRegistry` has plugin-aware teardown) it adds no behavior, the third copy of the "same pattern as CommandService" comment in one package.
   *Fix:* fold it into the search-preview consumer as a plain `Map`, or give it the same listener/warn behavior its siblings have.

8. `packages/keybindings/src/when-parser.ts:30-254` — **yagni** · when-clause parser — **Speculative**
   A hand-rolled tokenizer + recursive-descent parser for comparisons, strings, `&&`/`||`/`!`, and parens, while every production when-clause is a bare boolean ident (`editorFocused`, `modalOpen`, `canvasFocused`) — the grammar's language features are exercised only by its own tests.
   *Fix:* replace with a bare-flag evaluator (ident → truthiness); re-add grammar operators when a real clause needs them.

---

## Cross-cutting pattern

The recurring failure mode is **one decision, N implementations** — the exact class `9e7841d2` (five divergent tokenizers → one `extract_metadata`) and `d223303c` (two batch loops → one `feed_tantivy`) already fixed. Current instances, by decision:

| Decision | Copies | Where |
|---|---|---|
| Task grammar / signifier rules | 2 (+kanban variant) | `basalt-task` vs `basalt-parser/task_scan` vs `basalt-kanban` |
| Frontmatter detection | 3 FE + 1 Rust | export, templates, graph, `basalt-parser` |
| Tab title from path | 5 | Graph, ids.ts, AppProvider, useWorkspace, QuickSwitcher |
| Leaf-kind from extension | 3 (+test fixture) | paths.ts, registrations.ts, resolveLeafType.test.ts |
| Plugin write contract | 4 | common.rs, ports/vault.rs, watcher.rs, +2 handle mirrors |
| Search result channels | 3 | search/store.ts |
| Preview load pipeline | 3 | canvas/kanban/drawing previews |
| Document load/autosave | 2 | kanban, calendar |
| Rename transaction | 2 | useWorkspace.ts |
| Block-widget lifecycle | 2 | dql-widget, task-query-widget |
| Debounce timer | 4 | QuickSwitcher, SearchModal ×2, DockSearch |
| Kanban card display rules | 2 rules × 4 components | Card, CardPreview, KanbanArchive, KanbanPreview |
| Asset fetch+filter | 2 | canvas AssetPickerModal, assets store |
| Task status from marker | 2 | tasks/commands.ts, editor/task-signifiers.ts |

*(Boot readiness removed from this table — `5e0b935c` collapsed it to one `BootStage`.)*

## Doc drift found during audit

- `docs/CURRENT_WORK.md:137` — §1e claims `config::last_vault_path_from_disk()` is dead code; it was deleted in `d8c0e814` (see Rust core #8).
- `AGENTS.md` architecture listing says features/ has "15 folders" and omits `features/bookmarks/` (10 files, 1,005 lines — exists on disk, has a `BookmarkIcon` consumer cited in shared/shell #2).

## Suggested order (corrected)

1. **Rust core #1** — `feed_tantivy` search-correctness bug. Only provable user-visible correctness bug: files added while closed invisible to fuzzy search; reindex never purges deleted files' tantivy docs.
2. **Quick dead-code deletions** (all `delete:` Strong items) — verified zero-caller: `buildSearchIndex`, `getMetadata`, `canvasFocused` bindings, `statusFromMarker`, `store.runCommand`, `start_fused_indexing` stale docs.
3. **One-decision cleanups** — task grammar parity (via `basalt-types`, not `basalt-task`), tab-title `label()`, leaf-kind registry authority, frontmatter CRLF-safe helper, search channel factory.
4. **Testability extractions** — watcher refresh decision, GraphSim build math, export lib.

## Verification status

- **Advisor-verified at HEAD** (2026-10-10, `reviewDoc` agent, 15m49s): 17 of ~20 Strong claims reproduce with byte-exact line numbers. Six corrections applied: stale-snapshot warning, Rust core #3–#6 marked stale/false, shared/shell #1 marked false, crates #1 dependency-direction fix, crates #3 "existing date utils" correction.
- **Session-verified** (repo-wide greps): `buildSearchIndex`, `getMetadata`, `canvasFocused`, `statusFromMarker`, `last_vault_path_from_disk` — zero callers / no producer / deleted symbol.
- All other findings are auditor-reported with file:line evidence; spot-check before acting on any of them.
