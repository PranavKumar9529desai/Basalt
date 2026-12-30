//! The shared commit tail: every derived-state update for files whose bytes
//! are already on disk. Post-disk failures are logged inside their layer,
//! never propagated: the bytes are committed and the caller must not see an
//! error.

use std::path::Path;

use crate::core::session::BODY_CACHE_MAX_NOTE_BYTES;
use crate::core::write_choke::{
    apply_derived_state, DerivedNoteDb, DerivedNoteRow, DerivedSearchApply, DerivedSearchUpdate,
    DerivedStateApply, WriteState,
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
    let pass = apply_vault(st, writes, &stats, vault_root);

    let note_rows: Vec<DerivedNoteRow<'_>> = pass
        .note_rows
        .iter()
        .map(|(index, meta)| {
            let write = &writes[*index];
            let stat = &stats[*index];
            DerivedNoteRow {
                path: &write.relative_path,
                mtime_secs: stat.timestamps.0.unwrap_or(0),
                ctime_secs: stat.timestamps.1,
                stamp: stat.stamp,
                meta,
            }
        })
        .collect();
    let tags: Vec<String> = pass
        .note_rows
        .iter()
        .map(|(_, meta)| meta.tags.join(" "))
        .collect();
    let search_updates: Vec<DerivedSearchUpdate<'_>> = pass
        .note_rows
        .iter()
        .zip(&tags)
        .map(|((index, _), tags)| DerivedSearchUpdate::Raw {
            path: &writes[*index].relative_path,
            content: &writes[*index].content,
            tags,
        })
        .collect();
    let has_asset_writes = writes
        .iter()
        .any(|write| write.index == IndexPolicy::AssetOnly);
    let asset_stamps: Vec<(&str, basalt_vault::FileStamp)> = writes
        .iter()
        .enumerate()
        .filter(|(_, write)| write.index == IndexPolicy::AssetOnly)
        .filter_map(|(index, write)| {
            stats[index]
                .stamp
                .map(|stamp| (write.relative_path.as_str(), stamp))
        })
        .collect();
    let stamp_only: Vec<(&str, basalt_vault::FileStamp)> = asset_stamps.clone();
    let revision_paths: Vec<&str> = writes
        .iter()
        .map(|write| write.relative_path.as_str())
        .collect();
    let changed: Vec<String> = writes
        .iter()
        .map(|write| write.relative_path.clone())
        .collect();
    let after_search = move |st: &WriteState| {
        if let Some(reason) = recovery_reason {
            capture_recovery(st, writes, reason);
        }
        refresh_body_cache(st, writes);
    };
    apply_derived_state(
        st,
        DerivedStateApply {
            note_db: if note_rows.is_empty() {
                DerivedNoteDb::Skip
            } else {
                DerivedNoteDb::Batch {
                    upserts: &note_rows,
                    deletions: &[],
                    stamp_baseline: None,
                }
            },
            stamp_only: &stamp_only,
            sync_assets_and_dirs: has_asset_writes,
            asset_stamp_upserts: &asset_stamps,
            search: DerivedSearchApply::Batch {
                updates: &search_updates,
                removals: &[],
            },
            after_search: Some(&after_search),
            revision_paths: &revision_paths,
            bump_body_revision: true,
            changed_paths: &changed,
            revision_from: Some(pass.revision_from),
            revision_through: Some(pass.revision_through),
            ..Default::default()
        },
    );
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

/// One brief vault write lock for pure in-memory note/asset updates. The
/// `VaultDb` transaction, asset/empty-dir sync, search batch and Base
/// notification are sequenced by [`apply_derived_state`].
fn apply_vault(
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
    VaultPass {
        note_rows,
        revision_from,
        revision_through,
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
    crate::core::write_choke::notify_derived_changed_paths(
        st,
        changed,
        Some(revision_from),
        Some(revision_through),
    );
}
