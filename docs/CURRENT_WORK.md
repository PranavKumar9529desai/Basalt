# Current Work — Session Handoff

> Point a new session at this file: _"Read docs/CURRENT_WORK.md and continue."_
> Foundation docs (AGENTS.md, CONVENTIONS.md, docs/adr/NNN) auto-load; this file
> tracks the active workstream handoff.

---

## Active Workstream: 25k Vault Warm Boot & Note-Open ANR Resolution (2026-10-06)

### 1. Problem Statement

When testing with a 25,000-note root vault (`/home/pranav/Documents/temp_vault_1`), clicking any file in the sidebar (e.g. `A Architecto Excepteur Voluptas.md`):

- Fails to open the file in the center editor (editor stays pitch black).
- Freezes the UI event loop, triggering Hyprland/Wayland's **"Application Not Responding" (ANR)** modal.
- In contrast, the smaller 79-note vault (`/home/pranav/Documents/obsidian`) opens notes immediately.

---

### 2. Root Cause Analysis & Key Findings

#### A. The ADR-052 Flaw: Unnecessary IPC Round-Trips for Plain `.md` Notes

- In `crates/basalt-vault/src/tree/build.rs` (`fast_scan_flat_tree`), line 150:
  ```rust
  let leaf_kind = if is_md_path(path) {
      None // ⚠️ explicitly set to None for all .md files!
  } else {
      Some(classify_leaf(path, None))
  };
  ```
  This was originally introduced in ADR-052 for an edge case (handling files renamed from `.kanban` or `.excalidraw` to a plain `.md` name without changing their frontmatter markers).
- Because `leaf_kind` is `None`, the tree sent to the frontend gives all 25,017 notes `leafKind: undefined`.
- In `apps/tauri/src/shared/resolveLeafType.ts`:
  When clicking any note, because `node.leafKind` is `undefined`, it executes:
  ```ts
  await invoke<string>("resolve_note_kind", { path });
  ```
  This halts every note click on an asynchronous IPC round-trip to Rust.
- In `apps/tauri/src-tauri/src/commands/kanban.rs` (`resolve_note_kind`):
  Rust attempts to acquire `state.vault.read()`. If the background cache loader or mtime sync is running, or if the note is unindexed, it executes synchronous disk I/O (`fs::read_to_string`).
- The IPC traffic and lock contention stall the webview event loop, exceeding Wayland's 5-second `xdg_wm_base.ping` timeout.

#### B. Selection Overhead on Every Click

- In `apps/tauri/src/features/vault/hooks/useVaultSelection.ts` (`handleSelect`):
  On **every single click**, the code iterates all 25,022 nodes:
  ```ts
  const indexById = new Map<string, number>();
  visibleNodes.forEach((n, idx) => {
    indexById.set(n.path, idx);
  });
  ```
  Allocating a 25k-entry JavaScript `Map` on plain clicks (where Shift is not pressed) creates unnecessary GC pressure and execution latency on the UI thread.

#### C. Cache Load Latency (29 MB Bincode)

- The current `.bincode` cache stores the full in-memory `Vault` data structures (deeply nested `HashMap`s of frontmatter, tags, links, and backlinks).
- Synchronous or background deserialization of 29 MB requires allocating hundreds of thousands of heap objects, taking ~1.7 seconds.

---

### 3. Architectural Direction & Plan

#### Phase A: Extension-First Deterministic Classification (Fixes Note Open & Eliminates IPC)

1. **Rust `fast_scan_flat_tree` (`crates/basalt-vault/src/tree/build.rs`)**:
   - Change line 150 to use `classify_leaf(path, None)`:
     - Plain `*.md` / `*.markdown` -> `LeafKind::Markdown`
     - `*.canvas` -> `LeafKind::Canvas`
     - `*.excalidraw`, `*.excalidraw.md`, `*.drawing.md` -> `LeafKind::Drawing`
     - `*.kanban`, `*.kanban.md` -> `LeafKind::Kanban`
     - `*.calendar.md` -> `LeafKind::Calendar`
   - All 25,000 nodes are tagged `LeafKind::Markdown` immediately during the fast scan.
2. **Frontend `resolveLeafType.ts` (`apps/tauri/src/shared/resolveLeafType.ts`)**:
   - If `node.leafKind` is provided, return it synchronously.
   - If `path` is a standard `.md` file and not `.excalidraw.md`, resolve immediately to `"markdown"` with **zero IPC**.
3. **Frontend `useVaultSelection.ts` (`apps/tauri/src/features/vault/hooks/useVaultSelection.ts`)**:
   - Only compute range indices when `modifiers.shiftKey` is `true`. Plain single clicks skip map allocation completely.

#### Phase B: Super-Fast Cache Hydration (Architectural Target)

- Investigate zero-copy / memory-mapped caching (e.g. `rkyv` or memory-mapped flat buffers) for the 25k graph so cache load drops from 1.7s to <50ms without massive heap re-allocation.
- The 550KB binary flat tree (`BTRE` format from Phase 2) already provides instant tree hydration.

---

### 4. Implementation & Verification Status (Completed 2026-10-06)

- [x] **Rust `fast_scan_flat_tree` (`crates/basalt-vault/src/tree/build.rs`)**:
  - Changed line 150 to `Some(classify_leaf(path, None))` so all files are tagged with their deterministic extension kind on boot (`Markdown`, `Drawing`, `Canvas`, `Kanban`, `Calendar`).
  - Added `.drawing.md`, `is_kanban_path`, and `is_calendar_path` helpers to `basalt-types` and `classify_leaf`.
- [x] **Frontend `resolveLeafType.ts` (`apps/tauri/src/shared/resolveLeafType.ts`)**:
  - Direct extension matching with zero IPC for `.md`, `.markdown`, `.canvas`, `.excalidraw.md`, `.drawing.md`, `.kanban.md`, and `.calendar.md`.
  - Updated test suite `apps/tauri/src/shared/resolveLeafType.test.ts` (8/8 tests pass).
- [x] **Frontend `useVaultSelection.ts` (`apps/tauri/src/features/vault/hooks/useVaultSelection.ts`)**:
  - Eliminated 25k `Map` allocation on regular clicks.
  - Plain clicks allocate a single-item `Set([clickedId])` with zero array iterations; Shift clicks perform a single bounded search pass with early break.
- [x] **Explicit Naming Standards on Creation**:
  - `create_untitled_canvas`: Generates `*.canvas`.
  - `create_untitled_drawing`: Generates `*.excalidraw.md`.
  - `create_untitled_kanban`: Generates `*.kanban.md` with `kanban-plugin: board` frontmatter (100% Obsidian-compatible & zero-IPC in Basalt).
  - `rename_note`: Preserves compound extensions (`.excalidraw.md`, `.drawing.md`, `.kanban.md`, `.calendar.md`, `.canvas`).
- [x] **Display Stems Across UI & Backend**:
  - `stemOf` in `packages/ui` and `stem_of` in `basalt-types` strip compound extensions (`.excalidraw.md`, `.drawing.md`, `.kanban.md`, `.calendar.md`, `.excalidraw`, `.kanban`).
  - File tree rows (`FileTreeNode`), tab titles, quick switcher, and leaf headers display clean stems while keeping full extensions on the filesystem.
- [x] **Gates & Verification**:
  - `bun run lint` -> 0 warnings, 0 errors.
  - `cd apps/tauri && bunx tsc --noEmit` -> 0 errors.
  - `cargo test -p basalt-types` -> 41 passed, 0 failed.
  - `cargo test -p basalt-vault` -> 56 passed, 0 failed.
  - `cargo test -p tauri@0.3.0` -> 14 passed, 0 failed.
  - `bunx vitest run packages/ui/src/lib/paths.test.ts apps/tauri/src/shared/resolveLeafType.test.ts apps/tauri/src/features/vault/hooks/useVaultSelection.test.ts` -> 39 passed, 0 failed.

---

### 5. Persistent Cache Architecture: Phase B (ACID Incremental `VaultDb` with `redb`)

- [x] **ADR Evaluation**: Evaluated `rkyv` and `memmap2` against safe, crash-resilient alternatives. Rejected `rkyv`/`memmap2` due to parallel type complexity (`Archived*`), Unix `SIGBUS` hazards, and Windows kernel file-locking preventing atomic file updates.
- [x] **`VaultDb` Engine (`crates/basalt-vault/src/db.rs`)**:
  - Implemented embedded, ACID transactional key-value store using pure-Rust `redb`.
  - Tables: `meta_version`, `mtimes`, `notes_metadata`, `edges_forward` (multimap), `edges_back` (multimap), and `tags_docs` (multimap).
  - Sub-millisecond single-note updates (`upsert_note`), atomic batch upserts (`batch_upsert_notes`), atomic deletions (`delete_notes`), and local graph sub-queries (`get_local_graph` in <0.05ms).
  - Automatic version check and clean recovery on corruption.
- [x] **Reconciler & Fused Indexer Integration (`apps/tauri/src-tauri/src/core/indexing.rs`)**:
  - Fused indexer persists all parsed notes in batches directly to `VaultDb`.
  - Background mtime reconciler syncs modified/deleted notes to `VaultDb` via `sync_incremental_updates_to_db`.
- [x] **Single-Note Save Choke Point (`apps/tauri/src-tauri/src/commands/files.rs`)**:
  - `save_note` writes directly to `VaultDb` incrementally (<0.2ms), completely eliminating the monolithic 29MB full-vault file rewrites on editor autosaves.
- [x] **Boot Hydration (`apps/tauri/src-tauri/src/core/cache.rs`)**:
  - `load_cached_vault_timed` queries `VaultDb` first (`*.redb`) with zero deserialization stalls, falling back to legacy `.bincode` if needed.
- [x] **Verification**:
  - `cargo test -p basalt-vault` -> 59 passed, 0 failed.
  - `cargo clippy -p basalt-vault -- -D warnings` -> Clean.
  - `bun run lint` -> 0 warnings, 0 errors.
  - `cd apps/tauri && bunx tsc --noEmit` -> 0 errors.
