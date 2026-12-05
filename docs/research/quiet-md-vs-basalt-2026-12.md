# Quiet (`quiet-md`) vs Basalt: Codebase, UI & Architecture Comparison

**Date:** 2026-12-04

**Compared repositories:**
- `quiet-md` (`/home/pranav/Projects/quiet-md`) — Single-process Rust + GPUI desktop app (~90k lines of Rust, `fdl_core` + `quiet_md` + `quiet_cli`).
- `Basalt` (`/home/pranav/Projects/Basalt`, branch `feat/folder-base-v2`) — 3-process Electron + React/CodeMirror + Rust/N-API (`utilityProcess`) desktop app.

---

## Executive Summary

`quiet-md` and `Basalt` share a local-first, real-files-on-disk philosophy and a strong focus on sub-frame responsiveness, yet they make opposite architectural bets:

- **`quiet-md`** keeps the entire document model, editing engine (`editor::Core`), undo stack, storage (`Store`), SQLite data tables, and Excalidraw whiteboard in one UI-independent Rust crate (`crates/core`, `fdl_core`), rendered directly on the GPU via GPUI (`vello_cpu` fallback for dense boards). Because the GUI and CLI (`crates/cli`) share the exact same engine in-process or over disk locks, there is no IPC boundary inside the editor.
- **`Basalt`** isolates native indexing/search/vault work in a Rust `utilityProcess` (`crates/basalt-*` + `basalt-napi`) while keeping CodeMirror 6, React 19, Excalidraw JS, and `@xyflow/react` in the Electron renderer. This gives Basalt rich Obsidian ecosystem compatibility (`.md`, `.excalidraw.md`, `.canvas`, `.base`, DQL/Task widgets) and crash isolation, at the cost of IPC/state duplication and Chromium/JS overhead on large spatial canvases or rich-HTML clipboard paths.

> **Status (2026-12-05):** issue #285 landed the folder-base refinements in
> §1 rows 1–8 — aspect-accurate SVG, press/drop/arrival states, compact magnetic
> drag ghost, virtual-slot hit-testing with edge auto-scroll, WAI-ARIA keyboard
> cursor, in-place selection toolbar, collapsing breadcrumbs, and OS file drop.
> The TabStrip merge and *Recently Visited* sort remain out of scope.

Basalt recently ported `quiet-md`'s frosted folder cards in `feat/folder-base-v2`. This document captures:
1. **Concrete polish gaps** in Basalt's copied `folder-base` compared to `quiet-md`.
2. **High-ROI features** from `quiet-md` worth adopting in Basalt (starting with zero-IPC-cost wins like Rich HTML Copy and Writing Modes).
3. **Storage, concurrency, and safety gaps** uncovered in Basalt by side-by-side comparison.
4. **UI design system, performance, and verification practices** from `quiet-md` that complement Basalt's existing `Lens` / falsification-probe rigor.

---

## 1. Side-by-Side Audit: `folder-base` vs `quiet-md` Folder Pages

Basalt's `apps/desktop/src/renderer/features/bases/` (`FolderShape.tsx`, `FolderCard.tsx`, `NoteCard.tsx`, `CardsBody.tsx`, `ListBody.tsx`, `FolderToolbar.tsx`) successfully reproduces `quiet-md`'s 5:6 card proportions, 3-slot paper fan, frosted pocket blur, 2D FLIP + inner-zone drag, `@tanstack/react-virtual` grid/list virtualization, and live scaled note previews.

Comparing against `quiet-md`'s `src/folder_card.rs`, `src/folder_page.rs`, `src/folder_header.rs`, and `src/page_keys.rs` highlights eight areas to refine:

| Area | `quiet-md` Implementation | Basalt Current State & Refinement |
|---|---|---|
| **SVG corner distortion** | Pixel-exact squircle path builder (`r = 18`) in `src/folder_card.rs` | `FolderShape.tsx` uses `preserveAspectRatio="none"` on `viewBox="0 0 200 240"` and `0 0 108`, stretching corner arcs into ellipses when card aspect diverges from 5:6. Compute aspect-matched paths or CSS border-radius + clip. |
| **Spring & drop-arrival physics** | 4 coupled damped springs (`open`, `mouth`, staggered `papers[3]` `320→230→170`, `dip`) + `arrival: Spring<4>` sliding dropped notes into the front slot behind the glass (`folder_card.rs:65-93`). | `FolderCard.tsx` uses fixed CSS `200ms ease-out` transitions and reuses hover `--paper-fan` for `isDropTarget`. Add press dip, distinct drop-over mouth opening, and an arrival slide-in animation on drop. |
| **Carried drag ghost** | Note cards shrink to a `110×123` mini paper (`MINI_W × MINI_H`) that pulls `45%` magnetically toward hovered folder mouths and flies back on cancel (`folder_card.rs:28-31`). | `CardsBody.tsx` drags the full-size card (`scale(1.03) rotate(2deg)`), obscuring drop targets and lacking magnetic pull or cancel fly-back. |
| **Action pills & pocket contrast** | Circular pill buttons (`+`, `⋯`) scaling in on hover; pocket glass ramps `78% → 97%` opaque by `42%` height for high title contrast. | `FolderCard.tsx` uses transparent `ghost` icon buttons (`bg-transparent`) over `76% → 86%` glass, and calls `useFolderBaseActions` per card instead of lifting one callback to `CardsBody`. |
| **Virtualization vs drag & auto-scroll** | Reorder offsets apply smoothly; sidebar/list drags auto-scroll near viewport edges. | `CardsBody` (`overscan: 2`) snapshots only mounted `[data-grid-card-key]` DOM nodes (`gridDrag.ts`), risking lost targets when dragging across long grids, and lacks viewport-edge auto-scroll during drag. |
| **Grid keyboard navigation** | `src/page_keys.rs` implements a full WAI-ARIA grid/list cursor (`ArrowLeft/Right/Up/Down`, `Home/End`, `PageUp/Down`, `Enter/Space`, `F2`, `Shift+F10`). | `useFolderEntrySelection.ts` only handles `Escape`, `Cmd/Ctrl+A`, `F2`, and `Delete/Backspace` — no arrow-key grid cursor or `Shift+F10` menu trigger. |
| **Unified header & *Recently Visited* hold** | Single `48px` header (`folder_header.rs`) morphing into batch selection bar; `HELD` timestamp freeze prevents a clicked note from jumping under the cursor in *Recently Visited* sort. | Basalt stacks `TabStrip` + `FolderToolbar` + `FolderSelectionBar`, and lacks a *Recently Visited* sort with cursor-hold stabilization. |
| **External OS file drop tray** | `FileDrop` (`folder_card.rs:706+`) dims the grid, draws a breathing dashed squircle + pointer glow, and floats a tilting 3-paper glass tray (or drops straight into any hovered `FolderCard`). | `CardsBody` / `ListBody` have no OS file-drop overlay or folder-target drop handling. |

---

## 2. Design System & Shell Craft

### Design System Principles (`src/design/` vs `packages/theme` + `packages/ui`)

1. **affectUI Edges (0.5pt Shadow Ring vs 1px Border + Shadow)**:
   - `quiet-md` (`docs/design/DESIGN_SYSTEM.md`, `src/design/mod.rs:330-389`) enforces a strict rule: floating surfaces (`frame`, `toast`, `popover`, `dialog`) **never stack a 1px solid border on top of a box-shadow**. Instead they pair a `0.5pt` shadow ring (`shadow::ring`) with a soft drop shadow, reserving 1px borders strictly for interactive form controls (`Field`, `Checkbox`, outline `Button`).
   - Basalt's `DropdownMenuContent`, `DialogContent`, and `PopoverContent` currently combine `border-[var(--sat-layout-border)]` with Tailwind shadows (or none on `DialogContent`), creating double edges.
2. **Concentric Radius Derivation from One `R`**:
   - `quiet-md` derives every radius from `R = 12.` (`menu_row_r = R - 4`, `button_r / field_r / menu_r = R - 2`, `dialog_r / card_r = R + 4`, `toast_r = R + 8`), ensuring concentric nesting (`inner = outer - padding`) including scrollbars (`ends_for(r) = r + 1` in `src/design/scroll.rs`).
3. **Raised-Context Awareness & Glass Contrast**:
   - `src/design/base.rs` tracks `Raised` depth so ghost buttons inside cards/popovers automatically step up a tone, and `Button::on_wash()` keeps ghost buttons legible over sidebar hover washes.
4. **Live Component Gallery (`quiet_md --components`)**:
   - `src/gallery/` renders a standalone 14-page interactive component showcase with a Light / Dark / Side-by-Side switcher (`Scheme`), allowing instant visual verification across themes.
5. **Micro-Interaction Primitives**:
   - **Menu pointer grace** (`src/design/menu.rs`): `300ms` triangular pointer-grace corridor for diagonal mouse movement into submenus, single-highlight model, typeahead, and `MenuItem::switch` keeping menus open on toggle.
   - **Overflow-only scrollbar gutter** (`src/design/scroll.rs`): Hover-revealed `7px` thumb that reserves right-edge room (`ScrollBar::room`) *only* when overflowing so row trailing actions aren't occluded.
   - **Sonner-grade toast stack** (`src/design/toast.rs`): Stacks up to 3, expands & pauses timers on hover, deduplicates identical messages by moving to front and resetting the timer.

### Shell & Window Features Worth Adopting

- **Spring-Loaded Sidebar Hover-Open & Depth-Pulling Drag (`src/sidebar_drag.rs`)**: Dragging a file over a collapsed folder sweeps a `0.45s` (`DWELL`) progress fill across the row before auto-expanding it; horizontal pointer delta (`INDENT = 14px`) interactively selects drop nesting depth.
- **Quick Note Global Window (`src/quick_note.rs`)**: `Frame::Quick` (`640×800`, cascaded `+28px`, remembered separately from `Frame::Main`) bound to a global shortcut (`⌥ Space` on macOS).
- **Always-on-Top Toggle (`src/on_top.rs`)**: Lightweight, intentionally non-persisted per-window floating toggle (`NSFloatingWindowLevel = 3` / `HWND_TOPMOST`).
- **Sidebar Pinned Notes (`src/sidebar.rs`, `src/pin_drag.rs`)**: Collapsible pinned section anchored above the scrolling file tree with 1D drag reordering and undo.
- **Dynamic Breadcrumb Overflow (`src/app.rs:2180-2185`)**: Collapses leading breadcrumb segments into a `…` menu when header width `< 360px` rather than statically truncating with ellipsis.

---

## 3. Editor, Writing Modes, Tables/Bases & Clipboard/Import

### Editor & Writing Craft

1. **Rich HTML Copy on `editor:copy` (Immediate High-ROI Win)**:
   - In `apps/desktop/src/renderer/shared/commands/editorCommands.tsx:278-286`, `editor:copy` and `editor:cut` only run `document.execCommand("copy")` / `"cut"`, copying raw Markdown text even though `clipboardService.writeHtml` and `host_clipboard_write_html` already exist in Electron IPC.
   - Adopting `quiet-md`'s `crates/core/src/clip_html.rs` pattern — writing both `text/plain` and `text/html` (with local vault images inlined as `data:` URIs, plus raw image bytes for single-image copy) — makes Basalt symmetric with its already-strong `basalt-paste` HTML ingest.
2. **Writing Modes Triad + Text-Only Zoom**:
   - **Focus Mode (`src/focus.rs`)**: Chromeless writing (`Cmd+.` / `Ctrl+Shift+Enter`) hiding sidebars, tabs, and window controls with a hover-reveal top exit bar.
   - **Typewriter Mode (`src/typewriter.rs`, `docs/design/typewriter.md`)**: Keeps the active line at `50%` viewport height with half-viewport trailing bottom padding, while explicitly *skipping* centering on mouse clicks, non-collapsed selections, IME composing, and window/sidebar resizes.
   - **Paragraph Focus (`Cmd+Shift+F`)**: Dims inactive blocks and embedded widgets (images, code, tables, callouts) to `0.3` opacity with `150ms` cubic ease-out.
   - **Text-Only Zoom (`src/zoom.rs`)**: `Cmd+`/`-`/`0` and `Cmd+wheel` scaling *only* `--sat-editor-font-size` while anchoring the visible caret line (unlike Basalt's global `zoomLevel` UI scale).
3. **`/` Block-Insert Slash Menu on Basalt's `composer` Registry**:
   - Basalt already has `packages/editor/src/composer/` (`composerProviders`, `createSuggestionsPlugin`) for `[[` and `#`. Adding a `/` block-insert provider with IME-composing filter support and Pinyin/alias keywords (`src/editor/menus.rs`) dramatically improves block discovery.
4. **Margin Marquee Block Selection & Drag-Handle Reordering**:
   - Dragging in the left/right page margin (`src/editor/view.rs` `beside_column`) to select block ranges, and `⋮⋮` handle dragging (`src/editor/drag.rs`) with spring sibling displacement.
5. **Optional Auto-Localization of Pasted Web Images**:
   - `quiet-md`'s `adopt_pasted` / `adopt_remote` (`src/editor/image.rs`) automatically downloads pasted `http(s)` images into `.assets/` in the background and relinks undo history, whereas Basalt leaves non-allowlisted web URLs as unrendered `RemoteImageChipWidget` chips. Adding an opt-in preference to localize pasted web images eliminates expiring CDN URLs.
6. **Multi-App Auto-Discovery Importer**:
   - `src/import_sources.rs` scans standard locations for **Obsidian**, **Logseq**, **iA Writer**, **Typora**, and **SiYuan** libraries during onboarding (`crates/basalt-onboarding` currently only inspects `.obsidian/` inside an already-open vault).

### Tables & Databases (`DataTable` → Basalt `Bases`)

`quiet-md`'s `DataTable` (`crates/core/src/table/`, `src/table/`, `src/editor/datatable.rs`) stores `.sqlite` bases with 23 typed fields (including relational `Link`/`Lookup`/`Rollup` and `FieldType::Note` which opens a full live document editor inside a Record Detail side drawer) and inline `<datatable>` embeds with drag-resizable bleed width.

Basalt's `.base` system (`crates/basalt-bases/`, `features/bases/`) is already ahead on multi-view rendering (`Table`, `Cards`, `List`, `Kanban`) over plain Markdown/YAML. High-value ideas to bring from `quiet-md` into Basalt's File-Over-App `.base` model:
- **Record Detail Split Drawer**: Replace `CellEditor.tsx`'s small modal input with a slide-over drawer showing typed YAML frontmatter fields at the top and a live CodeMirror `EditorView` of the note body below.
- **Inline `![[file.base]]` Note Embeds** with drag-resizable bleed width (`datatable.rs` pattern).
- **Persisted Per-Column Widths** in `.base` view configs and **drag-to-reorder rows/columns** in `packages/editor/src/tables/`.

---

## 4. Core Architecture, Concurrency, Versioning & CLI

### Architectural Comparison

| Dimension | `quiet-md` | `Basalt` |
|---|---|---|
| **Engine Boundary** | `fdl_core` owns model, editing, undo, storage, sync, tables, and boards UI-free (`cargo test -p fdl_core`). | Domain crates (`basalt-*`) live in `utilityProcess` behind N-API; CodeMirror 6 + editor undo live in Electron renderer. |
| **Filesystem Abstraction** | `fdl_core::vfs` swaps `std::fs` for an in-memory `BTreeMap` FS in tests/wasm and checks macOS `SF_DATALESS` (`0x4000_0000`) to avoid triggering iCloud downloads. | Direct `std::fs` and `ignore::WalkBuilder` in `basalt-vault` and `basalt-napi`. |
| **Agent / CLI Seam** | `crates/cli` (`quiet`) shares `editor::Core` + `Store` directly: `outline` before `read`, `#3.1~k7f2` block refs, `quiet run` (sandboxed QuickJS atomic transactions), and `quiet mcp` (2 tools: `quiet`, `quiet_run`). | `scripts/agent/` is dev/`VITE_BENCH=1`-only over CDP (`window.__basaltAgent`), stripped from release builds. No end-user CLI or MCP server. |

### Concrete Safety & Concurrency Gaps Spotted in Basalt

1. **No Write-Time CAS in `write_note_resolved` (`crates/basalt-napi/src/commands/files.rs:231-262`)**:
   - `write_note_resolved` writes via `atomic_write_file` without verifying a baseline content hash (`rev`) against disk. Because `VaultWatcher` has a 100–400ms batch window, an external edit landing right before autosave can be silently overwritten.
   - *Recommendation*: Return `rev` (short SHA-256/BLAKE3) from `open_note`/`save_note`, pass `expected_rev` on save (returning a typed `Conflict` error if disk diverged), and consider surfacing a 3-way block merge (`crates/core/src/merge.rs` pattern) in `ConflictBanner`.
2. **Orphaned Recovery Keys & Unsafe `cleanup_assets`**:
   - `quiet-md` indexes `.quiet/history/<doc_id>/` by stable UUID and checks live docs, trash, history, SQLite tables, and unsaved undo buffers in `Store::unused_assets_at` (failing closed if any folder or iCloud placeholder is unreadable).
   - In Basalt, `rename_note`, `rename_path`, and `move_paths` migrate `folder_base` in `WorkspaceDb` but leave `FILE_RECOVERY_*` entries orphaned under old path keys, and `cleanup_assets` (`commands/assets/mod.rs`) does not scan `FILE_RECOVERY_TABLE` before deleting unreferenced assets.
   - *Recommendation*: Add `WorkspaceDb::migrate_recovery_paths` on rename/move, and treat assets referenced in `FILE_RECOVERY_TABLE` as live in `cleanup_assets`.
3. **Permanent Deletes & Non-Undoable Folder/File Moves**:
   - `apply_delete_paths` (`folders/mod.rs`) permanently unlinks files (saving `.md` text to `FILE_RECOVERY_TABLE`, losing `.canvas`/`.excalidraw`/`.base`/assets and hierarchy), and `move_paths` / `rename_path` / `rename_note` have no undo stack.
   - *Recommendation*: Add a `.basalt/trash/` store and a bounded `FileOpHistory` journal (`quiet-md`'s `FileDelta` / `apply_file_history` pattern) for undoable moves, renames, and deletes.
4. **Headless `basalt` CLI + Minimal `basalt mcp`**:
   - Basalt's pure-Rust crates (`basalt-vault`, `basalt-parser`, `basalt-search`, `basalt-bases`) could power a user-facing `basalt` CLI + `basalt mcp` (mirroring `quiet-md`'s 2-tool `quiet` + `quiet_run` pattern and `rev` CAS lock) so AI agents can edit vaults cleanly whether the desktop app is open or closed.

---

## 5. Performance, Memory, Whiteboards & Verification Tooling

### Performance & Memory Discipline
- **`quiet-md` strengths**:
  - **Idle-CPU probing (`tools/perf/idle_probe.py`, `docs/performance/idle-497.md`)**: Samples visible, hidden, multi-window, and external-burst CPU/RSS over minutes; eliminated a 2-second full-tree poll (10–15 ms → 0.26 ms via dir metadata stamps) and deep-row `f32` spring jitter (29% → 0.1% CPU).
  - **Memory discipline (`docs/MEMORY.md`, `src/big_alloc.rs`, `src/editor/image.rs`)**: Routes `>= 1 MiB` allocations directly to `mmap`/`munmap` so large decode/scratch buffers return to the OS immediately; streams PNG rows and IDCT-downscales JPEGs to display size; hollows uploaded GPU textures (`RenderImage::hollow`) with a 64 MiB / 30s offscreen eviction sweep (cutting an 8-photo folder page from 1,160 MB → 207 MB on macOS, 406 → 34 MB on Windows).
- **Basalt improvements**:
  - Extend `scripts/bench/memory-attribution.ts` with a `--idle-probe` mode (>= 65s visible + minimized + external-burst CPU/RSS sampling) to catch background rAF/timer/watcher leaks.

### Whiteboards (`features/drawing` & `features/canvas`)
- **`quiet-md`'s native Excalidraw port** (`crates/core/src/board/`, `src/board/render.rs`, `render_vello.rs`) scales to **10,000 shapes (32,420 elements)** at sub-16 ms pan/zoom/hover/drag via:
  - Automatic GPUI ↔ multithreaded `vello_cpu` backend switching at `>= 600` visible elements,
  - A lazy 256×256 spatial `HitIndex` (`canvas.rs`),
  - `Order` dirty-slice patching and `translate_element` drag translation without re-tessellation.
- **Actionable optimizations for Basalt**:
  - **`features/canvas` 1,000+ card scaling**: `memory-attribution.ts` notes canvas benchmarks can exceed 900s at 1,000 cards, and `CanvasView.tsx` currently recomputes `withCanvasRoutingObstacles(scene.nodes, scene.edges)` across all nodes/edges on node edits. Adopt `quiet-md`'s **256×256 spatial `HitIndex`** + per-edge cached obstacle routing (deferring offscreen edge re-routing until drag end).
  - **`features/drawing` pan/zoom & preview cost**: In `ExcalidrawWrapper.tsx`, gate `decorateWikiLinks` and `extractTransclusionFrames` on `sceneVersion` rather than running on every pan/zoom `onChange`; bound `DrawingPreview`'s `previewCache` (`Map`) by entry/byte budget.

### Testing & Verification Harness
- **Basalt leads** in structured agent instrumentation (`Lens` per-keystroke builds/ranges/docBytes, LoAF attribution, falsification-probe paired scorecards, `check:agent-docs`).
- **`quiet-md` practices to adopt**:
  1. **Randomized stateful editor/canvas fuzzing (`crates/core/src/editor/fuzz_tests.rs`)**: Deterministic `xorshift` sequences checking structural invariants after *every* step, serialize/parse round-trips every N steps, and full undo-to-start / redo-to-end equivalence — ideal for `packages/editor` (CM6 live-preview/tables) and `basalt-canvas`.
  2. **Pixel-diff refactoring guard (`tools/harness/compare.py`)**: Generalize `graph-parity-shot.ts` over `scripts/agent/screenshot.ts` to diff key UI surfaces (`canvas`, `drawing`, `editor`, `bases`, themes) across commits.
  3. **Packaged-binary smoke self-test (`src/selftest.rs`)**: A `--self-test <empty-dir>` runner against the packaged Electron binary to catch release-only failures (`.node` `dlopen` outside asar, Excalidraw font assets, restart persistence).

---

## 6. Where Basalt Already Leads

- **Obsidian ecosystem parity**: `.excalidraw.md` compressed-JSON shells, `.canvas` JSON Canvas v1.0 with live Markdown/embed cards and orthogonal A* routed edges, DQL and Task query widgets.
- **Paste & web-clip intelligence**: `basalt-paste` 4-lane classification (`Markdown`, `InlineHtml`, `SvgAsset`, `WidgetAsset`) with widget carving and AI source provenance.
- **Markdown-native `.base` views**: Working Table, Cards, List, and Kanban views directly over vault Markdown/YAML without a separate `.sqlite` store.
- **Theme engineering**: 38 OKLCH-seed themes verified at build time against 52 APCA contrast pairs and surface-depth `|ΔL*|` gates.
- **Performance attribution**: Falsification-probe discipline, hash-checked paired scorecards, and `Lens` per-keystroke diagnostics.

---

## 7. Prioritized Roadmap for Basalt

| Priority | Initiative | Impact | Effort |
|---|---|---|---|
| **P0** | Wire **Rich HTML Copy** (`editor:copy`) using existing `host_clipboard_write_html` | High | Low |
| **P0** | Fix **write-time CAS** (`expected_rev`) in `write_note_resolved` + migrate `FILE_RECOVERY_*` keys + guard `cleanup_assets` | High (Data Safety) | Medium |
| **P1** | Polish **`folder-base`** (SVG aspect/squircle fix, drop-mouth/arrival animations, compact magnetic drag ghost, grid arrow nav, edge auto-scroll) | High (UI Craft) | Medium |
| **P1** | Add **Writing Modes Triad** (`Typewriter`, `Paragraph Focus`, `Focus Mode`, `Text-Only Zoom`) + **`/` Slash Menu** on `composer` | High (UX) | Medium |
| **P1** | Optimize **`features/canvas`** obstacle routing (`HitIndex` spatial grid) + gate `features/drawing` `onChange` on `sceneVersion` | High (Perf) | Medium |
| **P2** | Add **Bases Record Detail Split Drawer** (live CM6 editor + frontmatter) + inline `![[file.base]]` embeds + persisted column widths | High | Medium–High |
| **P2** | Add **deterministic stateful fuzzing** (`packages/editor`, `basalt-canvas`), **`--idle-probe`**, and **packaged `--self-test`** | High (Reliability) | Medium |
| **P3** | Add **`.basalt/trash/` + `FileOpHistory` undo**, **spring-loaded sidebar hover-open**, **Quick Note (`⌥ Space`)**, and **headless `basalt` CLI / 2-tool MCP** | Medium–High | High |
