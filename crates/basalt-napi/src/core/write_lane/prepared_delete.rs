//! Finalize prepared trash deletes through the write lane's batched tail.
//!
//! The files were already moved to the OS trash by the host; this method owns
//! every derived-state update for the trashed targets: workspace recovery and
//! view-state pruning, one vault-index pass, batched `VaultDb` deletion and
//! asset/empty-dir sync, batched search removal, body/note revision bumps and
//! Base-session notification.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Arc;

use crate::core::write_choke::{
    apply_derived_state, DerivedNoteDb, DerivedSearchApply, DerivedStateApply, WriteState,
};
use crate::error::{AppError, AppResult};

/// One physically trashed vault target.
pub(crate) struct PreparedDeleteTarget {
    pub rel_path: String,
    pub is_dir: bool,
}

/// The targets a delete plan actually moved to trash, plus their captured
/// text leaves for recovery.
pub(crate) struct PreparedDeleteRequest {
    pub targets: Vec<PreparedDeleteTarget>,
    pub text_leaves: Vec<(String, String)>,
}

fn prune_workspace_state(st: &WriteState, request: &PreparedDeleteRequest) {
    let Some(db) = st.workspace_db.read().clone() else {
        return;
    };
    if !request.text_leaves.is_empty() {
        if let Err(error) = db.record_deleted_files(&request.text_leaves) {
            eprintln!("[recovery] failed to record deletions: {error}");
        }
    }
    let mut deleted_files: Vec<String> = Vec::new();
    for target in &request.targets {
        if let Err(error) = db.prune_deleted_folder_view_entry(&target.rel_path, target.is_dir) {
            eprintln!(
                "[folder_view] failed to prune deleted {}: {error}",
                target.rel_path
            );
        }
        if target.is_dir {
            if let Err(error) = db.delete_file_view_state_prefix(&target.rel_path) {
                eprintln!(
                    "[view_state] failed to prune deleted folder {}: {error}",
                    target.rel_path
                );
            }
        } else {
            deleted_files.push(target.rel_path.clone());
        }
    }
    if !deleted_files.is_empty() {
        if let Err(error) = db.delete_file_view_states(&deleted_files) {
            eprintln!("[view_state] failed to prune deleted files: {error}");
        }
    }
}

fn apply_deleted_to_vault(
    st: &WriteState,
    targets: &[PreparedDeleteTarget],
) -> (
    basalt_vault::VaultGraphRevision,
    basalt_vault::VaultGraphRevision,
    Vec<String>,
    Vec<String>,
) {
    let mut removed_notes: Vec<String> = Vec::new();
    let mut removed_assets: Vec<String> = Vec::new();
    {
        let mut vault = st.vault.write();
        let revision_from = vault.graph_revision();
        for target in targets {
            if target.is_dir {
                vault.remove_empty_dir_prefix(&target.rel_path);
                for path in vault.paths_under(&target.rel_path) {
                    vault.remove_note(&path);
                    removed_notes.push(path);
                }
                let prefix = format!("{}/", target.rel_path);
                let assets: Vec<String> = vault
                    .asset_index
                    .all()
                    .iter()
                    .filter(|asset| {
                        asset.path.as_str() == target.rel_path || asset.path.starts_with(&prefix)
                    })
                    .map(|asset| asset.path.to_string())
                    .collect();
                for path in assets {
                    vault.remove_asset(&path);
                    removed_assets.push(path);
                }
            } else {
                vault.remove_note(&target.rel_path);
                vault.remove_asset(&target.rel_path);
                removed_notes.push(target.rel_path.clone());
                removed_assets.push(target.rel_path.clone());
            }
            if let Some(parent) = Path::new(&target.rel_path)
                .parent()
                .and_then(|p| p.to_str())
                .filter(|p| !p.is_empty())
            {
                if st.vault_path.join(parent).is_dir() {
                    vault.add_empty_dir(parent);
                }
            }
        }
        let revision_through = vault.graph_revision();
        (
            revision_from,
            revision_through,
            removed_notes,
            removed_assets,
        )
    }
}

impl WriteState {
    /// Commit the derived-state tail of a prepared trash delete.
    pub(crate) fn finalize_prepared_deletes(
        &self,
        request: PreparedDeleteRequest,
    ) -> AppResult<()> {
        if request.targets.is_empty() && request.text_leaves.is_empty() {
            return Ok(());
        }
        let session = self.session.upgrade();
        let structural_lock = session
            .as_ref()
            .map(|session| Arc::clone(&session.structural_lock));
        let _structural = structural_lock.as_deref().map(|lock| lock.read());
        if !self.session_token.is_current() {
            return Err(AppError::Other(
                "vault session changed before write".to_string(),
            ));
        }

        prune_workspace_state(self, &request);
        let (revision_from, revision_through, removed_notes, removed_assets) =
            apply_deleted_to_vault(self, &request.targets);

        let mut deletions: BTreeSet<String> = BTreeSet::new();
        deletions.extend(removed_notes.iter().cloned());
        deletions.extend(removed_assets.iter().cloned());
        for (path, _) in &request.text_leaves {
            deletions.insert(path.clone());
        }
        let deletion_paths: Vec<String> = deletions.into_iter().collect();
        let asset_removals: Vec<String> = removed_assets
            .into_iter()
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let asset_removal_refs: Vec<&str> = asset_removals.iter().map(String::as_str).collect();

        let deletion_refs: Vec<&str> = deletion_paths.iter().map(String::as_str).collect();
        let mut changed: BTreeSet<String> = deletion_paths.iter().cloned().collect();
        changed.extend(request.targets.iter().map(|target| target.rel_path.clone()));
        let changed_paths: Vec<String> = changed.into_iter().collect();
        let changed_refs: Vec<&str> = changed_paths.iter().map(String::as_str).collect();
        let note_db = if deletion_refs.is_empty() {
            DerivedNoteDb::Skip
        } else {
            DerivedNoteDb::Batch {
                upserts: &[],
                deletions: &deletion_refs,
                stamp_baseline: None,
            }
        };
        apply_derived_state(
            self,
            DerivedStateApply {
                note_db,
                sync_assets_and_dirs: true,
                asset_stamp_removals: &asset_removal_refs,
                search: DerivedSearchApply::Batch {
                    updates: &[],
                    removals: &deletion_refs,
                },
                invalidate_body_paths: &deletion_refs,
                revision_paths: &changed_refs,
                bump_body_revision: true,
                changed_paths: &changed_paths,
                revision_from: Some(revision_from),
                revision_through: Some(revision_through),
                ..Default::default()
            },
        );
        Ok(())
    }
}
