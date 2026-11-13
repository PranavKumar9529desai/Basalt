# ADR-038: Instant Two-Tier Boot & Decoupled Indexing

**Decision (TL;DR):** Boot branches on cache state once, cheaply. Warm (redb present): a header probe that also returns the note count, everything else on a background thread. Cold: the probe misses, and the background loader owns the walk + fused indexing. Nothing heavy is serialized against the `boot` invoke — and since 359a3429 nothing on it even touches the filesystem: the sidebar is served from redb, not walked.

**Status:** Accepted (2026-09-09), revised 2026-10-09 — **Implemented & Architecture Unified (2026-10)**.
The readiness handshake in §2/§5 (PREBOOT slot, one-shot `cached_tree`, `cache-ready` event, `tree_published` flag, 2 s timer) was **superseded by ADR-054 on 2026-10-10** (`BootStage` in `AppState`, `vault::stage`, generation-keyed tree bytes). Workspace state moved to `WorkspaceDb` over `redb` (ADR-056).
**Date:** 2026-09-09
**Extends:** [ADR-013](../ui-layout/013-desktop-tier-performance.md) (Desktop-Tier Performance), [ADR-044](../foundations/044-leaf-kind-resolution.md) (Leaf-Kind Resolution), [ADR-052](052-vault-indexing-and-acid-cache.md) (Incremental ACID Vault Cache)
**Extended by:** [ADR-054](054-boot-stage-readiness.md) (Boot-Stage Readiness), [ADR-056](../cache-storage/056-workspace-database-redb.md) (Transactional Workspace Persistence with `redb`)
**Layer:** `crates/basalt-napi/src/commands/boot/mod.rs`, `core/cache.rs`, `core/indexing.rs`, `apps/desktop/src/renderer/routes/index.tsx`, `apps/desktop/src/renderer/app-shell/Boot.tsx`

---

## 1. The problem this still solves

A 25k-note vault froze the UI for 11.6–13.2 s because boot treated note-graph indexing, full-text indexing, and tree display as one synchronous transaction, and because synchronous host command handlers block the webview renderer event loop.

The split that fixed it is unchanged and still the whole decision:

- the **file tree** needs only `FlatTreeNode` records — paths and kinds, no note bodies;
- the **editor** needs only the active note's bytes, read directly from disk;
- everything heavy (frontmatter, wikilink edges, Tantivy inverted index) is consumed by graph / backlinks / search, none of which block typing.

What changed since 2026-09-09 is *where each stage runs*: the cache became redb (ADR-052), hydration moved off the command path, and since 359a3429 the flat-tree walk left the boot lane entirely — it is derived from redb when warm and walked on the background lane when cold, so the invoke touches no filesystem entry at all. §2 is the current pipeline; §3 explains each placement.

---

## 2. The pipeline as it stands

The landed boot pipeline coordinates Native, the Rust preboot/cache-loader lanes, and the TanStack Router route loader:

```mermaid
sequenceDiagram
    participant N as Native (lib.rs)
    participant P as preboot lane
    participant CL as cache-loader lane
    participant W as Webview (routes/index.tsx)
    participant BG as Background

    N->>N: platform::init() + Electron builder
    N->>N: setup() — claim BootStage::Booting{gen} + spawn preboot lane
    N->>W: window mapped at js_entry → route loader starts
    N->>P: run_preboot — generation-checked lane (no PREBOOT mutex)

    P->>BG: dispatch_boot(plugins) + watcher thread + redb probe
    P->>P: cached_note_count → rust:cache_header_check
    P->>P: load workspace from WorkspaceDb (.basalt/workspace.redb)
    P->>CL: spawn_background_cache_load (both modes)

    CL->>CL: redb populate_vault → SearchState::open_fast
    CL->>BG: start_background_mtime_sync (warm only)
    CL->>CL: build_flat_tree (warm) / fast_scan_flat_tree (cold)
    CL->>CL: publish generation-keyed cached_tree bytes (BTRE)
    CL->>N: transition to BootStage::Ready{gen, Arc<BootResult>}

    W->>P: invoke(boot) + invoke(get_vault_tree) in parallel
    P-->>W: boot waits boundedly on BootStage::Ready → returns slim BootResult
    CL-->>W: get_vault_tree returns pre-encoded binary tree (decodeBinaryTree)
    W->>W: Route loader seeds initSettings + restoreTabWorkspace + prefetchEditorChunk
    W->>W: First React commit in <Boot> carries complete tree and tabs — final state
```

### Core pipeline invariants

1. **Generation-stamped `BootStage` (ADR-054)** — The preboot lane claims `BootStage::Booting { generation }` in `setup()`. The `boot` invoke waits (bounded, 1 ms poll / 10 s cap) for `Ready` of its entry generation. A superseded pipeline never writes `Ready` and never overwrites state.
2. **Parallel IPC in route loader** — `routes/index.tsx` fires `invoke("boot")` and `invoke("get_vault_tree")` concurrently. The tree bytes (BTRE format) never bloat the `boot` invoke payload (`slim()` strips them).
3. **Pre-render store hydration** — `initSettings(boot.settings)` and `restoreTabWorkspace({ workspace: boot.workspace })` execute in the route loader *before the first render*. The first React commit is the final layout, eliminating the second full-render pass inside the first-paint window.
4. **Speculative editor prefetch** — If `shouldPrefetchEditor(boot)` detects markdown tabs, `prefetchEditorChunk()` fires immediately on `boot_resolved` so editor chunk eval overlaps React's workspace mount.
5. **Authoritative `WorkspaceDb` (ADR-056)** — Workspace state (tabs, split tree, side docks) is loaded and transactionally persisted via `WorkspaceDb` (`.basalt/workspace.redb`), eliminating un-atomic JSON write risks.
6. **Synchronous window reveal** — `currentWindow.show()` fires at `js_entry` in `main.tsx`, mapping the window immediately with static inline HTML splash to avoid Chromium frame throttling on hidden windows.

### Timing marks emitted

`perform_boot`'s own phases, plus the UI marks `collect_ui_marks` re-reads from `lib.rs` when the `boot` invoke returns:

| Mark | Meaning |
| --- | --- |
| `process_to_invoke` | spawn → `boot` invoke arrival (webview startup + React mount + loader dispatch) |
| `invoke_wait_on_preboot_us` | time the invoke spent blocked on the `PREBOOT` mutex |
| `rust:load_config` | config read |
| `rust:watcher_setup` | **spawn cost only** — the inotify registration happens on its own thread |
| `rust:cache_header_check` | the sole filesystem-touching probe: `cached_note_count`, one `redb` open + table `len()` |
| `rust:load_workspace` | `.basalt/workspace.json` (tabs, panes, active leaf) |
| `rust:boot_total` | whole `perform_boot` |
| `tree_rows_omitted` | rows stripped by `slim()` |
| `rust:setup_enter` … `rust:window_shown` | spawn-relative Chromium/window marks (see `lib.rs`), including `page_load_started` / `page_load_finished` |

### Measured (25k notes, debug binary, 2026-10-08)

`rust:boot_total` 350–460 ms → **65–101 ms**; `rust:watcher_setup` 557 ms → **0.1 ms**. TTI (webview, median of interleaved 5-run A/B) 728 → **669 ms**; the remaining tail is bundle eval (~290 ms) + React mount/paint (~250 ms), i.e. frontend, not backend. Full sample in `docs/CURRENT_WORK.md` §6.1.

Those numbers predate the walk leaving the boot lane entirely (359a3429): the walk is now off the command path by construction rather than by overlap, so `rust:boot_total` should land at the bottom of that band with no tree-walk term in it at all. Re-measuring on the release bench binary is still an open item in `docs/CURRENT_WORK.md`.

One run on the pre-Electron branch (25,024 notes, debug bin, 2026-10-09, `/tmp/basalt-reports/tti-report.md`) lands where that predicted: `rust:boot_total` 16.9 ms, `cache_header_check` 16.1 ms, and TTI 614.8 ms webview / 1195.2 ms process-est — the backend lane is no longer the gate; spawn → `setup_enter` (315.5 ms, Chromium bring-up) and bundle eval + React tail (~490 ms) are. Single run, not a 5-run median.

---

## 3. Why each stage sits where it does

**The walk no longer starts at `setup()` entry.** The walk is 340–450 ms at 25k and independent of everything else in boot, but it produced two things on the command path — a tree `Vec` that `slim()` stripped before IPC, and a note count redb already knew. So it left that lane entirely (359a3429): the `cache-loader` thread derives the tree from the populated vault when warm (`build_flat_tree`, no filesystem access) and walks only when cold. A thread started before the runtime initializer still kills the Chromium zygote, so nothing may start before the builder runs — the constraint survives the move.

**Preboot thread holds the mutex for the whole computation.** The setup thread runs the complete `perform_boot` pipeline while the webview loads, so the `boot` invoke usually finds a finished `BootResult`. A `boot` arriving mid-compute blocks on the mutex instead of duplicating the work — the alternative (compute twice) is strictly worse, and the invoke can only arrive *after* the page loads, by which time preboot has long finished.

**Watcher on its own thread.** `notify`'s Linux backend walks every directory itself to register recursive inotify watches — 557 ms serial on a 25k vault — and nothing consumes watcher events until a file actually changes. Spawning it costs 0.1 ms; edits landing inside the boot window are recovered by the background mtime sync started with the cache load.

**Plugin host dispatched, not awaited.** `core::plugins::dispatch_boot` puts WASM compile on its own thread; commands lazy-boot it if they are invoked while it is still running.

**Only the header probe is synchronous in Mode 1 — and it returns the count.** `cached_note_count` is a single `redb` open plus a table `len()` on the B+tree page structure (no per-note deserialization, <0.05 ms). `VaultDb::populate_vault` + `SearchState::open_fast` are hundreds of milliseconds on 25k notes, so they run on the `cache-loader` thread and boot returns immediately with `indexing: false`. This is the one place ADR-052 changed this ADR: with the old bincode dump the whole vault was either loaded synchronously or not at all, so a warm boot paid ~258 ms inline. The status string stays `loaded_cache` because the *cache* is present; the hydration is simply no longer on the critical path.

**Mode 2 is Tier-2-only now.** Cold boot returns `cold_boot, indexing: true` after the probe misses; it no longer opens search synchronously, so the quick switcher is empty until the loader's fused indexing finishes and `state.search` is installed. That is the same trade as the sidebar's async arrival (§5), and it is why the loader's `SearchState::open_fast` failure is loud in `set_vault` — it must not be silent on the boot path either.

---

## 4. Editor invariants (unchanged)

- Opening a note reads the file from disk; it never awaits `AppState.vault`.
- Keystrokes dispatch no React state, no Zustand notifications, no IPC.
- Long documents take the lazy remap path (ADR-033); ADR-012 owns the decoration pipeline.

---

## 5. Consequences

- **Positive:** the command path is O(config + watcher spawn + header probe + workspace load). Everything expensive overlaps browser startup, another thread, or first paint.
- **Positive:** warm and cold boots return the same `BootResult` shape, so the frontend has one path to render.
- **Negative:** the tree arrives at the frontend *after* first paint, so the sidebar hydrates asynchronously (`useVaultTree` refresh on empty seed). Correct, but it is a second render pass by design.
- **Negative:** hydration still has an event-trigger half. `tree_published` (since `cd70f26f`) closes the warm and vault-switch cases; a cold vault's bytes do not exist when `boot` returns, so that path still rides `vault://cache-ready` plus the 2 s timer, and the missed-event hazard the timer covers remains. The remaining readiness devices (PREBOOT slot, one-shot `cached_tree`, `cache-ready` event, `tree_published` flag, fallback timer) are candidates for one generation-stamped readiness state in `AppState`; until that lands, this ADR records them as-is. *Resolved 2026-10-10 by ADR-054: the five devices are deleted, the stage is re-readable state, and the timer is gone.*
- **Negative:** `rust:watcher_setup` no longer measures the watcher; a regression there is invisible in the boot timeline. Accepted because the work is off the critical path by construction.
- **Negative:** the preboot thread is the one worker with no cancellation. Everything else is generation-counted; `run_preboot` holds its mutex, so a vault switch that races it re-writes `state.search` / `state.vault_path`. *Resolved 2026-10-10 by ADR-054: the lane claims the stage in `setup()` and every transition is generation-guarded — a superseded pipeline never publishes and never re-writes state.*

## 6. What this ADR used to claim (now false)

- Mode 1 "keeps the synchronous incremental path (~258 ms)": superseded by ADR-052's background hydration.
- Mode 1 loaded `cache.bincode` via `VaultCache::load`: that module was deleted (ADR-052 §Superseded).
- The tree was part of the `boot` IPC payload: `slim()` now strips it and `get_vault_tree` re-serves the cached BTRE blob.
- The walk ran inside `perform_boot`, serialized against the invoke: replaced by a setup()-launched pre-started walk (2026-10-08), which 359a3429 then removed outright in favour of serving the tree from redb. There is no pre-started walk, no `take_prewalked_tree`, and no `rust:tree_walk_prestarted` mark any more.
- Mode 2 ran `SearchState::open_fast` synchronously so the quick switcher worked on a fresh vault: the cold path now defers all search work to the loader.
- "the sidebar hydrates because `get_vault_tree` serves the cached blob when fresh": only for the *first* call. `get_vault_tree` consumes those bytes and never republishes — what that bullet predicted as "every later refresh walks the vault again" is fixed: a populated `Vault` now rebuilds the tree in memory (`build_flat_tree`) and the disk walk runs only while the index is empty. What remains is the ~25k-row re-encode each refresh pays. *Fully fixed 2026-10-10 by ADR-054: the bytes are a generation-keyed cache, republished by the loader and watcher lanes, so refreshes serve bytes instead of re-deriving rows.*

---

## 7. Frontend Startup & Reveal Optimization (2026-10-13)

- **Synchronous Window Reveal at JS Entry**: In `apps/desktop/src/renderer/main.tsx`, `currentWindow.show()` was previously deferred inside `requestAnimationFrame`. Because the window starts hidden (`visible: false` in the Electron window configuration), Chromium suspends/throttles `requestAnimationFrame` on hidden webviews, creating a deadlock that added **~1.5 seconds** of idle latency between document load and window mapping. Calling `void currentWindow.show();` directly on `js_entry` maps the window immediately after the static DOM and inline `#startup-splash` style are ready, cutting TTI by ~1.5s.
- **Lazy-Loaded Dock Views**: In `apps/desktop/src/renderer/app-shell/registrations.ts`, non-initial left-dock views (`SearchView`, `BookmarksView`, `RecentFilesView`) are now loaded with `React.lazy()`. Only `FileExplorerView` is loaded on initial render, dropping non-critical feature graphs (Tantivy bindings, bookmarks store) from the entry bundle.
