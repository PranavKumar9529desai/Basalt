# ADR-038: Instant Two-Tier Boot & Decoupled Indexing

**Decision (TL;DR):** Boot branches on cache state once, cheaply. Warm (redb present): a header probe that also returns the note count, everything else on a background thread. Cold: the probe misses, and the background loader owns the walk + fused indexing. Nothing heavy is serialized against the `boot` invoke — and since 359a3429 nothing on it even touches the filesystem: the sidebar is served from redb, not walked.

5.**Status:** Accepted (2026-09-09), revised 2026-10-09 (boot-stage reordering; ADR-052 background hydration; sidebar served from redb — 359a3429). The readiness handshake in §2/§5 (PREBOOT slot, one-shot `cached_tree`, `cache-ready` event, `tree_published` flag, 2 s timer) was **superseded by ADR-054 on 2026-10-10** — `BootStage` in `AppState`, `vault::stage`, generation-keyed tree bytes. §2/§5 stay as the historical record; ADR-054 §3 is the as-built handshake.
**Date:** 2026-09-09
**Extends:** ADR-013 (Desktop-Tier Performance), ADR-044 (Leaf-Kind Resolution), ADR-052 (Incremental ACID Vault Cache)
**Layer:** `apps/tauri/src-tauri/src/commands/boot.rs`, `core/cache.rs`, `core/indexing.rs`, `lib.rs`

---

## 1. The problem this still solves

A 25k-note vault froze the UI for 11.6–13.2 s because boot treated note-graph indexing, full-text indexing, and tree display as one synchronous transaction, and because synchronous `#[tauri::command]` handlers block the webview renderer event loop.

The split that fixed it is unchanged and still the whole decision:

- the **file tree** needs only `FlatTreeNode` records — paths and kinds, no note bodies;
- the **editor** needs only the active note's bytes, read directly from disk;
- everything heavy (frontmatter, wikilink edges, Tantivy inverted index) is consumed by graph / backlinks / search, none of which block typing.

What changed since 2026-09-09 is *where each stage runs*: the cache became redb (ADR-052), hydration moved off the command path, and since 359a3429 the flat-tree walk left the boot lane entirely — it is derived from redb when warm and walked on the background lane when cold, so the invoke touches no filesystem entry at all. §2 is the current pipeline; §3 explains each placement.

---

## 2. The pipeline as it stands

28:The handshake, as it actually runs. Native lands first, the webview lane is the long pole, and the boot lane's only synchronous work is one redb probe: everything that can move off the invoke has moved, and the sidebar is served from the cache rather than walked. (The five readiness devices this pipeline used — PREBOOT slot, one-shot `cached_tree`, `cache-ready` event, `tree_published` flag, 2 s timer — were replaced by one generation-stamped state, ADR-054, on 2026-10-10; this section remains the historical record.)

```mermaid
sequenceDiagram
    participant N as Native (lib.rs)
    participant P as preboot thread
    participant CL as cache-loader
    participant W as Webview (React)
    participant BG as Background

    N->>N: platform::init() + Cef builder (TEMP: sandbox off)
    N->>N: setup() — build main window (visible) + spawn preboot
    N->>W: page load → bundle eval → React mount (~1.5 s)
    N->>P: run_preboot — holds PREBOOT mutex, not cancellable

    P->>BG: dispatch_boot(plugins) + 'watcher' thread + redb probe
    P->>P: cached_note_count → rust:cache_header_check
    P->>CL: spawn_background_cache_load (both modes)
    W->>P: invoke(boot) — blocks on the PREBOOT mutex
    P-->>W: BootResult — tree stripped by slim(), tree_published stamped
    W->>W: mount effect: tree_published → get_vault_tree now (cd70f26f)
    W->>W: else arm the 2 s fallback timer (listener may still miss)

    CL->>CL: redb populate_vault → SearchState::open_fast
    CL->>BG: start_background_mtime_sync (warm only)
    CL->>CL: build_flat_tree (warm) / fast_scan_flat_tree (cold)
    CL-->>W: publish cached_tree bytes + emit vault://cache-ready
    W->>W: get_vault_tree → hydrate
```

Three properties of that ordering are load-bearing, and one is not:

- **The preboot thread holds the `PREBOOT` mutex for the whole computation** — a `boot` arriving mid-compute waits on the mutex instead of duplicating the work (the alternative, computing twice, is strictly worse, and the invoke can only arrive after the page loads). What the mutex does *not* do is bail: a preboot that lands after a vault switch re-runs its `state.search` / `state.vault_path` writes. Cancelling it on `indexing_generation` is the open gap.
- **Warm derives the tree, cold walks it** — both on the `cache-loader` thread, both ending in `state.cached_tree` (`publish_cached_tree`). The boot path never touches the filesystem: its only probe is `cached_note_count`, one `redb` open plus a table `len()`.
62:- **The sidebar's arrival is a handshake the app completes** (since `cd70f26f`) — `boot` stamps `tree_published` from `state.cached_tree` at serve time (`stamp_tree_published`), so the mount effect hydrates the moment the bytes are there and arms the 2 s fallback timer only when they are not. `vault://cache-ready` remains the late path (cold vault, post-consume refresh) and still carries the missed-event hazard the timer covers. *Superseded 2026-10-10 by ADR-054: one generation-stamped `BootStage` in `AppState`, read by every command, with the `vault::stage` event as a wake-up — the missed-event class is gone, not patched again.*

The `boot` command itself does almost nothing when preboot won the race: it waits on the mutex (`invoke_wait_on_preboot_us`), takes the `BootResult`, stamps UI marks, and calls `slim()` — which strips the flat tree out of the IPC payload (a 25k-row tree is ~5 MB of JSON; serialise + IPC + JS parse measured ~198 ms). The sidebar then hydrates through `get_vault_tree`, which serves the pre-encoded BTRE blob from `state.cached_tree` — for its first caller only. That cache is consumed destructively and never republished, so the blob is a one-shot handoff rather than a warm cache (§6).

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
| `rust:setup_enter` … `rust:window_shown` | spawn-relative CEF/window marks (see `lib.rs`), including `page_load_started` / `page_load_finished` |

### Measured (25k notes, debug binary, 2026-10-08)

`rust:boot_total` 350–460 ms → **65–101 ms**; `rust:watcher_setup` 557 ms → **0.1 ms**. TTI (webview, median of interleaved 5-run A/B) 728 → **669 ms**; the remaining tail is bundle eval (~290 ms) + React mount/paint (~250 ms), i.e. frontend, not backend. Full sample in `docs/CURRENT_WORK.md` §6.1.

Those numbers predate the walk leaving the boot lane entirely (359a3429): the walk is now off the command path by construction rather than by overlap, so `rust:boot_total` should land at the bottom of that band with no tree-walk term in it at all. Re-measuring on the release bench binary is still an open item in `docs/CURRENT_WORK.md`.

One run on the CEF branch (25,024 notes, debug bin, 2026-10-09, `/tmp/basalt-reports/tti-report.md`) lands where that predicted: `rust:boot_total` 16.9 ms, `cache_header_check` 16.1 ms, and TTI 614.8 ms webview / 1195.2 ms process-est — the backend lane is no longer the gate; spawn → `setup_enter` (315.5 ms, CEF/Chromium bring-up) and bundle eval + React tail (~490 ms) are. Single run, not a 5-run median.

---

## 3. Why each stage sits where it does

**The walk no longer starts at `setup()` entry.** The walk is 340–450 ms at 25k and independent of everything else in boot, but it produced two things on the command path — a tree `Vec` that `slim()` stripped before IPC, and a note count redb already knew. So it left that lane entirely (359a3429): the `cache-loader` thread derives the tree from the populated vault when warm (`build_flat_tree`, no filesystem access) and walks only when cold. A pre-`CefInitialize` thread still kills the CEF zygote, so nothing may start before the builder runs — the constraint survives the move.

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

- **Synchronous Window Reveal at JS Entry**: In `apps/tauri/src/main.tsx`, `currentWindow.show()` was previously deferred inside `requestAnimationFrame`. Because the window starts hidden (`visible: false` in `tauri.conf.json`), Chromium suspends/throttles `requestAnimationFrame` on hidden webviews, creating a deadlock that added **~1.5 seconds** of idle latency between document load and window mapping. Calling `void currentWindow.show();` directly on `js_entry` maps the window immediately after the static DOM and inline `#startup-splash` style are ready, cutting TTI by ~1.5s.
- **Lazy-Loaded Dock Views**: In `apps/tauri/src/app-shell/registrations.ts`, non-initial left-dock views (`SearchView`, `BookmarksView`, `RecentFilesView`) are now loaded with `React.lazy()`. Only `FileExplorerView` is loaded on initial render, dropping non-critical feature graphs (Tantivy bindings, bookmarks store) from the entry bundle.
