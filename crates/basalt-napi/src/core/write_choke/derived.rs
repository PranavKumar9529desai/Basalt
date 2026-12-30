//! Shared derived-state apply tail: `VaultDb` → asset/empty-dir sync →
//! search → body/note revisions → Base-session notification.

use std::collections::HashMap;

use super::{resolve_or_open_vault_db, sync_assets_and_empty_dirs_with_db, WriteState};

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
    /// Snapshot rows produced under the vault lock (`write lane`).
    Batch {
        upserts: &'a [DerivedNoteRow<'a>],
        deletions: &'a [&'a str],
        stamp_baseline: Option<&'a HashMap<String, u64>>,
    },
    /// Watcher paths resolved from `Vault` under the same read guard as the
    /// redb transaction, so metadata and pool/arena suffixes share one snapshot.
    Snapshot {
        paths: &'a [&'a str],
        deletions: &'a [&'a str],
        stamp_baseline: Option<&'a HashMap<String, u64>>,
    },
    /// Incremental disk reconciliation (`mtime sync`) using the vault crate's
    /// stamp-aware sync helper.
    Incremental {
        prepared: &'a [basalt_vault::PreparedNote],
        disk_stamps: &'a HashMap<String, basalt_vault::FileStamp>,
        cached_stamps: &'a HashMap<String, basalt_vault::CachedEntryStamp>,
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
            let rows: Vec<basalt_vault::StampedUpsert<'_>> = upserts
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
                basalt_vault::DbBatch {
                    upserts: &rows,
                    deletions,
                    stamp_baseline: *stamp_baseline,
                },
            ) {
                eprintln!("[vault-db] batch note save failed: {error}");
            }
        }
        DerivedNoteDb::Snapshot {
            paths,
            deletions,
            stamp_baseline,
        } => {
            struct SnapshotRow<'a> {
                path: &'a str,
                mtime_secs: u64,
                ctime_secs: Option<u64>,
                stamp: Option<basalt_vault::FileStamp>,
                meta: basalt_types::FileMetadata,
            }
            let vault = st.vault.read();
            let mut owned: Vec<SnapshotRow<'_>> = Vec::with_capacity(paths.len());
            for path in paths.iter().copied() {
                let Some(meta) = vault.file_metadata(path) else {
                    continue;
                };
                let abs = st.vault_path.join(path);
                let (mtime, ctime) = if let Some((m, c)) = vault.get_timestamps(path) {
                    (m.unwrap_or(0), c)
                } else {
                    let (m, c) = basalt_vault::tree::path_timestamps(&abs);
                    (m.unwrap_or(0), c)
                };
                let stamp = basalt_vault::indexer::file_stamp(&abs);
                owned.push(SnapshotRow {
                    path,
                    mtime_secs: mtime,
                    ctime_secs: ctime,
                    stamp,
                    meta,
                });
            }
            let rows: Vec<basalt_vault::StampedUpsert<'_>> = owned
                .iter()
                .map(|row| {
                    (
                        row.path,
                        row.mtime_secs,
                        row.ctime_secs,
                        row.stamp,
                        &row.meta,
                    )
                })
                .collect();
            if let Err(error) = db.apply_batch(
                &vault,
                basalt_vault::DbBatch {
                    upserts: &rows,
                    deletions,
                    stamp_baseline: *stamp_baseline,
                },
            ) {
                eprintln!("[vault-db] watcher note save failed: {error}");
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
