# Read concurrency and snapshots

- Status: accepted
- Absorbs: ADR-072, ADR-073

Search reads under a shared lock, obsolete queries are preempted by sequence, graph snapshots are built on a blocking worker and cached by revision, and out-of-band edits to an open note are routed through the live editor instead of racing its buffer.

**Search — read-lock concurrency and sequence preemption:**
- The Nucleo `Matcher`'s ~135 KB Smith-Waterman scratchpad lives in a `thread_local! RefCell`, not in `NucleoScorer`; index/path data is immutable during a query. `SearchState::search_files` and `search_content` require only `&self`, so `search_arc.read()` replaces the exclusive write lock. Queries run concurrently across cores and never block note autosaves, Tantivy segment flushes or watcher updates.
- An `AtomicU64` sequence counter issues `next_search_seq()` per query; workers call `is_superseded(seq)` during candidate scoring and snippet extraction and abort obsolete queries in <1 ms, freeing CPU for the latest keystroke. One thread-local matcher buffer per fuzzy-matching worker (~135 KB) is the accepted cost.

**Graph — asynchronous delivery and revision-keyed cache:**
- `get_graph` is async and delegates snapshot construction/encoding to `spawn_blocking`, keeping the IPC thread available on a miss. `build_graph_snapshot` derives nodes from the in-memory `Vault` plus the caller's current `FlatTreeNode` slice; it never walks the filesystem or calls `Path::exists()`. A published flat tree is reused only when its source revision matches the vault, otherwise the worker rebuilds it.
- `Vault::graph_revision()` combines the note-graph and `AssetIndex` revisions; note, tag/link, asset and asset-relationship mutations advance them, and `VaultSession` adds a tree-cache revision advanced on tree publication. The cache key is `(note_graph_revision, asset_index_revision, tree_cache_revision)`. `GenerationToken` is the session-lifetime/stale-worker guard, not the graph content version.
- The active `VaultSession` owns the encoded snapshot cache. A miss is single-flight per session; after acquiring the build lock the command rechecks the revision and publishes bytes only if the session is current and the revision is unchanged. Entries are created on demand, never pre-encoded at boot. No sub-millisecond IPC or end-to-end latency claim is made. Each active session retains one encoded buffer, scaling with graph size.

**Active document mutation coordinator:**
- A sidebar/task/metadata edit first asks `editorControllerRegistry` whether the path has an open controller with a live document. If so it dispatches a CM6 transaction (`view.dispatch`), letting `ChangeDesc.mapPos` shift line offsets and cursor positions, and marks the standard debounced save manager dirty. If not, it invokes the Rust command for closed notes.
- Backend commands accept `expected_line: Option<String>` and fail closed with a validation error when the on-disk line no longer matches — no stale line number may corrupt a different line. `write_and_reindex` registers a self-write marker first (ADR-063), so the watcher suppresses its own echo while the coordinator owns the document.
- Implementation leans on existing primitives rather than duplicating `basalt-tasks` in TypeScript: `flushPathIfDirty(path)` flushes uncommitted editor text before Rust's `toggle_task` performs atomic status cycling, recurrence cloning and reindexing on the clean disk file; `reloadPath`/`reloadTabContent` then update open panes via non-destructive CM6 transactions, preserving scroll/selection and resetting dirty status.

**Non-goals:** no synthetic 25k graph as a benchmark tier (the real snapshot decode + rebuild path is the measured material); no filesystem walk on the IPC thread; no direct disk write to a path with an open editor buffer.
