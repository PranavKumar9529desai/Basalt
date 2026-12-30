//! Canonical write choke-point contract and owned state handle (ADR-041).
//!
//! Enforces the write contract:
//! 1. Register self-write marker BEFORE touching disk so the watcher stays silent.
//! 2. Write to disk.
//! 3. Update vault cache and search index directly.
//! 4. If disk write fails, roll back self-write marker.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_search::SearchState;
use basalt_vault::Vault;
use parking_lot::{Mutex, RwLock};

use crate::app_state::AppState;
use crate::core::session::VaultSession;

/// How a write reports changed vault-relative paths: the owning session's
/// cached Base query sessions are marked directly with the write's revision
/// span, and this callback stays as the detached/observable path (tests
/// override it to observe the notification). A boxed callback (rather than
/// the cache type) keeps this module free of the Bases command surface.
type BasePathsChanged = Arc<dyn Fn(&[String]) + Send + Sync>;

/// Three-state compare-and-swap expectation for document saves: the wire
/// field is absent for legacy blind writers, `null` for expected-absent, or
/// the MD5 hex of the disk bytes the caller loaded. The document hook always
/// sends an explicit value; omission stays blind only for non-hook callers
/// (benchmarks, tests). Owned here because the write lane
/// ([`super::write_lane`]) is the consumer; `commands::args` re-exports it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExpectedRev {
    Blind,
    Absent,
    Rev(String),
}

impl ExpectedRev {
    pub fn from_wire(wire: &Option<Option<String>>) -> Self {
        match wire {
            None => Self::Blind,
            Some(None) => Self::Absent,
            Some(Some(rev)) => Self::Rev(rev.clone()),
        }
    }
}

/// Owned handles for write operations — lets write commands run off the
/// WebView's main thread inside `spawn_blocking` (ADR-038) while keeping
/// the canonical contract compiler-enforced.
#[derive(Clone)]
pub(crate) struct WriteState {
    pub(crate) vault: Arc<RwLock<Vault>>,
    pub(crate) search: Arc<RwLock<Option<SearchState>>>,
    pub(crate) self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub(crate) vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    /// Recovery store, so off-main-thread writers capture versions too.
    pub(crate) workspace_db: Arc<RwLock<Option<crate::workspace::WorkspaceDb>>>,
    pub(crate) body_cache: moka::sync::Cache<String, crate::core::session::CachedNote>,
    pub(crate) body_revision: Arc<std::sync::atomic::AtomicU64>,
    pub(crate) vault_path: PathBuf,
    /// Canonical vault root, resolved once per handle creation so commits and
    /// their tails do not re-run `canonicalize` six times per save.
    pub(crate) canonical_vault_path: PathBuf,
    /// Session generation token at snapshot time. Off-thread writers
    /// (drawing `spawn_blocking`) recheck it before committing so a vault
    /// switch between snapshot and write fails loudly instead of landing
    /// in the previous vault's session state.
    pub(crate) session_token: basalt_types::GenerationToken,
    /// The owning session, weakly: batch commits need its canonical per-path
    /// lock identity, and long-lived holders (the watcher context) already
    /// live inside the session, so a strong Arc here would form a cycle.
    pub(crate) session: std::sync::Weak<VaultSession>,
    /// Optional observer callback invoked with changed vault-relative paths
    /// after the owning session's `base_sessions` cache is marked (used in
    /// tests to observe notifications without double-locking in production).
    pub(crate) notify_base_paths: Option<BasePathsChanged>,
}

impl WriteState {
    pub(crate) fn from_session(session: &Arc<VaultSession>) -> Self {
        Self {
            vault: Arc::clone(&session.vault),
            search: Arc::clone(&session.search),
            self_writes: Arc::clone(&session.self_writes),
            vault_db: Arc::clone(&session.vault_db),
            workspace_db: Arc::clone(&session.workspace_db),
            body_cache: session.body_cache.clone(),
            body_revision: Arc::clone(&session.body_revision),
            vault_path: session.path.clone(),
            canonical_vault_path: basalt_types::path_utils::canonicalize(&session.path)
                .unwrap_or_else(|_| session.path.clone()),
            session_token: session.token.clone(),
            session: Arc::downgrade(session),
            notify_base_paths: None,
        }
    }

    pub(crate) fn from_state(state: &AppState) -> Result<Self, crate::error::AppError> {
        let session = state.session()?;
        Ok(Self::from_session(&session))
    }

    pub(crate) fn sync_note_to_db(
        &self,
        path_str: &str,
        abs: &Path,
        meta: &basalt_types::FileMetadata,
    ) {
        let (delta, pool_len, arena_len) =
            self.frontmatter_pool_delta(std::iter::once(meta));
        if sync_note_to_vault_db_delta(
            &self.vault_db,
            &self.vault_path,
            path_str,
            abs,
            meta,
            &delta,
        ) {
            self.mark_vault_strings_persisted(pool_len, arena_len);
        }
    }

    /// Build an incremental `PoolDelta` carrying only frontmatter-pool and
    /// unified-arena entries appended since the persisted high-water marks
    /// plus pre-resolved symbol arena IDs for the notes in `metas`. Steady
    /// autosaves clone zero pool entries and never trigger duplicate symbol
    /// inserts in `VaultDb`.
    pub(crate) fn frontmatter_pool_delta<'a>(
        &self,
        metas: impl IntoIterator<Item = &'a basalt_types::FileMetadata>,
    ) -> (basalt_vault::db::PoolDelta, usize, usize) {
        let vault = self.vault.read();
        let pool = vault.frontmatter_pool();
        let len = pool.len();
        let arena_len = vault.interned_string_count();
        let session = self.session.upgrade();
        let persisted = session
            .as_ref()
            .map_or(0, |session| session.persisted_frontmatter_pool_len());
        let start = if session.is_some() {
            persisted.min(len)
        } else {
            0
        };
        let mut appended = Vec::with_capacity(len.saturating_sub(start));
        for id in start..len {
            if let Some(s) = pool.get_str(id as u32) {
                appended.push((id as u32, s.to_owned()));
            }
        }
        let persisted_arena = session
            .as_ref()
            .map_or(0, |session| session.persisted_string_arena_len());
        let arena_start = if session.is_some() {
            persisted_arena.min(arena_len)
        } else {
            0
        };
        let mut arena_appended = Vec::with_capacity(arena_len.saturating_sub(arena_start));
        for id in arena_start..arena_len {
            if let Some(s) = vault.interned_string(id as u32) {
                arena_appended.push((id as u32, s.to_owned()));
            }
        }
        let mut known_symbols = std::collections::HashMap::new();
        for meta in metas {
            for s in meta
                .tags
                .iter()
                .chain(meta.links.iter())
                .chain(meta.embeds.iter())
            {
                let key = s.as_str();
                if !known_symbols.contains_key(key) {
                    if let Some(id) = vault.interned_id(key) {
                        known_symbols.insert(key.to_owned(), id);
                    }
                }
            }
        }
        (
            basalt_vault::db::PoolDelta {
                appended,
                arena_appended,
                known_symbols,
            },
            len,
            arena_len,
        )
    }

    pub(crate) fn mark_vault_strings_persisted(&self, pool_len: usize, arena_len: usize) {
        if let Some(session) = self.session.upgrade() {
            session.mark_vault_strings_persisted(pool_len, arena_len);
        }
    }
    pub(crate) fn remove_note_from_db(&self, path_str: &str) {
        remove_note_from_vault_db(&self.vault_db, &self.vault_path, path_str);
    }

    /// Drop a stale legacy absolute-path alias from the vault cache, body cache
    /// and search index.
    pub(crate) fn remove_note_alias(&self, path: &str) {
        self.vault.write().remove_note(path);
        self.body_cache.invalidate(path);
        self.body_revision
            .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
        index_remove_on(&self.search, path);
    }

    /// Re-key one already-committed note in the vault cache and search index
    /// (legacy absolute-path aliases). Keeps command handlers off the raw
    /// search/vault mutation helpers.
    pub(crate) fn rekey_note_index(&self, from_key: &str, to_key: &str, content: &str) {
        {
            let mut vault = self.vault.write();
            vault.remove_note(from_key);
            vault.add_note(to_key, content);
        }
        index_remove_on(&self.search, from_key);
        let tags = {
            let vault = self.vault.read();
            vault.metadata(to_key).map(|meta| meta.tags().join(" "))
        };
        match tags {
            Some(tags) => index_upsert_with_tags_on(&self.search, to_key, content, &tags),
            None => index_upsert_on(&self.search, to_key, content),
        }
    }
}

pub(crate) fn resolve_or_open_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    vault_path: &Path,
) -> Option<basalt_vault::VaultDb> {
    crate::core::cache::open_vault_db_if_missing(vault_db, vault_path)
}

pub(crate) fn sync_note_to_vault_db_delta(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    vault_path: &Path,
    path_str: &str,
    abs: &Path,
    meta: &basalt_types::FileMetadata,
    delta: &basalt_vault::db::PoolDelta,
) -> bool {
    if let Some(db) = resolve_or_open_vault_db(vault_db, vault_path) {
        let mtime = basalt_types::mtime_secs(abs).unwrap_or(0);
        let key = basalt_types::VaultPath::from_fs_path(vault_path, abs)
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path_str.to_string());
        let stamp = basalt_vault::indexer::file_stamp(abs);
        let upserts = [(key.as_str(), mtime, None, stamp, meta)];
        if let Err(e) = db.apply_batch_changes_with_pool_delta(&upserts, &[], delta) {
            eprintln!("[vault-db] incremental note save failed: {e}");
            return false;
        }
        return true;
    }
    false
}

/// Persist the current asset index and empty directories (plus optional
/// asset stamp upserts/removals) to `VaultDb`, releasing the vault read lock
/// before beginning the redb write transaction.
pub(crate) fn sync_assets_and_empty_dirs_to_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    vault_path: &Path,
    vault_arc: &RwLock<basalt_vault::Vault>,
    asset_stamp_upserts: &[(&str, basalt_vault::FileStamp)],
    asset_stamp_removals: &[&str],
) {
    let Some(db) = resolve_or_open_vault_db(vault_db, vault_path) else {
        return;
    };
    let (assets, empty_dirs) = {
        let vault = vault_arc.read();
        let assets: Vec<basalt_types::AssetInfo> = vault.asset_index.iter().cloned().collect();
        let empty_dirs: Vec<String> = vault.empty_dirs().map(str::to_owned).collect();
        (assets, empty_dirs)
    };
    if let Err(e) =
        db.sync_assets_and_empty_dirs(&assets, &empty_dirs, asset_stamp_upserts, asset_stamp_removals)
    {
        eprintln!("[vault-db] incremental asset/dir sync failed: {e}");
    }
}

pub(crate) fn remove_note_from_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    vault_path: &Path,
    path_str: &str,
) {
    if let Some(db) = resolve_or_open_vault_db(vault_db, vault_path) {
        let key = basalt_types::VaultPath::from_fs_path(vault_path, Path::new(path_str))
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path_str.to_string());
        if let Err(e) = db.delete_notes(&[&key]) {
            eprintln!("[vault-db] incremental note remove failed: {e}");
        }
    }
}

/// One search-index upsert in a batched write: the path, the raw content the
/// search projection reads, and the tags already parsed into `FileMetadata`.
pub(crate) struct IndexedNote<'a> {
    pub path: &'a str,
    pub content: &'a str,
    pub tags: &'a str,
}

pub(crate) fn index_upsert_on(
    search: &Arc<RwLock<Option<SearchState>>>,
    path: &str,
    content: &str,
) {
    let tags = basalt_parser::extract_metadata(content).tags.join(" ");
    index_upsert_with_tags_on(search, path, content, &tags);
}

pub(crate) fn index_upsert_with_tags_on(
    search: &Arc<RwLock<Option<SearchState>>>,
    path: &str,
    content: &str,
    tags: &str,
) {
    index_upsert_batch_on(
        search,
        &[IndexedNote {
            path,
            content,
            tags,
        }],
    );
}

/// One search write lock for a whole batch: every update lands, then a single
/// `flush_if_due` (the per-file helpers this replaces took the lock and
/// checked the flush once per note).
pub(crate) fn index_upsert_batch_on(
    search: &Arc<RwLock<Option<SearchState>>>,
    notes: &[IndexedNote<'_>],
) {
    {
        let mut guard = search.write();
        if let Some(search) = guard.as_mut() {
            let _ = search.update_batch(notes.iter().map(|note| {
                (
                    note.path,
                    basalt_search::SearchUpdate::Raw {
                        content: note.content,
                        tags: note.tags,
                    },
                )
            }));
        }
    }
    // Flush is interior-synchronized (`&self`); never hold the write lock
    // across the commit, so concurrent readers/search queries keep moving.
    let guard = search.read();
    if let Some(search) = guard.as_ref() {
        let _ = search.flush_if_due();
    }
}

pub(crate) fn index_remove_on(search: &Arc<RwLock<Option<SearchState>>>, path: &str) {
    {
        let mut guard = search.write();
        if let Some(search) = guard.as_mut() {
            let _ = search.remove_document(path);
        }
    }
    flush_search_if_due(search);
}

/// One search write lock for a batch of removals, then a single flush check.
pub(crate) fn index_remove_batch_on<I, S>(search: &Arc<RwLock<Option<SearchState>>>, paths: I)
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    {
        let mut guard = search.write();
        if let Some(search) = guard.as_mut() {
            for path in paths {
                let _ = search.remove_document(path.as_ref());
            }
        }
    }
    flush_search_if_due(search);
}

fn flush_search_if_due(search: &Arc<RwLock<Option<SearchState>>>) {
    let guard = search.read();
    if let Some(search) = guard.as_ref() {
        let _ = search.flush_if_due();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An app save (`sync_note_to_db`, the shared tail of every note-shaped
    /// save endpoint) must persist the exact file stamp alongside the note
    /// row, so the warm-boot gate compares `(mtime_ns, size)` for files the
    /// app itself wrote instead of falling back to seconds.
    #[test]
    fn sync_note_to_db_writes_the_file_stamp_row() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let session = state.session().unwrap();
        let write_state = WriteState::from_session(&session);

        let abs = root.join("a.md");
        let meta = basalt_types::FileMetadata::new();
        write_state.sync_note_to_db("a.md", &abs, &meta);

        let db = resolve_or_open_vault_db(&write_state.vault_db, &write_state.vault_path)
            .expect("vault db opens");
        assert!(
            db.get_note_metadata("a.md").unwrap().is_some(),
            "the note row is written"
        );
        let stamps = db.get_all_stamps().unwrap();
        assert_eq!(
            stamps.get("a.md"),
            basalt_vault::indexer::file_stamp(&abs).as_ref(),
            "the stamp row matches the just-written file exactly"
        );
    }
}
