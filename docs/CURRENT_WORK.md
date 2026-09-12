# Current Work — Session Handoff

> Point a new session at this file: _"Read docs/CURRENT_WORK.md and continue."_
> Foundation docs (AGENTS.md, CONVENTIONS.md, docs/adr/018) auto-load; this file
> only tracks the active workstream. Delete/rewrite freely — it's a scratchpad
> with authority only over "what are we doing right now".

---

## Completed: Native Kanban board (ADR-050) — Obsidian kanban-plugin compat

**Shipped this session (2026-09-12), one commit per phase:**
`033e2e3` (crate) · `a841b00` (routing+IPC) · `27376c8` (leaf UI) ·
`01abae2` (DnD) · `8cb9908` (settings/polish) · verification/docs.

A board is a markdown note with `kanban-plugin: board` frontmatter → routed by
marker-authoritative leaf routing (ADR-047 pattern) to `features/kanban/`,
backed by `crates/basalt-kanban` (lossless, byte-identical round-trip
parse/serialize; 15 Rust tests incl. 12-fixture round-trip harness, plus 23
vitest mutation tests). Highlights:

1. **Phase 1** — `crates/basalt-kanban`: grammar-matrix fixtures, verbatim
   line model (`LaneEntry` = Card|Raw), WIP limits, archive section.
2. **Phase 2** — `resolve_note_kind` folds `is_drawing_file`;
   `commands/kanban.rs` (`read_kanban` / `save_kanban` /
   `create_untitled_kanban`), atomic_write_file + resolve_vault_path shared
   plumbing; `kanban:create-board` + `kanban:open-as-markdown` commands.
3. **Phase 3** — `features/kanban/` leaf: react-virtual horizontal lanes,
   autosave (450 ms debounce + flush on unmount, `useCanvasPersistence`
   pattern), inline card edit, raw-line separators.
4. **Phase 4** — @dnd-kit multiple-containers DnD (`hooks/useKanbanDnd.ts` +
   `lib/dnd.ts` id/layout/commit helpers — cards sort-in-lane, cross-lane,
   lane reorder, DragOverlay preview, keyboard sensor; reworked 2026-09-12
   over the hand-rolled pointer session: WebKitGTK kills HTML5 drag, not
   pointer events).
5. **Phase 5** — session-scoped board prefs (new-card position, lane width,
   hide dates/tags) via settings popover; card hover menu (archive/delete);
   collapsible Archive panel (restore to first lane / delete permanently).
6. **Phase 6** — `features/kanban/lib/board.test.ts` (23 mutation tests);
   `cargo test --workspace` + `bun run lint` + `bunx tsc --noEmit` all green.

Known decision: board-`@date`s are display-only in task metadata (Basalt
signifiers are emoji dates; the fused `task_scan` won't parse `@MM-DD`).
`%% kanban:settings` codeblock is read-only verbatim in v1.
**DnD rework (2026-09-12):** hand-rolled pointer DnD replaced with @dnd-kit
(`@dnd-kit/core` + `@dnd-kit/sortable` + `@dnd-kit/utilities`) — fixes the
cross-lane drop + card-vanishes-on-drag bugs (DragOverlay keeps the dragged
card in the layout; commit math in `lib/dnd.ts` maps final card order to
entry-index mutations, no-op drop-back guards). Board keeps its perf model:
zero IPC during drag (pure CSS transforms + id-list reorder), ONE mutation +
debounced Rust save on drop.
**Deferred (not superseded):** *Rust acceleration (batched IPC)* — the
cross-vault task dock (ADR-048 §8) + `board_snapshot` batched IPC is the real
vehicle for it; the leaf delivers only per-file batched IPC. See Backlog.

---

## Other active workstreams

1. **Benchmark & ADR-040-046 gate verification** — implementation source-verified
   (2026-09-09, table below); measurement ongoing: full Criterion baseline
   (`docs/performance-baseline.md`), per-ADR gate check, then ADR-046 remainder
   (fused progressive worker, search banner + graph progress, Tier-2 cache).
   Task-query gates (ADR-048 §14.2) closed separately — `basalt-task` benches
   landed `3f6f618`.

   | ADR | Gate | Status |
   | --- | --- | --- |
   | 040 typing latency | p95 ≤ 2.0 ms @ 100 KB | ⏳ optimizing & benchmarking |
   | 041 zero-AST parser + SIMD | >500k notes/s @ 25k | ❓ unverified |
   | 042 parallel indexing + cache | ≤250 ms cold / ≤15 ms warm @ 25k | ⏳ unverified |
   | 043 full-text + fuzzy search | switcher < 16 ms | ❓ unverified |
   | 044 graph WASM force sim | graph_step 25k ≤ 16.6 ms | ✅ 13.70 ms + binary IPC wired |
   | 045 DQL engine | sub-15 ms @ 25k | ⏳ top-K heap selection implemented |
   | 046 two-tier boot | ≤60 ms cold / ≤20 ms warm | ⏳ implemented, measuring |

2. **Clipboard Phase 5–6** — complete (ADR-049, see Recently completed).
3. **Rust test parity (ADR-030 Phase 5)** — planned, not started:
   wasm-bindgen tests for `frontmatter-wasm` + `graph-wasm`; inline unit tests
   for `basalt-tables` engine/expr internals.
4. **Pending (coordinate with user):** `test/editor-testing` render-mode fix +
   table fix (untracked `render-mode.ts`) — not part of Rust commits.

## Backlog (not started)

- **Rust acceleration (batched IPC)** — listed ⏳ in AGENTS.md.
- **Plugin host (ADR-018 Phase 5)** — do not build before phases 1–4.

## Recently completed (2026-09-11 → 12, all committed)
- **Native Kanban board (ADR-050)** — obsidian-kanban-plugin-format-compatible
  board leaf, shipped in 6 phase commits `033e2e3`…`8cb9908` + this phase's
  verification commit: `crates/basalt-kanban` (lossless round-trip),
  marker-routed leaf with autosave, hand-rolled pointer DnD (sort/cross-lane/
  lane-reorder), settings popover + card menu + archive panel, 23 vitest
  mutation tests. See the completed section at the top.

- **Browser repro harness (debugging tool)** — deterministic headless-Chromium
  harness for editor scroll/layout/geometry defects:
  `packages/editor/tests/browser/` (`repro.ts` matrix, `scan.ts` fold-glue
  verdicts, `run.sh` one-command runner) + recipe doc
  [`docs/browser-repro-harness.md`](./browser-repro-harness.md). Validated the
  `</>` code-toggle scroll-jump fix end-to-end: every in-body collapse is
  fold-glued (≤4 px), near-bottom collapse is accepted CM-native clamp.
  **Harness files are currently untracked — commit on request.**
- **Kanban DnD rework** — @dnd-kit multiple-containers drag replaces the
  hand-rolled pointer DnD (ADR-050 §2.5): cross-lane card drops + lane
  reorder fixed (cards no longer vanish — DragOverlay + dim-in-place), id
  map → entry-index commit with drop-back no-op guards, keyboard sensor,
  drag affordances (grip icon, hover shadow), `CardPreview`/`LanePreview`
  overlays; 27 → 35 vitest tests.
- **Kanban drag UX pass (2026-09-12)** — pointer-following collision
  (`pointerWithin` → `rectIntersection` fallback; rect-corner `closestCorners`
  lagged the `over` flip by half a card, so the target column only lit up
  after dragging past its edge), column highlight derived from over
  membership (`dnd.overLaneId` ring — fires when hovering ANY card in the
  lane), per-card `isOver` ring, board centered (`mx-auto` + left border),
  settings moved to a floating bottom-right button (toolbar + its separator
  removed).
- **Task query perf campaign** — ADR-030/041/045/046/048 optimizations on
  `basalt-task`: off-main-thread queries, Schwartzian sort, top-K LIMIT, fused
  push-down, O(1) line numbers, single-flight dedup, allocation-free filters.
  Criterion 25k gates closed: collect_all 41.5 ms / panel_query 8.5 ms
  (< 50 ms). Commits `1376b37` … `3f6f618`.
- **Clipboard phases 1–4** — see ADR-049 + top section (`573917a`/`8ac8a9c`).
- **CSS-drawn task checkboxes** (`03f03a2`) — shared `styling/task-checkbox.ts`
  per-status glyphs via `--sat-*`, inline widget + DQL rows.
- **ADR-047 Excalidraw format adoption** — all 6 phases + `features/drawing/README.md`,
  WebKit dark-mode shim (`8e93aae`).
- **Calendar sidebar** (`980ddfc`) — shadcn dock, Rust `calendar_activity`
  batch scan, `calendar:open-today`.
- **UI primitive migration** (`0eb14ef`) + CI/format pass (`86d36fb`).
- **Drawing image-paste fallback** (`a89e2ca`) — guarded `onPaste` in
  `ExcalidrawWrapper`: when Excalidraw finds no image on the paste event
  (WebKitGTK dataTransfer, WebKit bug 218519), probe the OS clipboard via a
  new `LeafServices.readPasteImage` seam and re-inject as a synthetic paste
  through Excalidraw's own document handler (centering/dims/selection/undo).
  Plugin RGBA is re-encoded to PNG via canvas in `features/drawing`;
  `ReadImageResult.encoded` now carries its MIME.
- **Clipboard Phase 5–6 (ADR-049)** — shipped 2026-09-12. Files & Links
  `defaultPasteMode` (smart/keep/plain) + `pastedUrlMode` (always/smart/never)
  drive the unified paste pipeline; smart paste wraps a URL pasted over a
  selection as `[text](url)` (paste-extension step 4, EditorController
  `urlLinkFormatter`); `save_attachment` gained the `subfolder` mode
  (`a89e2ca`, a note at vault root falls back to the global attachment
  folder) completing `same_folder`/`subfolder`; settings spec `filesLinks.ts`.

## Release / CI pipeline (handoff-critical)

Release workflow factors (triggers, GitHub Free cost model, macOS-tag-only
rule, version sync, wasm regen, deliberate gaps) are codified in
[`docs/RELEASE.md`](./RELEASE.md). **Any agent doing release or CI work MUST
read it first** — especially: macOS builds only on `v*` tags + manual dispatch;
never add macOS to per-push triggers; sync version across `tauri.conf.json`,
`src-tauri/Cargo.toml`, and `apps/tauri/package.json`; regenerate + commit
WASM before tagging.

## Task management — remaining open decisions

ADR-048 shipped (kanban excluded); `basalt-task` crate + full perf pass done,
icons decided (SVG glyph set over emoji, emoji stays the data format — ADR-048
§17). Open for next session: kanban return?, icon authorship/license + manifest
+ default setting, task-line wikilinks indexing, parse-vs-ignore the 5
unparsed signifiers.

## Previous Work (completed, for context)

See git log (all merged to main): calendar sidebar, ADR-047 Excalidraw compat
(all 6 phases), task perf campaign + `basalt-task` crate, clipboard pipeline
phases 1–4 (ADR-049), CSS-drawn task checkboxes, UI primitive migration
(`0eb14ef`), CI/vitest/clippy/format pass (`86d36fb`), native task management
(ADR-048), Rust crate quality-hardening (ADR-030), settings system (ADR-037),
file decomposition (ADR-038), templates + dailies (ADR-036), split pane layout
tree (ADR-032), infinite canvas (ADR-035), embed rendering (ADR-034), file
drag-and-drop, ADR-039 mermaid/math, ADR-023 inline title + rename,
typing-latency campaign (ADR-019/020, p95 = 3.10 ms @ 100KB), graph view
(ADR-021), DQL query engine (ADR-027/028).