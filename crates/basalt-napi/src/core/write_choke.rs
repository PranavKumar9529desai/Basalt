//! Canonical write choke-point contract and owned state handle (ADR-041).
//!
//! Enforces the write contract:
//! 1. Register self-write marker BEFORE touching disk so the watcher stays silent.
//! 2. Write to disk.
//! 3. Update vault cache and search index directly.
//! 4. If disk write fails, roll back self-write marker.

use std::collections::{HashMap, HashSet};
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
        let Some(db) = resolve_or_open_vault_db(&self.vault_db, &self.vault_path) else {
            return;
        };
        let mtime = basalt_types::mtime_secs(abs).unwrap_or(0);
        let key = basalt_types::VaultPath::from_fs_path(&self.vault_path, abs)
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path_str.to_string());
        let stamp = basalt_vault::indexer::file_stamp(abs);
        let upserts = [(key.as_str(), mtime, None, stamp, meta)];
        let vault = self.vault.read();
        if let Err(e) = db.apply_batch(
            &vault,
            basalt_vault::db::DbBatch {
                upserts: &upserts,
                ..Default::default()
            },
        ) {
            eprintln!("[vault-db] incremental note save failed: {e}");
        }
    }

    pub(crate) fn remove_note_from_db(&self, path_str: &str) {
        remove_note_from_vault_db(&self.vault_db, &self.vault_path, &self.vault, path_str);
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
    sync_assets_and_empty_dirs_with_db(&db, vault_arc, asset_stamp_upserts, asset_stamp_removals);
}

fn sync_assets_and_empty_dirs_with_db(
    db: &basalt_vault::VaultDb,
    vault_arc: &RwLock<basalt_vault::Vault>,
    asset_stamp_upserts: &[(&str, basalt_vault::FileStamp)],
    asset_stamp_removals: &[&str],
) {
    let (assets, empty_dirs) = {
        let vault = vault_arc.read();
        let assets: Vec<basalt_types::AssetInfo> = vault.asset_index.iter().cloned().collect();
        let empty_dirs: Vec<String> = vault.empty_dirs().map(str::to_owned).collect();
        (assets, empty_dirs)
    };
    if let Err(e) = db.sync_assets_and_empty_dirs(
        &assets,
        &empty_dirs,
        asset_stamp_upserts,
        asset_stamp_removals,
    ) {
        eprintln!("[vault-db] incremental asset/dir sync failed: {e}");
    }
}

pub(crate) fn remove_note_from_vault_db(
    vault_db: &RwLock<Option<basalt_vault::VaultDb>>,
    vault_path: &Path,
    vault: &RwLock<Vault>,
    path_str: &str,
) {
    if let Some(db) = resolve_or_open_vault_db(vault_db, vault_path) {
        let key = basalt_types::VaultPath::from_fs_path(vault_path, Path::new(path_str))
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path_str.to_string());
        let deletions = [key.as_str()];
        let vault = vault.read();
        if let Err(e) = db.apply_batch(
            &vault,
            basalt_vault::db::DbBatch {
                deletions: &deletions,
                ..Default::default()
            },
        ) {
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

/// One note row committed by the canonical derived-state tail.
pub(crate) struct DerivedNoteRow<'a> {
    pub path: &'a str,
    pub mtime_secs: u64,
    pub ctime_secs: Option<u64>,
    pub stamp: Option<basalt_vault::FileStamp>,
    pub meta: &'a basalt_types::FileMetadata,
}

/// One search update applied by the canonical derived-state tail.
pub(crate) enum DerivedSearchUpdate<'a> {
    Raw {
        path: &'a str,
        content: &'a str,
        tags: &'a str,
    },
    Prepared {
        path: &'a str,
        body: &'a str,
        kind: Option<basalt_types::DocumentKind>,
        tags: &'a str,
    },
}

/// Note-row transaction shape for the derived-state tail.
#[derive(Default)]
pub(crate) enum DerivedNoteDb<'a> {
    /// Snapshot rows produced under the vault lock (`write lane`, `watcher`).
    Batch {
        upserts: &'a [DerivedNoteRow<'a>],
        deletions: &'a [&'a str],
        stamp_baseline: Option<&'a HashMap<String, u64>>,
    },
    /// Incremental disk reconciliation (`mtime sync`) using the vault crate's
    /// stamp-aware sync helper.
    Incremental {
        prepared: &'a [basalt_vault::PreparedNote],
        disk_stamps: &'a HashMap<String, basalt_vault::FileStamp>,
        cached_stamps: &'a HashMap<String, basalt_vault::indexer::CachedEntryStamp>,
        stamp_baseline: Option<&'a HashMap<String, u64>>,
        merge_stamps: bool,
    },
    #[default]
    Skip,
}

/// Search-index stage shape for the derived-state tail.
#[derive(Default)]
pub(crate) enum DerivedSearchApply<'a> {
    Batch {
        updates: &'a [DerivedSearchUpdate<'a>],
        removals: &'a [&'a str],
    },
    /// Specialized bulk feed owned by the caller (fresh/warm mtime sync).
    Custom(&'a mut (dyn FnMut(&WriteState) + 'a)),
    #[default]
    Skip,
}

/// One ordered derived-state apply: `VaultDb` transaction → asset/empty-dir
/// sync → search batch update + flush policy → body-cache/revision bumps →
/// Base-session notification. Callers mutate `Vault` first (under the vault
/// lock) and pass the snapshots below; lock ordering stays structural/per-path
/// lock → vault mutation → short vault read lock for redb.
#[derive(Default)]
pub(crate) struct DerivedStateApply<'a> {
    pub note_db: DerivedNoteDb<'a>,
    /// Asset-only stamp rows that also need their seq-guarded stamp written.
    pub stamp_only: &'a [(&'a str, basalt_vault::FileStamp)],
    pub sync_assets_and_dirs: bool,
    pub asset_stamp_upserts: &'a [(&'a str, basalt_vault::FileStamp)],
    pub asset_stamp_removals: &'a [&'a str],
    pub search: DerivedSearchApply<'a>,
    /// Lane-specific work between search and revisions (recovery capture,
    /// body-cache refresh).
    pub after_search: Option<&'a dyn Fn(&WriteState)>,
    pub invalidate_body_paths: &'a [&'a str],
    pub revision_paths: &'a [&'a str],
    pub bump_body_revision: bool,
    pub changed_paths: &'a [String],
    pub revision_from: Option<basalt_vault::VaultGraphRevision>,
    pub revision_through: Option<basalt_vault::VaultGraphRevision>,
}

pub(crate) fn apply_derived_state(st: &WriteState, plan: DerivedStateApply<'_>) {
    let DerivedStateApply {
        note_db,
        stamp_only,
        sync_assets_and_dirs,
        asset_stamp_upserts,
        asset_stamp_removals,
        mut search,
        after_search,
        invalidate_body_paths,
        revision_paths,
        bump_body_revision,
        changed_paths,
        revision_from,
        revision_through,
    } = plan;

    apply_derived_note_db(
        st,
        &note_db,
        stamp_only,
        sync_assets_and_dirs,
        asset_stamp_upserts,
        asset_stamp_removals,
    );
    match &mut search {
        DerivedSearchApply::Batch { updates, removals } => {
            apply_derived_search_batch(st, updates, removals);
        }
        DerivedSearchApply::Custom(apply) => apply(st),
        DerivedSearchApply::Skip => {}
    }
    if let Some(after) = after_search {
        after(st);
    }
    for path in invalidate_body_paths {
        st.body_cache.invalidate(*path);
    }
    if bump_body_revision {
        st.body_revision
            .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
    }
    if !revision_paths.is_empty() {
        if let Some(session) = st.session.upgrade() {
            session.bump_note_revisions(revision_paths.iter().copied());
        }
    }
    notify_derived_changed_paths(st, changed_paths, revision_from, revision_through);
}

fn apply_derived_note_db(
    st: &WriteState,
    note_db: &DerivedNoteDb<'_>,
    stamp_only: &[(&str, basalt_vault::FileStamp)],
    sync_assets_and_dirs: bool,
    asset_stamp_upserts: &[(&str, basalt_vault::FileStamp)],
    asset_stamp_removals: &[&str],
) {
    let has_note_db = !matches!(note_db, DerivedNoteDb::Skip);
    if !has_note_db && !sync_assets_and_dirs && stamp_only.is_empty() {
        return;
    }
    let Some(db) = resolve_or_open_vault_db(&st.vault_db, &st.vault_path) else {
        return;
    };
    match note_db {
        DerivedNoteDb::Batch {
            upserts,
            deletions,
            stamp_baseline,
        } => {
            let rows: Vec<basalt_vault::db::StampedUpsert<'_>> = upserts
                .iter()
                .map(|row| {
                    (
                        row.path,
                        row.mtime_secs,
                        row.ctime_secs,
                        row.stamp,
                        row.meta,
                    )
                })
                .collect();
            let vault = st.vault.read();
            if let Err(error) = db.apply_batch(
                &vault,
                basalt_vault::db::DbBatch {
                    upserts: &rows,
                    deletions,
                    stamp_baseline: *stamp_baseline,
                },
            ) {
                eprintln!("[vault-db] batch note save failed: {error}");
            }
        }
        DerivedNoteDb::Incremental {
            prepared,
            disk_stamps,
            cached_stamps,
            stamp_baseline,
            merge_stamps,
        } => {
            let sync_result = {
                let vault = st.vault.read();
                basalt_vault::sync_incremental_updates_to_db(
                    &db,
                    &vault,
                    prepared,
                    disk_stamps,
                    cached_stamps,
                    *stamp_baseline,
                )
            };
            match sync_result {
                Err(error) => eprintln!("[vault-db] mtime-sync failed: {error}"),
                Ok(()) if *merge_stamps => {
                    if let Err(error) = db.replace_stamps_merging(disk_stamps, *stamp_baseline) {
                        eprintln!("[vault-db] stamp merge failed: {error}");
                    }
                }
                Ok(()) => {}
            }
        }
        DerivedNoteDb::Skip => {}
    }
    if sync_assets_and_dirs {
        sync_assets_and_empty_dirs_with_db(
            &db,
            &st.vault,
            asset_stamp_upserts,
            asset_stamp_removals,
        );
    }
    for (path, stamp) in stamp_only {
        if let Err(error) = db.set_stamp(path, Some(*stamp)) {
            eprintln!("[vault-db] stamp save failed for {path}: {error}");
        }
    }
}

fn apply_derived_search_batch(
    st: &WriteState,
    updates: &[DerivedSearchUpdate<'_>],
    removals: &[&str],
) {
    if updates.is_empty() && removals.is_empty() {
        return;
    }
    {
        let mut guard = st.search.write();
        if let Some(search) = guard.as_mut() {
            if !updates.is_empty() {
                let _ = search.update_batch(updates.iter().map(|update| match update {
                    DerivedSearchUpdate::Raw {
                        path,
                        content,
                        tags,
                    } => (*path, basalt_search::SearchUpdate::Raw { content, tags }),
                    DerivedSearchUpdate::Prepared {
                        path,
                        body,
                        kind,
                        tags,
                    } => (
                        *path,
                        basalt_search::SearchUpdate::Prepared {
                            body,
                            kind: *kind,
                            tags,
                        },
                    ),
                }));
            }
            for path in removals {
                let _ = search.remove_document(path);
            }
        }
    }
    let guard = st.search.read();
    if let Some(search) = guard.as_ref() {
        let _ = search.flush_if_due();
    }
}

pub(crate) fn notify_derived_changed_paths(
    st: &WriteState,
    changed: &[String],
    revision_from: Option<basalt_vault::VaultGraphRevision>,
    revision_through: Option<basalt_vault::VaultGraphRevision>,
) {
    if changed.is_empty() {
        return;
    }
    if let (Some(from), Some(through)) = (revision_from, revision_through) {
        if let Some(session) = st.session.upgrade() {
            session
                .base_sessions
                .lock()
                .mark_write_paths_changed(from, through, changed);
        }
    }
    if let Some(notify) = &st.notify_base_paths {
        notify(changed);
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
