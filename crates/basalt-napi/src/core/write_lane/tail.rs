//! The shared commit tail: every derived-state update for files whose bytes
//! are already on disk. Post-disk failures are logged inside their layer,
//! never propagated: the bytes are committed and the caller must not see an
//! error.

use std::path::Path;
use std::sync::atomic::Ordering;

use crate::core::session::BODY_CACHE_MAX_NOTE_BYTES;
use crate::core::write_choke::{
    index_upsert_batch_on, resolve_or_open_vault_db, IndexedNote, WriteState,
};

use super::{capture_recovery_versions_on, IndexPolicy, PreparedWrite};

/// One stat pass per written file, shared by the vault timestamps and the db
/// row.
struct FileStat {
    timestamps: (Option<u64>, Option<u64>),
    stamp: Option<basalt_vault::indexer::FileStamp>,
}

/// The vault-index pass result: note rows to index and the revision span the
/// batch's own writes cover (Base sessions use it to trust their deltas).
struct VaultPass {
    note_rows: Vec<(usize, basalt_types::FileMetadata)>,
    revision_from: basalt_vault::VaultGraphRevision,
    revision_through: basalt_vault::VaultGraphRevision,
}

pub(super) fn run_commit_tail(
    st: &WriteState,
    writes: &[PreparedWrite],
    recovery_reason: Option<&str>,
) {
    if writes.is_empty() {
        return;
    }
    let vault_root = st.canonical_vault_path.as_path();
    let stats = stat_writes(writes);
    let pass = apply_vault_and_db(st, writes, &stats, vault_root);
    for (index, write) in writes.iter().enumerate() {
        if write.index == IndexPolicy::AssetOnly {
            stamp_only(st, &write.relative_path, stats[index].stamp);
        }
    }
    apply_search_index(st, writes, &pass.note_rows);
    if let Some(reason) = recovery_reason {
        capture_recovery(st, writes, reason);
    }
    refresh_body_cache(st, writes);
    st.body_revision.fetch_add(1, Ordering::AcqRel);
    if let Some(session) = st.session.upgrade() {
        session.bump_note_revisions(writes.iter().map(|write| write.relative_path.as_str()));
    }
    let changed: Vec<String> = writes
        .iter()
        .map(|write| write.relative_path.clone())
        .collect();
    notify_changed_paths(st, &changed, pass.revision_from, pass.revision_through);
}

fn stat_writes(writes: &[PreparedWrite]) -> Vec<FileStat> {
    writes
        .iter()
        .map(|write| {
            let metadata = std::fs::metadata(&write.abs).ok();
            let timestamps = metadata
                .as_ref()
                .map(|meta| {
                    let mtime = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs());
                    let ctime = meta
                        .created()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs());
                    (mtime, ctime)
                })
                .unwrap_or((None, None));
            let stamp = metadata
                .as_ref()
                .map(basalt_vault::indexer::FileStamp::from_metadata);
            FileStat { timestamps, stamp }
        })
        .collect()
}

/// (a) one brief vault write lock for pure in-memory note/asset updates and
/// (b) one `VaultDb` transaction for every note row + its file stamp performed
/// after releasing `vault.write()` so readers are never stalled on redb I/O.
fn apply_vault_and_db(
    st: &WriteState,
    writes: &[PreparedWrite],
    stats: &[FileStat],
    vault_root: &Path,
) -> VaultPass {
    // Pre-build asset info before acquiring the vault write lock so filesystem
    // inspection stays completely outside the lock.
    let asset_infos: Vec<Option<basalt_types::AssetInfo>> = writes
        .iter()
        .map(|write| {
            if write.index == IndexPolicy::AssetOnly {
                basalt_vault::build_asset_info(&write.abs, vault_root)
            } else {
                None
            }
        })
        .collect();

    let mut note_rows: Vec<(usize, basalt_types::FileMetadata)> = Vec::new();
    let (revision_from, revision_through) = {
        let mut vault = st.vault.write();
        let revision_from = vault.graph_revision();
        for (index, write) in writes.iter().enumerate() {
            match write.index {
                IndexPolicy::Note => {
                    vault.add_note(&write.relative_path, &write.content);
                    if write.touch_timestamps {
                        let (mtime, ctime) = stats[index].timestamps;
                        vault.set_timestamps(&write.relative_path, mtime, ctime);
                    }
                }
                IndexPolicy::AssetOnly => {
                    if let Some(info) = asset_infos[index].clone() {
                        vault.upsert_asset(info);
                    }
                }
            }
        }
        for (index, write) in writes.iter().enumerate() {
            if write.index == IndexPolicy::Note {
                if let Some(meta) = vault.metadata(&write.relative_path) {
                    note_rows.push((index, meta.to_file_metadata()));
                }
            }
        }
        (revision_from, vault.graph_revision())
    };
    let has_asset_writes = writes
        .iter()
        .any(|write| write.index == IndexPolicy::AssetOnly);
    if !note_rows.is_empty() {
        if let Some(db) = resolve_or_open_vault_db(&st.vault_db, &st.vault_path) {
            // Snapshot only newly appended pool entries and the batch's
            // already-interned symbol IDs under a short read lock, then drop
            // it BEFORE the redb write transaction so readers never wait on IO.
            let (delta, pool_len, arena_len) =
                st.frontmatter_pool_delta(note_rows.iter().map(|(_, meta)| meta));
            if upsert_note_rows(&db, writes, stats, &note_rows, &delta) {
                st.mark_vault_strings_persisted(pool_len, arena_len);
            }
        }
    }
    if has_asset_writes {
        let asset_stamps: Vec<(&str, basalt_vault::FileStamp)> = writes
            .iter()
            .enumerate()
            .filter(|(_, write)| write.index == IndexPolicy::AssetOnly)
            .filter_map(|(i, write)| {
                stats[i]
                    .stamp
                    .map(|stamp| (write.relative_path.as_str(), stamp))
            })
            .collect();
        crate::core::write_choke::sync_assets_and_empty_dirs_to_vault_db(
            &st.vault_db,
            &st.vault_path,
            &st.vault,
            &asset_stamps,
            &[],
        );
    }
    VaultPass {
        note_rows,
        revision_from,
        revision_through,
    }
}

/// One `VaultDb` transaction for the whole batch; a failure is logged because
/// the disk write already committed.
fn upsert_note_rows(
    db: &basalt_vault::VaultDb,
    writes: &[PreparedWrite],
    stats: &[FileStat],
    note_rows: &[(usize, basalt_types::FileMetadata)],
    pool_delta: &basalt_vault::db::PoolDelta,
) -> bool {
    let upserts: Vec<_> = note_rows
        .iter()
        .map(|(index, meta)| {
            let write = &writes[*index];
            let (mtime, ctime) = stats[*index].timestamps;
            (
                write.relative_path.as_str(),
                mtime.unwrap_or(0),
                ctime,
                stats[*index].stamp,
                meta,
            )
        })
        .collect();
    if let Err(error) = db.apply_batch_changes_with_pool_delta(&upserts, &[], pool_delta) {
        eprintln!("[vault-db] batch note save failed: {error}");
        return false;
    }
    true
}

/// (c) one search write lock for the batch, tags reused from the fresh
/// `FileMetadata` (never a second metadata parse), one flush check.
fn apply_search_index(
    st: &WriteState,
    writes: &[PreparedWrite],
    note_rows: &[(usize, basalt_types::FileMetadata)],
) {
    let tags: Vec<String> = note_rows
        .iter()
        .map(|(_, meta)| meta.tags.join(" "))
        .collect();
    let indexed: Vec<IndexedNote<'_>> = note_rows
        .iter()
        .zip(&tags)
        .map(|((index, _), tags)| IndexedNote {
            path: &writes[*index].relative_path,
            content: &writes[*index].content,
            tags,
        })
        .collect();
    if !indexed.is_empty() {
        index_upsert_batch_on(&st.search, &indexed);
    }
}

/// (d) one recovery transaction for every applied text leaf.
fn capture_recovery(st: &WriteState, writes: &[PreparedWrite], reason: &str) {
    let items: Vec<(&str, &str)> = writes
        .iter()
        .map(|write| (write.relative_path.as_str(), write.content.as_str()))
        .collect();
    capture_recovery_versions_on(st, &items, reason);
}

/// (e) body cache stays coherent for every note-shaped write.
fn refresh_body_cache(st: &WriteState, writes: &[PreparedWrite]) {
    for write in writes {
        if !write.cache_body || write.index != IndexPolicy::Note {
            continue;
        }
        if write.content.len() <= BODY_CACHE_MAX_NOTE_BYTES {
            // Reuse the MD5 computed once for the commit outcome instead of
            // hashing the same bytes again on cache admission.
            st.body_cache.insert(
                write.relative_path.clone(),
                crate::core::session::CachedNote {
                    content: std::sync::Arc::from(write.content.as_str()),
                    rev: crate::core::session::md5_from_hex(&write.rev),
                    fingerprint: crate::core::session::saved_text_fingerprint_parts(&write.content),
                },
            );
        } else {
            st.body_cache.invalidate(&write.relative_path);
        }
    }
}

/// (f) lazy O(K) Base-session delta: queue the changed paths with the exact
/// revision span this batch's writes cover, so a later query can tell its
/// deltas account for every vault change since it last synced. Every written
/// path is queued (assets included) because the span covers the vault's
/// note, link and asset revisions alike. The plain callback stays as the
/// detached/observable path.
pub(super) fn notify_changed_paths(
    st: &WriteState,
    changed: &[String],
    revision_from: basalt_vault::VaultGraphRevision,
    revision_through: basalt_vault::VaultGraphRevision,
) {
    if changed.is_empty() {
        return;
    }
    if let Some(session) = st.session.upgrade() {
        session.base_sessions.lock().mark_write_paths_changed(
            revision_from,
            revision_through,
            changed,
        );
    }
    if let Some(notify) = &st.notify_base_paths {
        notify(changed);
    }
}

/// Stamp row only, for asset-shaped writes that carry no note metadata.
/// Failure is logged, never propagated: the disk write already committed.
pub(super) fn stamp_only(
    st: &WriteState,
    relative_path: &str,
    stamp: Option<basalt_vault::indexer::FileStamp>,
) {
    let Some(db) = resolve_or_open_vault_db(&st.vault_db, &st.vault_path) else {
        return;
    };
    if let Err(e) = db.set_stamp(relative_path, stamp) {
        eprintln!("[vault-db] stamp save failed for {relative_path}: {e}");
    }
}
