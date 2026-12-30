//! Vault session container (ADR-038).
//!
//! Bundles all resources strictly scoped to an active vault behind fine-grained
//! inner locks and managed via Atomic Pointer Swap (RCU) on `AppState`.

use basalt_search::SearchState;
use basalt_types::GenerationToken;
use basalt_vault::asset_index::compute_md5_bytes;
use basalt_vault::{watcher::VaultWatcher, Vault};
use parking_lot::{Mutex, RwLock};
use std::collections::{HashMap, HashSet, VecDeque};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct GraphSnapshotRevision {
    pub vault: basalt_vault::VaultGraphRevision,
    pub tree_revision: u64,
}

pub(crate) type GraphCommunityCacheEntry = ((GraphSnapshotRevision, u64), Arc<Vec<u32>>);

/// Maximum aggregate memory capacity for in-memory note bodies (16 MB).
/// The cache is a tab-switch optimisation, not the note source of truth: a miss
/// re-reads the file. Sized to hold a few hundred average notes, so a large
/// vault cannot pin tens of megabytes of bodies while idle.
pub const BODY_CACHE_MAX_BYTES: u64 = 16 * 1024 * 1024;
/// Maximum note size admitted into memory cache (512 KB). Larger files bypass cache to prevent eviction thrashing.
pub const BODY_CACHE_MAX_NOTE_BYTES: usize = 512 * 1024;

/// How long an app-originated write marker suppresses its watcher echo.
///
/// Markers are bounded in time so a missed watcher event (folder rename,
/// dropped notification, switched vault) can never leave an unbounded path
/// set that swallows a real external edit hours later.
pub(crate) const SELF_WRITE_TTL: Duration = Duration::from_secs(3);

/// Lifetime of a prepared trash-delete plan. Plans live on the owning
/// `VaultSession`, so a vault switch drops every pending plan with the
/// session.
pub(crate) const PENDING_DELETE_PLAN_TTL: Duration = Duration::from_secs(300);

pub(crate) struct PendingDeleteTarget {
    pub target_key: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub self_write_paths: Vec<PathBuf>,
    pub text_leaves: Vec<(String, String)>,
}

pub(crate) struct PendingDeletePlan {
    pub targets: Vec<PendingDeleteTarget>,
    pub created_at: Instant,
}

pub(crate) fn prune_expired_delete_plans(
    plans: &mut HashMap<String, PendingDeletePlan>,
    now: Instant,
    ttl: Duration,
) {
    plans.retain(|_, plan| now.saturating_duration_since(plan.created_at) < ttl);
}

/// Per-session in-memory throttle for 5-minute file-recovery captures.
#[derive(Default)]
struct RecoveryThrottle {
    /// Upper bound of the current throttle window (now + 5 min) for paths
    /// this session has already committed a capture (or queued inside one).
    next_due_ms: HashMap<String, u64>,
    /// Paths edited inside the window whose latest bytes still need a capture
    /// on flush; mirrors the durable pending set without a DB write per save.
    pending: std::collections::HashSet<String>,
}

/// Per-note body revisions replace the vault-wide `body_revision` cache key
/// for backlink/outgoing-link caches: editing one note only invalidates
/// entries whose captured dependency set includes that note.
#[derive(Default)]
struct NoteRevisions {
    next: u64,
    by_path: HashMap<String, u64>,
}

const FNV_OFFSET: u32 = 0x811c_9dc5;
const FNV_PRIME: u32 = 0x0100_0193;

#[inline]
fn fnv1a_step(hash: u32, unit: u16) -> u32 {
    (hash ^ u32::from(unit)).wrapping_mul(FNV_PRIME)
}

#[inline]
fn fnv1a_bytes_update(mut hash: u32, bytes: &[u8]) -> u32 {
    for &b in bytes {
        hash = (hash ^ u32::from(b)).wrapping_mul(FNV_PRIME);
    }
    hash
}

/// Exact renderer `savedTextFingerprint` reference: length and full FNV-1a
/// over UTF-16 code units plus the bounded head/mid/tail sample (whole text
/// for <=128 code units). Unit offsets can split surrogate pairs exactly as
/// JS `String.prototype.slice` does.
///
/// Uses an ASCII fast path and a zero-heap streaming UTF-16 pass with stack
/// `[u16; 64]` head/tail ring buffers.
pub(crate) fn saved_text_fingerprint_parts(text: &str) -> (u32, u32, u32) {
    if text.is_ascii() {
        let bytes = text.as_bytes();
        let length = bytes.len() as u32;
        let full = fnv1a_bytes_update(FNV_OFFSET, bytes);
        let sample = if bytes.len() <= 128 {
            full
        } else {
            let mid = bytes.len() / 2 - 32;
            let h = fnv1a_bytes_update(FNV_OFFSET, &bytes[..64]);
            let h = fnv1a_bytes_update(h, &bytes[mid..mid + 64]);
            fnv1a_bytes_update(h, &bytes[bytes.len() - 64..])
        };
        return (length, full, sample);
    }

    let mut full = FNV_OFFSET;
    let mut head = [0u16; 64];
    let mut tail = [0u16; 64];
    let mut length = 0usize;
    for unit in text.encode_utf16() {
        full = fnv1a_step(full, unit);
        if length < 64 {
            head[length] = unit;
        }
        tail[length & 63] = unit;
        length += 1;
    }
    let sample = if length <= 128 {
        full
    } else {
        let mid = length / 2 - 32;
        let mut h = FNV_OFFSET;
        for &unit in &head {
            h = fnv1a_step(h, unit);
        }
        for unit in text.encode_utf16().skip(mid).take(64) {
            h = fnv1a_step(h, unit);
        }
        let tail_start = length & 63;
        for i in 0..64 {
            h = fnv1a_step(h, tail[(tail_start + i) & 63]);
        }
        h
    };
    (length as u32, full, sample)
}

#[inline]
pub(crate) fn format_fingerprint((length, full, sample): (u32, u32, u32)) -> String {
    format!("{length}:{full:x}:{sample:x}")
}

pub(crate) fn saved_text_fingerprint(text: &str) -> String {
    format_fingerprint(saved_text_fingerprint_parts(text))
}

#[inline]
pub(crate) fn md5_hex(rev: &[u8; 16]) -> String {
    basalt_types::asset::content_hash_to_hex(rev)
}

#[inline]
pub(crate) fn md5_from_hex(hex: &str) -> [u8; 16] {
    basalt_types::asset::content_hash_from_hex(hex).expect("valid 32-character MD5 hex digest")
}

/// One cached note body with the metadata derived while the bytes were in
/// hand, so cache hits return `rev` and `fingerprint` without rehashing.
/// Both fields stay inline: no per-note heap strings are retained.
#[derive(Debug, Clone)]
pub(crate) struct CachedNote {
    pub(crate) content: Arc<str>,
    pub(crate) rev: [u8; 16],
    pub(crate) fingerprint: (u32, u32, u32),
}

impl CachedNote {
    pub(crate) fn new(content: &str) -> Self {
        Self {
            content: Arc::from(content),
            rev: compute_md5_bytes(content.as_bytes()),
            fingerprint: saved_text_fingerprint_parts(content),
        }
    }

    pub(crate) fn rev_hex(&self) -> String {
        md5_hex(&self.rev)
    }

    pub(crate) fn fingerprint_string(&self) -> String {
        format_fingerprint(self.fingerprint)
    }
}

/// Monotonic cancellation ticket for superseded background work.
///
/// Each new request takes a ticket via [`CancelSeq::next`]; a worker polls
/// [`CancelSeq::is_superseded`] and aborts as soon as a later request has
/// arrived. One instance per cancellable pipeline (file search, content
/// search, unlinked mentions) so a new request never cancels an unrelated one.
#[derive(Debug, Default)]
pub struct CancelSeq(AtomicU64);

impl CancelSeq {
    #[inline]
    pub fn next(&self) -> u64 {
        self.0.fetch_add(1, Ordering::Relaxed) + 1
    }

    #[inline]
    pub fn is_superseded(&self, ticket: u64) -> bool {
        self.0.load(Ordering::Relaxed) > ticket
    }
}

/// Take the next ticket on the named channel's sequence. Only the known
/// search surfaces get their own sequence; anything else (absent, empty, or
/// unrecognized — e.g. wire payloads predating channels) shares `default`,
/// which also bounds the channel map to the four entries below.
fn channel_ticket(
    channels: &Mutex<HashMap<String, Arc<CancelSeq>>>,
    channel: Option<&str>,
) -> (Arc<CancelSeq>, u64) {
    let key = match channel.map(str::trim) {
        Some(name @ ("overlay" | "dock" | "agent")) => name.to_string(),
        _ => "default".to_string(),
    };
    let seq = {
        let mut guard = channels.lock();
        Arc::clone(guard.entry(key).or_default())
    };
    let ticket = seq.next();
    (seq, ticket)
}

/// Lock key for a write target: two spellings of one file (`..`, a symlinked
/// parent) resolve to one canonical path, so they share one mutex. Falls back
/// to the given path when resolution fails.
fn canonical_lock_path(path: &Path) -> PathBuf {
    if path.exists() {
        return basalt_types::path_utils::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    }
    let mut ancestor = path;
    while std::fs::symlink_metadata(ancestor).is_err() {
        let Some(parent) = ancestor.parent() else {
            return path.to_path_buf();
        };
        ancestor = parent;
    }
    match basalt_types::path_utils::canonicalize(ancestor) {
        Ok(canonical) => match path.strip_prefix(ancestor) {
            Ok(suffix) => canonical.join(suffix),
            Err(_) => path.to_path_buf(),
        },
        Err(_) => path.to_path_buf(),
    }
}

pub struct VaultSession {
    pub token: GenerationToken,
    pub path: PathBuf,
    pub vault: Arc<RwLock<Vault>>,
    pub search: Arc<RwLock<Option<SearchState>>>,
    pub watcher: RwLock<Option<VaultWatcher>>,
    pub vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    pub workspace_db: Arc<RwLock<Option<crate::workspace::WorkspaceDb>>>,
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    /// Bounded TTL source of truth for self-write suppression; the legacy
    /// `self_writes` set above stays mirrored for plugin/detached compatibility.
    self_write_ttl: Mutex<HashMap<PathBuf, Instant>>,
    /// Monotonic per-note revisions for link-query cache keys.
    note_revisions: Mutex<NoteRevisions>,
    /// In-memory 5-minute file-recovery capture throttle.
    recovery_throttle: Mutex<RecoveryThrottle>,
    /// High-water mark of frontmatter pool strings already persisted to
    /// `VaultDb`. Saves clone the pool only when new strings appended; steady
    /// autosaves pass `None` and avoid cloning the whole dictionary.
    persisted_frontmatter_pool_len: AtomicUsize,
    /// High-water mark of unified symbol arena strings persisted to `VaultDb`.
    persisted_string_arena_len: AtomicUsize,
    /// Vault-wide structural mutation lock: lane writes/deletes/renames and
    /// folder creation hold a shared guard; folder-tree rename holds the
    /// exclusive guard so its snapshot/rename/tail is serialized against them.
    pub structural_lock: Arc<RwLock<()>>,
    pub is_cancelled: Arc<AtomicBool>,
    pub indexing_source: basalt_types::GenerationSource,
    pub file_search: Mutex<HashMap<String, Arc<CancelSeq>>>,
    pub content_search: Mutex<HashMap<String, Arc<CancelSeq>>>,
    pub unlinked_search: CancelSeq,
    pub graph_tree_revision: std::sync::atomic::AtomicU64,
    /// Absolute revision for `vault://batch-file-changed` (ADR-107).
    pub data_revision: Arc<AtomicU64>,
    /// Monotonic revision bumped on note body writes/removals so link query caches
    /// never serve stale line numbers, excerpts, or anchors after prose edits.
    pub body_revision: Arc<AtomicU64>,
    pub change_publisher: Arc<crate::core::change::ChangePublisher>,
    /// High-performance in-memory text cache for fast note open and tab switching (<15µs).
    pub(crate) body_cache: moka::sync::Cache<String, CachedNote>,
    /// Revision-keyed backlink query cache (`(link_revision, dependency_revision, rel_path)`).
    pub(crate) backlinks_cache:
        moka::sync::Cache<(u64, u64, String), Vec<basalt_vault::BacklinkContext>>,
    /// Revision-keyed outgoing-link query cache (`(link_revision, dependency_revision, rel_path)`).
    pub(crate) outgoing_links_cache:
        moka::sync::Cache<(u64, u64, String), Vec<basalt_vault::OutgoingLink>>,
    /// Per-canonical-path write locks serializing concurrent in-app writes to one note.
    note_write_locks: Mutex<HashMap<PathBuf, Weak<Mutex<()>>>>,
    /// Vault-scoped cached `base query session` LRU (ADR-0128, ADR-0143).
    pub(crate) base_sessions: Arc<Mutex<crate::commands::bases::BaseSessionCache>>,
    /// Vault-scoped native graph sessions (ADR-0148).
    pub(crate) graph_sessions: Arc<Mutex<crate::commands::graph_session::GraphSessionCache>>,
    /// Revision-keyed cached `GraphSnapshot` so filter/layout toggles skip rebuilding.
    pub(crate) graph_snapshot_cache:
        Mutex<Option<(GraphSnapshotRevision, Arc<basalt_vault::GraphSnapshot>)>>,
    /// Small LRU cache of Louvain community labels keyed by `(revision, topology_hash)`.
    pub(crate) graph_community_cache: Mutex<VecDeque<GraphCommunityCacheEntry>>,
    /// Session-scoped prepared trash-delete plans; dropped on vault switch
    /// and cleared on cancel so a stale plan can never target another vault.
    pending_delete_plans: Mutex<HashMap<String, PendingDeletePlan>>,
    next_delete_plan_id: AtomicU64,
}
fn raise_atomic_usize(target: &AtomicUsize, len: usize) {
    let mut current = target.load(Ordering::Acquire);
    while len > current {
        match target.compare_exchange_weak(current, len, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => break,
            Err(next) => current = next,
        }
    }
}

impl VaultSession {
    pub fn new(path: PathBuf, token: GenerationToken) -> Self {
        let data_revision = Arc::new(AtomicU64::new(0));
        let change_publisher = Arc::new(crate::core::change::ChangePublisher::new(
            token.clone(),
            Arc::clone(&data_revision),
        ));
        let vault = {
            let mut vault = Vault::new();
            let publisher = Arc::clone(&change_publisher);
            vault.set_change_sink(Arc::new(move |change| publisher.record_app(change)));
            vault
        };
        let base_sessions = Arc::new(Mutex::new(crate::commands::bases::BaseSessionCache::new()));
        let graph_sessions = Arc::new(Mutex::new(
            crate::commands::graph_session::GraphSessionCache::new(),
        ));
        Self {
            token,
            path,
            vault: Arc::new(RwLock::new(vault)),
            search: Arc::new(RwLock::new(None)),
            watcher: RwLock::new(None),
            vault_db: Arc::new(RwLock::new(None)),
            workspace_db: Arc::new(RwLock::new(None)),
            self_writes: Arc::new(Mutex::new(HashSet::new())),
            self_write_ttl: Mutex::new(HashMap::new()),
            note_revisions: Mutex::new(NoteRevisions::default()),
            recovery_throttle: Mutex::new(RecoveryThrottle::default()),
            persisted_frontmatter_pool_len: AtomicUsize::new(0),
            persisted_string_arena_len: AtomicUsize::new(0),
            structural_lock: Arc::new(RwLock::new(())),
            is_cancelled: Arc::new(AtomicBool::new(false)),
            indexing_source: basalt_types::GenerationSource::new(0),
            file_search: Mutex::new(HashMap::new()),
            content_search: Mutex::new(HashMap::new()),
            unlinked_search: CancelSeq::default(),
            graph_tree_revision: std::sync::atomic::AtomicU64::new(0),
            data_revision,
            body_revision: Arc::new(AtomicU64::new(0)),
            change_publisher,
            body_cache: moka::sync::Cache::builder()
                .max_capacity(BODY_CACHE_MAX_BYTES)
                .weigher(|_key, val: &CachedNote| val.content.len().min(u32::MAX as usize) as u32)
                .build(),
            backlinks_cache: moka::sync::Cache::builder().max_capacity(256).build(),
            outgoing_links_cache: moka::sync::Cache::builder().max_capacity(256).build(),
            note_write_locks: Mutex::new(HashMap::new()),
            base_sessions,
            graph_sessions,
            graph_snapshot_cache: Mutex::new(None),
            graph_community_cache: Mutex::new(VecDeque::with_capacity(4)),
            pending_delete_plans: Mutex::new(HashMap::new()),
            next_delete_plan_id: AtomicU64::new(1),
        }
    }

    /// Store a prepared delete plan under a generation-fenced id. Expired
    /// plans are pruned on every insert.
    pub(crate) fn store_delete_plan(
        &self,
        targets: Vec<PendingDeleteTarget>,
        now: Instant,
    ) -> String {
        let seq = self.next_delete_plan_id.fetch_add(1, Ordering::Relaxed);
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        self.token.hash(&mut hasher);
        (self as *const Self as usize).hash(&mut hasher);
        let plan_id = format!("del-{:x}-{seq}", hasher.finish());
        let mut plans = self.pending_delete_plans.lock();
        prune_expired_delete_plans(&mut plans, now, PENDING_DELETE_PLAN_TTL);
        plans.insert(
            plan_id.clone(),
            PendingDeletePlan {
                targets,
                created_at: now,
            },
        );
        plan_id
    }

    /// Take a prepared delete plan from this session. A stale generation can
    /// never hand out a plan, even if the session handle outlives the switch.
    pub(crate) fn take_delete_plan(&self, plan_id: &str) -> Option<PendingDeletePlan> {
        let mut plans = self.pending_delete_plans.lock();
        if self.token.is_stale() {
            return None;
        }
        plans.remove(plan_id)
    }

    /// Per-channel content-search ticket (ADR-0140 decision 40): a query on
    /// one surface (overlay, dock, agent) must never supersede another
    /// surface's in-flight query.
    pub fn content_search_ticket(&self, channel: Option<&str>) -> (Arc<CancelSeq>, u64) {
        channel_ticket(&self.content_search, channel)
    }

    /// Per-channel file-search ticket; same isolation as content search.
    pub fn file_search_ticket(&self, channel: Option<&str>) -> (Arc<CancelSeq>, u64) {
        channel_ticket(&self.file_search, channel)
    }

    pub(crate) fn note_write_lock(&self, path: &Path) -> Arc<Mutex<()>> {
        let key = canonical_lock_path(path);
        self.note_write_lock_canonical(key)
    }

    /// Same as [`Self::note_write_lock`] when the caller has already
    /// canonicalized `key`, avoiding a redundant filesystem canonicalize pass.
    pub(crate) fn note_write_lock_canonical(&self, key: PathBuf) -> Arc<Mutex<()>> {
        let mut locks = self.note_write_locks.lock();
        if let Some(lock) = locks.get(&key).and_then(Weak::upgrade) {
            return lock;
        }
        if locks.len() >= 1024 {
            locks.retain(|_, weak| weak.strong_count() > 0);
        }
        let lock = Arc::new(Mutex::new(()));
        locks.insert(key, Arc::downgrade(&lock));
        lock
    }

    #[inline]
    pub(crate) fn get_cached_note(&self, path: &str) -> Option<String> {
        self.get_cached_note_arc(path).map(|c| c.to_string())
    }

    /// Arc-backed cache read: callers that stream raw bytes can borrow the
    /// shared body without cloning it into an owned `String`.
    #[inline]
    pub(crate) fn get_cached_note_arc(&self, path: &str) -> Option<Arc<str>> {
        self.body_cache.get(path).map(|note| note.content)
    }

    /// Full cache entry including the precomputed revision and fingerprint.
    #[inline]
    pub(crate) fn get_cached_note_entry(&self, path: &str) -> Option<CachedNote> {
        self.body_cache.get(path)
    }

    pub(crate) fn read_note_cached_or_disk(&self, path: &str) -> Option<String> {
        let rel_key = basalt_types::VaultPath::from_fs_path(&self.path, Path::new(path))
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path.to_string());
        if let Some(cached) = self.get_cached_note(&rel_key) {
            return Some(cached);
        }
        let target = if Path::new(path).is_absolute() {
            PathBuf::from(path)
        } else {
            self.path.join(path)
        };
        let content = std::fs::read_to_string(target).ok()?;
        self.cache_note(rel_key, &content);
        Some(content)
    }

    #[inline]
    pub(crate) fn cache_note(&self, path: String, content: &str) -> CachedNote {
        let note = CachedNote::new(content);
        self.cache_cached_note(path, note.clone());
        note
    }

    #[inline]
    pub(crate) fn cache_cached_note(&self, path: String, note: CachedNote) {
        if note.content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
            self.body_cache.insert(path, note);
        } else {
            self.body_cache.invalidate(&path);
        }
    }

    #[inline]
    pub(crate) fn invalidate_cached_note(&self, path: &str) {
        self.body_cache.invalidate(path);
        self.bump_body_revision();
    }

    #[cfg(test)]
    #[inline]
    pub(crate) fn body_revision(&self) -> u64 {
        self.body_revision.load(Ordering::Acquire)
    }

    #[inline]
    pub(crate) fn bump_body_revision(&self) {
        self.body_revision.fetch_add(1, Ordering::AcqRel);
    }

    fn prune_self_writes_locked(
        ttl: &mut HashMap<PathBuf, Instant>,
        legacy: &mut HashSet<PathBuf>,
        now: Instant,
    ) {
        if ttl.is_empty() && legacy.is_empty() {
            return;
        }
        ttl.retain(|path, expires| {
            if *expires <= now {
                legacy.remove(path);
                false
            } else {
                true
            }
        });
    }

    /// Register one app-originated path (and mirror it into `self_writes`).
    pub(crate) fn register_self_write_path(&self, path: &Path) {
        self.register_self_write_paths(std::slice::from_ref(&path.to_path_buf()));
    }

    pub(crate) fn register_self_write_paths(&self, paths: &[PathBuf]) {
        if paths.is_empty() {
            return;
        }
        let now = Instant::now();
        let expires = now + SELF_WRITE_TTL;
        let mut ttl = self.self_write_ttl.lock();
        let mut legacy = self.self_writes.lock();
        Self::prune_self_writes_locked(&mut ttl, &mut legacy, now);
        for path in paths {
            ttl.insert(path.clone(), expires);
            legacy.insert(path.clone());
        }
    }

    pub(crate) fn rollback_self_write_path(&self, path: &Path) {
        self.self_write_ttl.lock().remove(path);
        self.self_writes.lock().remove(path);
    }

    /// Consume a self-write marker matching `path` exactly or by directory
    /// prefix (a renamed folder marker covers its descendants). Ancestor
    /// markers stay until their TTL expires so every child event in the
    /// rename batch is covered, then expire instead of leaking forever.
    pub(crate) fn take_self_write_path(&self, path: &Path) -> bool {
        let now = Instant::now();
        let mut ttl = self.self_write_ttl.lock();
        let mut legacy = self.self_writes.lock();
        Self::prune_self_writes_locked(&mut ttl, &mut legacy, now);
        if ttl.remove(path).is_some() {
            legacy.remove(path);
            return true;
        }
        if ttl.keys().any(|entry| entry != path && path.starts_with(entry)) {
            legacy.remove(path);
            return true;
        }
        // Legacy-only markers (detached plugin ports and tests that insert
        // directly into the set) still suppress their exact path.
        legacy.remove(path)
    }

    /// Prune expired self-write markers (called at watcher batch boundaries).
    pub(crate) fn prune_self_writes(&self) {
        let now = Instant::now();
        let mut ttl = self.self_write_ttl.lock();
        let mut legacy = self.self_writes.lock();
        Self::prune_self_writes_locked(&mut ttl, &mut legacy, now);
    }

    /// Test hook: move all self-write markers past their TTL without sleeping.
    #[cfg(test)]
    pub(crate) fn expire_self_writes_for_test(&self) {
        let now = Instant::now() + SELF_WRITE_TTL + Duration::from_millis(1);
        let mut ttl = self.self_write_ttl.lock();
        let mut legacy = self.self_writes.lock();
        Self::prune_self_writes_locked(&mut ttl, &mut legacy, now);
    }

    #[cfg(test)]
    pub(crate) fn note_revision(&self, path: &str) -> u64 {
        self.note_revisions
            .lock()
            .by_path
            .get(path)
            .copied()
            .unwrap_or(0)
    }

    pub(crate) fn bump_note_revision(&self, path: &str) {
        let mut revs = self.note_revisions.lock();
        revs.next = revs.next.wrapping_add(1).max(1);
        let next = revs.next;
        revs.by_path.insert(path.to_string(), next);
    }

    pub(crate) fn bump_note_revisions<I, S>(&self, paths: I)
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut revs = self.note_revisions.lock();
        for path in paths {
            revs.next = revs.next.wrapping_add(1).max(1);
            let next = revs.next;
            revs.by_path.insert(path.as_ref().to_string(), next);
        }
    }

    /// Combined per-note revision for a query whose result depends on the
    /// listed dependency paths (order-independent and bounded).
    pub(crate) fn link_cache_revision<I, S>(&self, paths: I) -> u64
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let revs = self.note_revisions.lock();
        let mut sorted: Vec<String> = paths
            .into_iter()
            .map(|p| p.as_ref().to_string())
            .collect();
        sorted.sort_unstable();
        sorted.dedup();
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        sorted.len().hash(&mut hasher);
        for path in sorted {
            path.hash(&mut hasher);
            revs.by_path
                .get(&path)
                .copied()
                .unwrap_or(0)
                .hash(&mut hasher);
        }
        hasher.finish()
    }

    /// True when `path` was captured or queued inside the current 5-minute
    /// recovery window; records it as pending so flush still snapshots it.
    pub(crate) fn recovery_in_window(&self, path: &str, now_ms: u64) -> bool {
        let mut throttle = self.recovery_throttle.lock();
        match throttle.next_due_ms.get(path).copied() {
            Some(due) if now_ms < due => {
                throttle.pending.insert(path.to_string());
                true
            }
            Some(_) => {
                throttle.next_due_ms.remove(path);
                false
            }
            None => false,
        }
    }

    /// Record a recovery capture outcome in memory. Only genuinely captured
    /// snapshots start a fresh 5-minute throttle window; identical-content or
    /// already-throttled skips must not push the window forward.
    pub(crate) fn note_recovery_outcome(&self, path: &str, now_ms: u64, captured: bool) {
        let mut throttle = self.recovery_throttle.lock();
        if captured {
            throttle.next_due_ms.insert(
                path.to_string(),
                now_ms.saturating_add(crate::core::workspace::RECOVERY_INTERVAL_MS),
            );
            throttle.pending.remove(path);
        }
    }

    pub(crate) fn pending_recovery_paths(&self) -> Vec<String> {
        let mut paths: Vec<String> = self
            .recovery_throttle
            .lock()
            .pending
            .iter()
            .cloned()
            .collect();
        paths.sort_unstable();
        paths
    }

    pub(crate) fn clear_recovery_pending(&self, path: &str) {
        self.recovery_throttle.lock().pending.remove(path);
    }

    pub(crate) fn persisted_frontmatter_pool_len(&self) -> usize {
        self.persisted_frontmatter_pool_len
            .load(Ordering::Acquire)
    }

    pub(crate) fn persisted_string_arena_len(&self) -> usize {
        self.persisted_string_arena_len.load(Ordering::Acquire)
    }

    pub(crate) fn mark_vault_strings_persisted(&self, pool_len: usize, arena_len: usize) {
        raise_atomic_usize(&self.persisted_frontmatter_pool_len, pool_len);
        raise_atomic_usize(&self.persisted_string_arena_len, arena_len);
    }
    pub(crate) fn graph_snapshot_revision(&self, vault: &Vault) -> GraphSnapshotRevision {
        GraphSnapshotRevision {
            vault: vault.graph_revision(),
            tree_revision: self.graph_tree_revision(),
        }
    }

    pub(crate) fn cached_tree(
        &self,
        cache: &Mutex<Option<crate::app_state::CachedTree>>,
        vault: &Vault,
        sort_order: Option<basalt_types::FileSortOrder>,
    ) -> Option<(u64, Arc<[u8]>)> {
        let guard = cache.lock();
        let (vault_path, bytes, source_revision, cached_sort) = guard.as_ref()?.get(&self.token)?;
        // The tree payload reads the path set, leaf kind, and timestamps — not
        // links, tags, or assets (ADR-107 revision split).
        if vault_path != self.path.to_string_lossy().as_ref()
            || vault.graph_revision().note_revision != source_revision.note_revision
            || sort_order.is_some_and(|expected| expected != *cached_sort)
        {
            return None;
        }
        Some((self.graph_tree_revision(), Arc::clone(bytes)))
    }

    pub(crate) fn graph_tree_revision(&self) -> u64 {
        self.graph_tree_revision.load(Ordering::Acquire)
    }

    pub(crate) fn bump_graph_tree_revision(&self) {
        self.graph_tree_revision.fetch_add(1, Ordering::AcqRel);
    }

    /// Query one viewport window from this session's cached `base query session`.
    /// Queued relative-path delta notifications are applied lazily here, before
    /// serving the window, so inactive sessions pay no rebuild cost.
    #[allow(clippy::too_many_arguments)]
    pub fn query_base_window(
        &self,
        vault: &Vault,
        path: &str,
        source: &str,
        view: Option<&str>,
        search: Option<&str>,
        offset: usize,
        count: usize,
    ) -> Result<basalt_bases::BaseResult, basalt_bases::BaseError> {
        self.base_sessions
            .lock()
            .query_window(vault, path, source, view, search, offset, count)
    }

    /// Mark cached Base query sessions dirty for the given vault-relative
    /// changed/deleted paths, which are known to account for every vault
    /// revision in `from..=through` (the write lane captures that span under
    /// its vault write lock). This queues lazy delta work for the next window
    /// query and performs no query work on inactive sessions.
    pub fn notify_base_sessions_changed<I, S>(
        &self,
        from: basalt_vault::VaultGraphRevision,
        through: basalt_vault::VaultGraphRevision,
        paths: I,
    ) where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        self.base_sessions
            .lock()
            .mark_write_paths_changed(from, through, paths);
    }

    /// Drop every cached Base query session owned by this session.
    pub fn clear_base_sessions(&self) {
        self.base_sessions.lock().clear();
    }

    /// Drop every graph cache owned by this session.
    pub fn clear_graph_sessions(&self) {
        self.graph_sessions.lock().clear();
        *self.graph_snapshot_cache.lock() = None;
        self.graph_community_cache.lock().clear();
    }

    /// Disarm watcher and flag the session as cancelled so background batches exit immediately.
    pub fn cancel(&self) {
        *self.watcher.write() = None;
        self.is_cancelled.store(true, Ordering::Relaxed);
        self.clear_base_sessions();
        self.clear_graph_sessions();
        self.pending_delete_plans.lock().clear();
    }

    /// Open and retain the workspace database for the session's vault path.
    pub fn install_workspace_db(&self) -> Result<(), crate::error::AppError> {
        let db = crate::workspace::open_workspace_db(&self.path.to_string_lossy())
            .map_err(|error| crate::error::AppError::Workspace(error.to_string()))?;
        *self.workspace_db.write() = Some(db);
        Ok(())
    }

    pub fn current_workspace_db(&self) -> Option<crate::workspace::WorkspaceDb> {
        self.workspace_db.read().clone()
    }

    pub fn clear_workspace_db(&self) {
        *self.workspace_db.write() = None;
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_tickets_are_per_channel() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        let (overlay_seq, overlay_ticket) = session.content_search_ticket(Some("overlay"));
        let (dock_seq, _dock_ticket) = session.content_search_ticket(Some("dock"));
        assert!(
            !overlay_seq.is_superseded(overlay_ticket),
            "a dock query must not supersede an in-flight overlay query"
        );
        let (_next_seq, next_ticket) = session.content_search_ticket(Some("overlay"));
        assert!(
            overlay_seq.is_superseded(overlay_ticket),
            "a newer overlay query supersedes the previous overlay ticket"
        );
        assert!(!dock_seq.is_superseded(_dock_ticket));
        let _ = next_ticket;
        // Absent/empty/unknown channels share the default sequence.
        let (default_seq, default_ticket) = session.content_search_ticket(None);
        let (_again_seq, _again_ticket) = session.content_search_ticket(Some(""));
        assert!(default_seq.is_superseded(default_ticket));
        let (unknown_seq, unknown_ticket) = session.content_search_ticket(Some("bogus"));
        let (_next_default_seq, _next_default_ticket) = session.content_search_ticket(None);
        assert!(unknown_seq.is_superseded(unknown_ticket));
    }

    #[test]
    fn note_write_lock_shares_mutex_per_canonical_path_and_reclaims_dropped_entries() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        let a1 = session.note_write_lock(Path::new("/vault/a.md"));
        let a2 = session.note_write_lock(Path::new("/vault/a.md"));
        let b1 = session.note_write_lock(Path::new("/vault/b.md"));

        assert!(Arc::ptr_eq(&a1, &a2));
        assert!(!Arc::ptr_eq(&a1, &b1));

        let weak_a = Arc::downgrade(&a1);
        drop(a1);
        drop(a2);
        assert!(weak_a.upgrade().is_none());

        let a3 = session.note_write_lock(Path::new("/vault/a.md"));
        assert_eq!(Arc::strong_count(&a3), 1);
    }

    #[test]
    fn note_write_lock_shares_mutex_across_spellings_of_one_target() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir_all(&sub).unwrap();
        let file = dir.path().join("a.md");
        std::fs::write(&file, "x").unwrap();
        let dotted = sub.join("..").join("a.md");
        let session = VaultSession::new(
            dir.path().to_path_buf(),
            basalt_types::GenerationSource::new(0).token(),
        );

        let plain = session.note_write_lock(&file);
        let alternate = session.note_write_lock(&dotted);
        let canonical = basalt_types::path_utils::canonicalize(&file).unwrap();
        let pre_canonical = session.note_write_lock_canonical(canonical);

        assert!(Arc::ptr_eq(&plain, &alternate));
        assert!(Arc::ptr_eq(&plain, &pre_canonical));
    }

    #[test]
    fn cached_note_arc_reads_share_the_backing_body_without_owned_string_clone() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        session.cache_note("note.md".to_string(), "shared body");
        let first = session.get_cached_note_arc("note.md").expect("cached arc");
        let second = session.get_cached_note_arc("note.md").expect("cached arc");
        assert_eq!(first.as_ref(), "shared body");
        assert!(Arc::ptr_eq(&first, &second));
        assert_eq!(
            session.get_cached_note("note.md").as_deref(),
            Some("shared body")
        );
        assert!(session.get_cached_note_arc("missing.md").is_none());

        let oversized = "x".repeat(BODY_CACHE_MAX_NOTE_BYTES + 1);
        session.cache_note("large.md".to_string(), &oversized);
        assert!(session.get_cached_note_arc("large.md").is_none());
    }

    /// Shared parity table with the renderer's `savedTextFingerprint`
    /// reference (`packages/app-api/src/document/fingerprint.ts`): ASCII, CJK,
    /// emoji/surrogate pairs, CRLF, BOM, empty, the <=128 whole-text rule, and
    /// more-than-128 head/mid/tail samples including a midpoint that splits a
    /// surrogate pair.
    #[test]
    fn saved_text_fingerprint_matches_shared_js_parity_vectors() {
        let long_ascii = "a".repeat(200);
        let long_surrogate = format!("a{}", "🚀".repeat(70));
        let long_mixed = "日本語と🚀のノート\r\n".repeat(12);
        let vectors: [(&str, &str, &str); 10] = [
            ("ascii", "hello", "5:4f9f2cab:4f9f2cab"),
            (
                "ascii_multiline",
                "# Heading\n\nBody text.\n",
                "22:d3ac1d63:d3ac1d63",
            ),
            ("cjk", "日本語のノート\n中文内容\n", "13:9eeb1954:9eeb1954"),
            ("emoji", "🚀👩‍👩‍👧‍👦✨", "14:9baab662:9baab662"),
            ("crlf", "line one\r\nline two\r\n", "20:da0f7307:da0f7307"),
            ("bom", "\u{feff}# Café\n", "8:25ebc512:25ebc512"),
            ("empty", "", "0:811c9dc5:811c9dc5"),
            ("long_ascii", &long_ascii, "200:4e48052d:29c33205"),
            ("long_surrogate", &long_surrogate, "141:ac48d1d4:e44026a4"),
            ("long_mixed", &long_mixed, "144:3fdea05:10084ec5"),
        ];
        for (name, text, expected) in vectors {
            assert_eq!(
                saved_text_fingerprint(text),
                expected,
                "fingerprint parity for {name}"
            );
        }
    }

    fn saved_text_fingerprint_reference(text: &str) -> String {
        fn fnv1a_units<'a>(units: impl IntoIterator<Item = &'a u16>) -> u32 {
            let mut hash: u32 = FNV_OFFSET;
            for &unit in units {
                hash = fnv1a_step(hash, unit);
            }
            hash
        }
        let units: Vec<u16> = text.encode_utf16().collect();
        let length = units.len();
        let full = fnv1a_units(units.iter());
        let sample = if length <= 128 {
            full
        } else {
            let mid = length / 2 - 32;
            fnv1a_units(
                units[..64]
                    .iter()
                    .chain(units[mid..mid + 64].iter())
                    .chain(units[length - 64..].iter()),
            )
        };
        format!("{length}:{full:x}:{sample:x}")
    }

    #[test]
    fn saved_text_fingerprint_streaming_matches_reference_across_boundaries() {
        // ASCII lengths spanning <=64, 64, 128, and >128 boundaries.
        for len in [0usize, 1, 63, 64, 65, 127, 128, 129, 130, 192, 256, 1024] {
            let s: String = (0..len).map(|i| (b'a' + (i % 26) as u8) as char).collect();
            assert_eq!(
                saved_text_fingerprint(&s),
                saved_text_fingerprint_reference(&s),
                "ascii len {len}"
            );
        }

        // Multibyte UTF-8 (2-byte, 3-byte, 4-byte) around 128/129 UTF-16 code units.
        for prefix in 0..5 {
            for count in [62usize, 63, 64, 65, 90, 120] {
                let s = format!("{}{}", "a".repeat(prefix), "🚀".repeat(count));
                assert_eq!(
                    saved_text_fingerprint(&s),
                    saved_text_fingerprint_reference(&s),
                    "surrogate prefix={prefix} count={count}"
                );
            }
        }

        // Surrogate pairs straddling exact 64-unit head, mid, and tail boundaries.
        // Length = 63 + 2 + 120 = 185:
        // - head ends at 64, splitting pair at (63, 64)
        // - mid = 185/2 - 32 = 60, range 60..124
        // - tail starts at 121
        let head_split = format!("{}🚀{}", "x".repeat(63), "y".repeat(120));
        assert_eq!(
            saved_text_fingerprint(&head_split),
            saved_text_fingerprint_reference(&head_split),
            "head split"
        );

        // Place surrogate pairs so one straddles mid (index mid-1, mid) and
        // one straddles mid+64 (index mid+63, mid+64), plus tail start (len-65, len-64).
        // Total length = 200 => mid = 68, mid+64 = 132, tail_start = 136.
        let mut crafted = String::new();
        crafted.push_str(&"a".repeat(63));
        crafted.push('🚀'); // 63, 64 (splits head boundary 64)
        crafted.push_str(&"b".repeat(2)); // 65, 66
        crafted.push('🔥'); // 67, 68 (splits mid start 68)
        crafted.push_str(&"c".repeat(62)); // 69..131
        crafted.push('✨'); // 131 (BMP)
        crafted.push_str(&"d".repeat(3)); // 132, 133, 134
        crafted.push('🌟'); // 135, 136 (splits tail start 136)
        crafted.push_str(&"e".repeat(63)); // 137..200
        assert_eq!(crafted.encode_utf16().count(), 200);
        assert_eq!(
            saved_text_fingerprint(&crafted),
            saved_text_fingerprint_reference(&crafted),
            "all boundaries split"
        );

        // Mixed 2-byte, 3-byte, and 4-byte UTF-8 with mid+64 split.
        // Total length = 201 => mid = 68, mid+64 = 132, tail_start = 137.
        let mid_end_split = format!(
            "{}é日{}🚀{}",
            "m".repeat(129),
            "", // 129 + 1 + 1 = 131
            "z".repeat(68) // 131 + 2 + 68 = 201; pair at (131, 132) splits mid+64
        );
        assert_eq!(mid_end_split.encode_utf16().count(), 201);
        assert_eq!(
            saved_text_fingerprint(&mid_end_split),
            saved_text_fingerprint_reference(&mid_end_split),
            "mid end split"
        );
    }

    #[test]
    fn self_write_markers_match_descendants_expire_and_never_leak() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        let folder = PathBuf::from("/vault/renamed");
        session.register_self_write_path(&folder);
        assert!(session.take_self_write_path(&Path::new("/vault/renamed/note.md")));
        // The folder marker survives so sibling events in the rename batch are
        // covered too.
        assert!(session.take_self_write_path(&Path::new("/vault/renamed/sub/a.md")));
        assert!(session.take_self_write_path(&folder));
        assert!(!session.take_self_write_path(&folder));

        session.register_self_write_path(&folder);
        session.expire_self_writes_for_test();
        assert!(
            !session.take_self_write_path(&Path::new("/vault/renamed/note.md")),
            "an expired folder marker must not swallow future external edits"
        );
        assert!(
            session.self_writes.lock().is_empty(),
            "the mirrored legacy set expires with the TTL map"
        );
    }

    #[test]
    fn per_note_revisions_only_change_for_edited_dependencies() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        session.bump_note_revision("a.md");
        let before = session.link_cache_revision(["a.md", "b.md"]);
        assert!(session.note_revision("a.md") > 0);

        session.bump_note_revision("unrelated.md");
        assert_eq!(
            session.link_cache_revision(["a.md", "b.md"]),
            before,
            "editing an unrelated note must not invalidate the cache key"
        );

        session.bump_note_revision("b.md");
        assert_ne!(session.link_cache_revision(["a.md", "b.md"]), before);
    }

    #[test]
    fn recovery_throttle_skips_in_window_paths_and_tracks_pending() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        let now = 1_000_000;
        assert!(!session.recovery_in_window("a.md", now));
        session.note_recovery_outcome("a.md", now, true);
        assert!(session.recovery_in_window("a.md", now + 1_000));
        assert_eq!(session.pending_recovery_paths(), vec!["a.md".to_string()]);
        assert!(!session.recovery_in_window(
            "a.md",
            now + crate::core::workspace::RECOVERY_INTERVAL_MS + 1
        ));
        session.clear_recovery_pending("a.md");
        assert!(session.pending_recovery_paths().is_empty());
    }

    #[test]
    fn cancel_clears_graph_sessions_and_derived_caches() {
        let session = VaultSession::new(
            PathBuf::from("/vault"),
            basalt_types::GenerationSource::new(0).token(),
        );
        let rev = {
            let vault = session.vault.read();
            session.graph_snapshot_revision(&vault)
        };
        session
            .graph_community_cache
            .lock()
            .push_back(((rev, 42), Arc::new(vec![0, 1, 0])));
        assert_eq!(session.graph_community_cache.lock().len(), 1);
        session.cancel();
        assert!(session.is_cancelled.load(Ordering::Relaxed));
        assert_eq!(session.graph_sessions.lock().len(), 0);
        assert!(session.graph_snapshot_cache.lock().is_none());
        assert_eq!(session.graph_community_cache.lock().len(), 0);
    }
}
