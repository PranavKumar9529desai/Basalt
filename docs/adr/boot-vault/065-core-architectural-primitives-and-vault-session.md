# ADR-065: Core Architectural Primitives — VaultSession Container, Pointer-Swap RCU & GenerationToken

- **Status:** Accepted (Implemented 2026-10-17)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Concurrency, Performance Baseline, Chromium Runtime

---

## Context and Problem Statement

`AppState` historically managed active vault resources across **6 independent locks and fields**:

- `vault: Arc<RwLock<Vault>>` (in-memory NoteGraph)
- `vault_path: Arc<RwLock<Option<String>>>` (active vault root filesystem path)
- `search: Arc<RwLock<Option<SearchState>>>` (Tantivy index + Nucleo fuzzy search)
- `vault_db: Arc<RwLock<Option<VaultDb>>>` (redb index cache)
- `workspace_db: Arc<RwLock<Option<WorkspaceDb>>>` (redb workspace state)
- `watcher: RwLock<Option<VaultWatcher>>` (filesystem inotify watcher)

Because these 6 handles were loose and locked independently, the application suffered from **torn-state / split-brain mutations**:

1. During vault switching, `vault_path` could be updated before `vault` or `vault_db` were reset.
2. In-flight watcher events or background tasks could observe the _new_ `vault_path` while holding the _old_ note graph or database handles, accidentally reading or writing cross-vault notes into the wrong database.
3. Cold vault switches failed to reset `vault` to empty, causing notes from previous vaults to merge with new vaults in memory.

### Why a Naive Coarse Lock Fails

A naive consolidation of all 6 fields behind a single lock (`RwLock<Option<VaultSession>>`) is catastrophic for performance:

- **Nucleo Search Write Contention:** Nucleo's fuzzy scoring algorithm (`Matcher::score`) requires `&mut self` to update an internal SIMD scratchpad on **every keystroke**. A coarse lock would make typing in the Quick Switcher block note autosaves, file tree updates, and DQL queries.
- **Writer Preference Starvation:** Background indexing locks `search` and `vault` in batches. Under Linux `pthread_rwlock` (writer preference), a background indexer taking write access on a coarse session lock halts all incoming UI read operations, causing frame drops and destroying Basalt's `<16ms input latency` and `<150ms search` targets.

---

## Decision

We establish the **`VaultSession`** container managed via an **Atomic Pointer Swap (RCU / Read-Copy-Update)** pattern using **`parking_lot::RwLock`**.

### 1. `parking_lot` Synchronization Primitive Across All Sync State

We standardize on `parking_lot::{Mutex, RwLock}` over `std::sync::{Mutex, RwLock}` across all synchronous backend state:

- **Scope:** Applies to **both** the outer `session` pointer lock AND all inner resource locks (`session.vault`, `session.search`, `session.vault_db`, `session.workspace_db`, and `session.self_writes`).
- **Direct Guard Returns:** Lock guards are returned directly (`.read()` / `.write()`), completely eliminating `PoisonError`, `.unwrap()`, and `.map_err(AppError::LockPoisoned)` boilerplate across all IPC command handlers.
- **Performance & Footprint:** Locks are 1 byte in memory (vs 40–56 bytes in `std::sync`), 2–5x faster under contention, and feature built-in adaptive spinning.
- **Zero New Crates:** `parking_lot` 0.12 is already resolved in `Cargo.lock`.

### 2. `VaultSession` Structural Container

All resources strictly scoped to an active vault are bundled into a single struct:

````rust
pub struct VaultSession {
    pub token: GenerationToken,
    pub path: PathBuf,
    pub vault: Arc<RwLock<Vault>>,
    pub search: Arc<RwLock<Option<SearchState>>>,
    pub watcher: RwLock<Option<VaultWatcher>>,
    pub vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    pub workspace_db: Arc<RwLock<Option<crate::workspace::WorkspaceDb>>>,
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub is_cancelled: Arc<AtomicBool>,
    pub indexing_source: GenerationSource,
    pub body_cache: moka::sync::Cache<String, Arc<str>>,
}

### 3. Pointer Swap (RCU) Mechanics
In `AppState`, the active session is stored as an atomic pointer:

```rust
pub struct AppState {
    pub session: parking_lot::RwLock<Option<Arc<VaultSession>>>,
    // Process-wide state remains at the root
    pub indexing_generation: Arc<AtomicU64>,
    pub boot_stage: Arc<RwLock<BootStage>>,
    pub cached_tree: Arc<Mutex<Option<CachedTree>>>,
    pub app_handle: Arc<RwLock<Option<crate::host::AppHandle>>>,
    pub plugins: Arc<Mutex<Option<(String, basalt_plugin_host::PluginHost)>>>,
    pub plugin_prompts: Arc<crate::core::plugins::PromptBridge>,
    pub folder_suggestions: RwLock<FolderSuggestionCache>,
}
````

#### Command Execution Path (99.999% of operations)

```rust
// 1. Clone the Arc pointer in ~15-20 ns and immediately release the session lock:
let session = state.session()?;

// 2. High-traffic subsystems use their OWN fine-grained inner locks:
let search = session.search.write(); // Only locks search!
```

- Commands borrow the pointer in nanoseconds.
- Quick Switcher search typing locks **only `session.search`**.
- Editor note saves lock **only `session.vault` and `session.vault_db`**.
- Zero lock contention between unrelated features.

#### Vault Switch Path (`set_vault`, 0.001% of operations)

```rust
// 1. Prepare new VaultSession B completely
let new_session = Arc::new(VaultSession::new(new_path, generation));

// 2. Disarm previous session's watcher so no stale file-change events emit
if let Some(old) = state.session.read().as_ref() {
    *old.watcher.write() = None;
    old.is_cancelled.store(true, Ordering::Relaxed);
}

// 3. Atomic Pointer Swap in 15 ns:
*state.session.write() = Some(new_session);
```

### 4. Shared `Generation` Utility & Capability Architecture

To prevent background workers or sub-tasks from accidentally incrementing the global generation counter (which caused the cascading double-boot and indexer-clash bug in `set_vault`), and to prevent individual modules from hand-rolling ad-hoc atomic checks, we formalize a shared generation infrastructure in `crates/basalt-types`:

#### Industry Prior Art

- **VS Code**: `CancellationTokenSource` (authority) vs `CancellationToken` (read-only consumer passed into language & search providers).
- **rust-analyzer (Salsa)**: Query revision numbers and cooperative `db.unwind_if_cancelled()` checks across background worker threads.
- **Tokio**: `tokio_util::sync::CancellationToken` for tree-structured cancellation.

#### The Three Core Primitives (`crates/basalt-types`)

```rust
/// 1. The Authority: owns the atomic counter, mints tokens and bumps revisions.
#[derive(Clone, Debug)]
pub struct GenerationSource {
    current: Arc<AtomicU64>,
}

impl GenerationSource {
    pub fn new(initial: u64) -> Self { ... }
    pub fn token(&self) -> GenerationToken { ... }
    pub fn bump(&self) -> GenerationToken {
        let next = self.current.fetch_add(1, Ordering::SeqCst) + 1;
        GenerationToken { id: next, source: Arc::clone(&self.current) }
    }
    pub fn raw(&self) -> u64 { self.current.load(Ordering::SeqCst) }
}

/// 2. The Worker Capability: unforgeable handle passed to background jobs.
#[derive(Clone, Debug)]
pub struct GenerationToken {
    id: u64,
    source: Arc<AtomicU64>,
}

impl PartialEq for GenerationToken {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id && Arc::ptr_eq(&self.source, &other.source)
    }
}

impl Eq for GenerationToken {}

impl GenerationToken {
    #[inline]
    pub fn id(&self) -> u64 { self.id }

    #[inline]
    pub fn is_current(&self) -> bool {
        self.source.load(Ordering::Relaxed) == self.id
    }

    #[inline]
    pub fn is_stale(&self) -> bool { !self.is_current() }

    #[inline]
    pub fn check(&self) -> Result<(), StaleGenerationError> {
        if self.is_current() { Ok(()) } else { Err(StaleGenerationError) }
    }
}

/// 3. Structurally Unservable Cache Container: cannot yield data if stale.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GenerationKeyed<T> {
    token: GenerationToken,
    pub data: T,
}

impl<T> GenerationKeyed<T> {
    pub fn new(token: &GenerationToken, data: T) -> Self {
        Self { token: token.clone(), data }
    }

    pub fn get(&self, current: &GenerationToken) -> Option<&T> {
        if self.token == *current && current.is_current() {
            Some(&self.data)
        } else {
            None
        }
    }
}
```

#### Encapsulation & Authority Lifecycle Separation

1. **Root Vault Session Authority (`AppState.generation_source`):**
   - Bumped **only** on root vault lifecycle changes (`set_vault`).
   - Establishes the authoritative session token, invalidates previous vault cache entries (`cached_tree`), supersedes `BootStage::Ready`, and terminates the prior session's watcher and flusher.
2. **Session Indexing Authority (`VaultSession.indexing_source`):**
   - Scoped to the individual `VaultSession`.
   - Bumped on `reindex_vault` to cancel in-flight fused indexing or mtime sync jobs without altering the session generation, disarming the file watcher, or dropping the active tree cache.
3. **Worker Binding:**
   - Background workers (`start_fused_indexing`, `feed_tantivy`, `start_background_mtime_sync`) are bound directly to `&Arc<VaultSession>`. They never dynamically re-query `state.session()`, eliminating races where late-running indexers could mutate newer sessions after a vault switch.
   - Loops check `token.is_stale()`, `session.is_cancelled`, and `session.token.is_stale()`.

#### Subsystems Hardened by `GenerationToken`

##### Implemented & Active

| Subsystem                                     | Asynchronous Hazard Prevented                                    | Mechanism                                                                                                             |
| :-------------------------------------------- | :--------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| **1. Inotify Watcher**                        | Debounced file event batches flushing across vault switches      | Callback checks `is_cancelled` and `session_token.is_stale()`. Batches from superseded sessions are discarded in 0µs. |
| **2. BTRE Flat-Tree Cache**                   | Stale binary tree served across vault switches or foreign tokens | Wrapped in `GenerationKeyed<(String, Vec<u8>)>`. `get()` verifies source identity pointer equality and currentness.   |
| **3. Rayon Background Indexing & Mtime Sync** | Late or superseded indexers corrupting active search or vault    | Bound to `Arc<VaultSession>`, checking `token.is_stale()` and `session.is_cancelled` on every batch.                  |
| **4. Vault Reindex vs Watcher / Flusher**     | `reindex_vault` breaking active watcher and search flusher       | Controlled via `session.indexing_source`, leaving session authority and watcher loops active.                         |

##### Planned / Architectural Targets (Future Subsystems)

| Subsystem                          | Target Hazard                                              | Planned Mechanism                                        |
| :--------------------------------- | :--------------------------------------------------------- | :------------------------------------------------------- |
| **5. Quick Switcher / Search IPC** | Out-of-order search responses overwriting newer keystrokes | IPC request/response generation token checking.          |
| **6. Editor Autosave IPC**         | Autosaves writing to a vault opened mid-flight             | Session token passed and validated at save IPC boundary. |
| **7. DQL Table Engine**            | Torn reads during long frontmatter scans                   | Query captures session token for snapshot isolation.     |
| **8. WebGL2 Graph Cache**          | Stale graph payload served across mutations                | GenerationKeyed graph response buffer.                   |

---

## Consequences

### Positive

- **Impossible Split-Brain:** Root path, note graph, and cache databases belong to the same session instance and are swapped atomically.
- **Zero Cross-Contamination:** In-flight tasks holding `Arc<VaultSession A>` finish safely within Vault A's directories without touching Vault B.
- **Compile-Time Concurrency Safety:** Background workers cannot accidentally invalidate boot stage readiness or restart boots.
- **Zero Input Latency Regression:** Pointer acquisition takes ~15ns; inner locks remain fine-grained, preserving sub-16ms latency.

### Negative / Tradeoffs

- Code in `commands/common.rs` and `WriteState` must resolve through `state.session()?`.

## Amendment (ADR-107, 2026-11-16)

The session owns the `ChangePublisher` and the absolute vault `revision`
emitted with `vault://batch-file-changed`; a new generation gets a new
publisher. Revision assignment happens where the batch is emitted.
