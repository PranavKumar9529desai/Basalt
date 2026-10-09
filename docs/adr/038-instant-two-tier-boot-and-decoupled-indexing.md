# ADR-038: Instant Two-Tier Boot & Decoupled Indexing

**Decision (TL;DR):** Boot branches on cache state once, cheaply. Warm (redb present): a header check on the command path, everything else on a background thread. Cold: filesystem scan + `SearchState::open_fast` on the command path, fused indexing on a background thread. Nothing heavy is serialized against the `boot` invoke — the flat-tree walk starts before the webview window is even built.

**Status:** Accepted (2026-09-09), revised 2026-10-09 (boot-stage reordering; ADR-052 background hydration)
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

What changed since 2026-09-09 is *where each stage runs*: the cache became redb (ADR-052), hydration moved off the command path, and three more stages were pulled out of the invoke's critical section. §2 is the current pipeline; §3 explains each placement.

---

## 2. The pipeline as it stands

```mermaid
flowchart TB
    subgraph proc["process start — run()"]
        P1["platform::init()<br/>+ CEF construction"]
        P2["setup(): start_tree_walk()<br/>→ 'tree-walk' thread<br/>fast_scan_flat_tree (25k: 340–450 ms)"]
        P1 --> P2
    end

    subgraph setup["setup() — after the walk is launched"]
        S1["build main WebviewWindow<br/>background_color + nav instrumentation"]
        S2["spawn 'preboot' thread<br/>→ run_preboot (holds PREBOOT mutex)"]
        P2 --> S1 --> S2
    end

    subgraph boot["perform_boot — preboot thread, or the boot invoke"]
        B1["load_config → rust:load_config"]
        B2["dispatch_boot (plugin host, own thread)"]
        B3["spawn 'watcher' thread<br/>start_watcher + start_search_flusher"]
        B4["take_prewalked_tree<br/>rust:build_flat_tree + rust:tree_walk_prestarted"]
        B5["has_valid_cache → rust:cache_header_check"]
        B1 --> B2 --> B3 --> B4 --> B5
    end

    B5 -- "hit" --> M1["Mode 1 — warm<br/>encode BTRE → cached_tree<br/>spawn 'cache-loader' thread<br/>load_workspace → rust:load_workspace<br/>rust:boot_total → return 'loaded_cache'"]
    B5 -- "miss" --> M2["Mode 2 — cold<br/>encode BTRE → cached_tree<br/>SearchState::open_fast → rust:search_init_fast<br/>load_workspace<br/>rust:boot_total<br/>start_fused_indexing (background)<br/>return 'cold_boot', indexing: true"]

    M1 --> L1["'cache-loader' thread<br/>load_cached_vault (redb populate_vault)<br/>SearchState::open_fast<br/>start_background_mtime_sync"]
    M2 --> L2["'indexing' thread<br/>parse once → NoteGraph + Tantivy<br/>vault://indexing-progress events"]

    S2 -. "serve cached result" .-> M1
```

The `boot` command itself does almost nothing when preboot won the race: it waits on the mutex (`invoke_wait_on_preboot_us`), takes the `BootResult`, stamps UI marks, and calls `slim()` — which strips the flat tree out of the IPC payload (a 25k-row tree is ~5 MB of JSON; serialise + IPC + JS parse measured ~198 ms). The sidebar then hydrates through `get_vault_tree`, which serves the pre-encoded BTRE blob from `state.cached_tree` when it is fresh, so no second disk walk happens.

### Timing marks emitted

| Mark | Meaning |
| --- | --- |
| `process_to_invoke` | spawn → `boot` invoke arrival (webview startup + React mount + loader dispatch) |
| `rust:load_config` | config read |
| `rust:watcher_setup` | **spawn cost only** — the inotify registration happens on its own thread |
| `rust:build_flat_tree` | the walk, whether pre-started or inline |
| `rust:tree_walk_prestarted` | `1` when the setup()-launched walk was used |
| `rust:cache_header_check` | redb header validity probe |
| `rust:search_init_fast` | cold-path `SearchState::open_fast` |
| `rust:load_workspace` | `.basalt/workspace.json` (tabs, panes, active leaf) |
| `rust:boot_total` | whole `perform_boot` |

### Measured (25k notes, debug binary, 2026-10-08)

`rust:boot_total` 350–460 ms → **65–101 ms**; `rust:watcher_setup` 557 ms → **0.1 ms**; the pre-started walk served every run. TTI (webview, median of interleaved 5-run A/B) 728 → **669 ms**; the remaining tail is bundle eval (~290 ms) + React mount/paint (~250 ms), i.e. frontend, not backend. Full sample in `docs/CURRENT_WORK.md` §6.1.

---

## 3. Why each stage sits where it does

**Tree walk at `setup()` entry, before the window build.** The walk is 340–450 ms at 25k and independent of everything else in boot. Starting it inside `setup()` — after CEF has initialized (a pre-CEF thread kills the CEF zygote) but before the expensive window construction — overlaps it with browser spin-up, GPU init, and page load. `take_prewalked_tree` consumes the result; if the walk is still running, `walk_tree_now` walks inline rather than gating boot on the remainder.

**Preboot thread holds the mutex for the whole computation.** The setup thread runs the complete `perform_boot` pipeline while the webview loads, so the `boot` invoke usually finds a finished `BootResult`. A `boot` arriving mid-compute blocks on the mutex instead of duplicating the work — the alternative (compute twice) is strictly worse, and the invoke can only arrive *after* the page loads, by which time preboot has long finished.

**Watcher on its own thread.** `notify`'s Linux backend walks every directory itself to register recursive inotify watches — 557 ms serial on a 25k vault — and nothing consumes watcher events until a file actually changes. Spawning it costs 0.1 ms; edits landing inside the boot window are recovered by the background mtime sync started with the cache load.

**Plugin host dispatched, not awaited.** `core::plugins::dispatch_boot` puts WASM compile on its own thread; commands lazy-boot it if they are invoked while it is still running.

**Only the header check is synchronous in Mode 1.** `has_valid_cache` is a cheap `redb` header probe. `VaultDb::populate_vault` + `SearchState::open_fast` are hundreds of milliseconds on 25k notes, so they run on the `cache-loader` thread and boot returns immediately with `indexing: false`. This is the one place ADR-052 changed this ADR: with the old bincode dump the whole vault was either loaded synchronously or not at all, so a warm boot paid ~258 ms inline. The status string stays `loaded_cache` because the *cache* is present; the hydration is simply no longer on the critical path.

**Mode 2 stays Tier-1-synchronous + Tier-2-background.** Cold boot still needs `SearchState::open_fast` (12–15 ms) before returning so the quick switcher works on a fresh vault, and `start_fused_indexing` still owns parse-once-feed-both behind progress events.

---

## 4. Editor invariants (unchanged)

- Opening a note reads the file from disk; it never awaits `AppState.vault`.
- Keystrokes dispatch no React state, no Zustand notifications, no IPC.
- Long documents take the lazy remap path (ADR-033); ADR-012 owns the decoration pipeline.

---

## 5. Consequences

- **Positive:** the command path is O(config + walk-consume + header check + workspace load). Everything expensive overlaps browser startup, another thread, or first paint.
- **Positive:** warm and cold boots return the same `BootResult` shape, so the frontend has one path to render.
- **Negative:** the tree arrives at the frontend *after* first paint, so the sidebar hydrates asynchronously (`useVaultTree` refresh on empty seed). Correct, but it is a second render pass by design.
- **Negative:** `rust:watcher_setup` no longer measures the watcher; a regression there is invisible in the boot timeline. Accepted because the work is off the critical path by construction.

## 6. What this ADR used to claim (now false)

- Mode 1 "keeps the synchronous incremental path (~258 ms)": superseded by ADR-052's background hydration.
- Mode 1 loaded `cache.bincode` via `VaultCache::load`: that module was deleted (ADR-052 §Superseded).
- The tree was part of the `boot` IPC payload: `slim()` now strips it and `get_vault_tree` re-serves the cached BTRE blob.
- The walk ran inside `perform_boot`, serialized against the invoke: it now starts in `setup()`.
