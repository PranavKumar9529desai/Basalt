# ADR-064: Workspace Root Switch Lifecycle

- **Status:** Implemented (2026-10-16)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Chromium runtime, Route Loader, File Tree

---

## Context and Problem Statement

Switching active vaults (e.g. from an existing vault to a new vault or folder) previously resulted in cascading runtime bugs:
1. **Memory Pollution:** `state.vault` was not reset on a cold vault switch; thousands of notes from the old vault remained in memory and merged with the new vault's files.
2. **Double Boot & Indexer Clash:** `start_fused_indexing` bumped `indexing_generation` independently, causing the ready stage to be invalidated. When the frontend loader called `boot`, it fell through to a second `perform_boot`, spawning competing indexers and duplicate toasts.
3. **Chromium Main Thread Lockup:** Synchronous recursive watcher initialization on Linux inotify blocked the host IPC thread for seconds.
4. **Stale UI Stores:** In the frontend, `<AppProvider>` had no root identity key, so `useVaultTree` and file controllers retained old state across vault switches.

## Decision

A vault switch represents a **workspace root lifecycle boundary**. When `set_vault(new_path)` is executed:

1. **Backend Teardown:**
   - Cancel all background tasks by incrementing `indexing_generation` ($G$) and claiming `claim_booting(G)`.
   - Clear `state.vault = Vault::new()`, `state.search = None`, and `state.vault_db = None`.
   - Update `vault_path` and install `WorkspaceDb`.
   - Spawn recursive watcher startup on a worker thread to keep the host IPC event loop non-blocking.
   - Scan/load the new tree, publish tree bytes, and publish `Ready` for generation $G$.
   - Pass generation $G$ to `start_fused_indexing` without incrementing `indexing_generation` inside it.

2. **Frontend Clean Remount:**
   - Mount `<AppProvider key={boot.vault_path}>`. Changing `vault_path` forces React to cleanly unmount the previous workspace context, resetting `useVaultTree`, selection, and folder expansion state.
   - When restoring tab workspaces via `restoreTabWorkspace`, missing or invalid snapshots cleanly reset `useTabsStore` via `.reset()` and clear active note references.

3. **Instant Route Loader Handshake:**
   - Because `set_vault` publishes `Ready` for generation $G$, `Route.loader`'s `invoke("boot")` resolves via `serve_ready` in <1ms without re-triggering `perform_boot`.
