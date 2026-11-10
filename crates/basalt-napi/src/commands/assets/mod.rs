//! Asset management: list, audit, cleanup, reorganize, and save attachments.

use crate::host::State;
use serde::Serialize;

use crate::app_state::AppState;
use crate::error::AppResult;

use super::common::register_self_writes;

mod infer;
pub(crate) mod obsidian_import;
mod reorganize;
pub(crate) mod save;
pub use reorganize::reorganize_assets;
pub use save::{copy_attachment_from_path, save_attachment};

pub(crate) use basalt_vault::attachment::{
    extension_of, resolve_at, vault_relative_path, Request, Settings,
};

#[derive(Serialize)]
/// Result of a bulk asset reorganization.
pub struct ReorganizeResult {
    /// Number of attachment files moved to their correct location.
    pub files_moved: u32,
    /// Number of notes whose `![[...]]` / `[[...]]` asset targets were
    /// rewritten.
    pub embeds_rewritten: u32,
}

#[derive(Serialize)]
/// Result of saving a binary attachment to the vault.
pub struct SaveAttachmentResult {
    /// Canonical vault-relative path, e.g. `"_attachments/image.png"`.
    pub path: String,
    /// Filename written (may differ from input due to collision handling).
    pub name: String,
}

/// Return all non-markdown assets tracked in the vault.
pub fn get_assets(state: State<AppState>) -> AppResult<Vec<basalt_types::AssetInfo>> {
    let session = state.session()?;
    let all = session.vault.read().asset_index.all();
    Ok(all)
}

/// Run a consistency audit: count orphans and duplicates.
pub fn get_asset_audit(state: State<AppState>) -> AppResult<basalt_vault::AssetAuditReport> {
    let session = state.session()?;
    let audit = session.vault.read().asset_index.audit();
    Ok(audit)
}

#[derive(Serialize)]
pub struct CleanupResult {
    pub orphans_deleted: u32,
    pub duplicates_deleted: u32,
}

/// Delete orphaned assets and consolidate duplicates.
///
/// Safety contract — cleanup NEVER breaks a note's references:
/// - Only assets with zero `embeds_by`/`linked_by` references are deleted;
///   a referenced asset is never removed, even as a byte-identical duplicate.
/// - Within a same-content-hash group where no copy is referenced, exactly
///   one copy (shortest path) is kept so cleanup never destroys the last copy.
///
/// Front-end must refresh the asset list after calling this.
pub fn cleanup_assets(state: State<AppState>) -> AppResult<CleanupResult> {
    cleanup_assets_impl(state.inner())
}

/// Testable core of `cleanup_assets` (no `crate::host::State`).
fn cleanup_assets_impl(state: &AppState) -> AppResult<CleanupResult> {
    let session = state.session()?;
    let vault_root = session.path.clone();

    let mut orphans_deleted: u32 = 0;
    let mut duplicates_deleted: u32 = 0;

    // Phase 1: Identify deletable assets.
    let to_delete: Vec<(String, bool)> = {
        let vault = session.vault.read();

        // Fail closed. Deleting an asset is irreversible, and an index whose
        // relationships were never replayed (warm boot: notes hydrated from
        // redb, assets re-added afterwards) reports every asset as an orphan.
        // Refusing is the only safe answer when we cannot prove otherwise.
        if !vault.asset_index.is_empty() && !vault.asset_index.relationships_rebuilt() {
            return Err(crate::error::AppError::Validation(
                "asset relationships have not been rebuilt; refusing to delete assets".to_string(),
            ));
        }

        let all_assets = vault.asset_index.all();

        // Group by content hash; membership in a >1 group flags duplicates.
        let mut hash_groups: std::collections::HashMap<String, Vec<&basalt_types::AssetInfo>> =
            std::collections::HashMap::new();
        for asset in &all_assets {
            if !asset.content_hash.is_empty() {
                hash_groups
                    .entry(asset.content_hash.clone())
                    .or_default()
                    .push(asset);
            }
        }

        // One keeper per unreferenced duplicate group (shortest path).
        let mut keep: std::collections::HashSet<String> = std::collections::HashSet::new();
        for group in hash_groups.values().filter(|g| g.len() > 1) {
            let referenced = group
                .iter()
                .any(|a| !a.embeds_by.is_empty() || !a.linked_by.is_empty());
            if referenced {
                continue;
            }
            let keeper = group
                .iter()
                .min_by(|a, b| a.path.cmp(&b.path))
                .expect("group is non-empty");
            keep.insert(keeper.path.clone());
        }

        let mut out: Vec<(String, bool)> = Vec::new();
        for asset in &all_assets {
            let referenced = !asset.embeds_by.is_empty() || !asset.linked_by.is_empty();
            if referenced || keep.contains(&asset.path) {
                continue;
            }
            let is_duplicate = hash_groups
                .get(&asset.content_hash)
                .is_some_and(|g| g.len() > 1);
            out.push((asset.path.clone(), !is_duplicate));
        }
        out
    };

    // Phase 2: Delete files from disk and remove from the index.
    if !to_delete.is_empty() {
        register_self_writes(
            state,
            &to_delete
                .iter()
                .map(|(path, _)| vault_root.join(path))
                .collect::<Vec<_>>(),
        );

        let mut vault = session.vault.write();

        for (path, is_orphan) in &to_delete {
            if std::fs::remove_file(vault_root.join(path)).is_ok() {
                vault.asset_index.remove(path);
                if *is_orphan {
                    orphans_deleted += 1;
                } else {
                    duplicates_deleted += 1;
                }
            }
        }
    }

    Ok(CleanupResult {
        orphans_deleted,
        duplicates_deleted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::commands::common::tests::temp_vault;

    /// Cleanup must never delete a referenced asset (even a byte-identical
    /// duplicate), and must keep one copy per unreferenced duplicate group.
    #[test]
    fn cleanup_preserves_referenced_duplicates_and_keeps_one_copy() {
        use basalt_types::AssetInfo;

        let (root, state) = temp_vault();

        let add_asset = |name: &str, hash: &str| {
            std::fs::write(root.join(name), [0x89u8]).unwrap();
            state
                .session()
                .unwrap()
                .vault
                .write()
                .asset_index
                .upsert(AssetInfo {
                    path: name.into(),
                    file_name: name.into(),
                    file_type: basalt_types::FileType::Image,
                    mime_type: "image/png".into(),
                    size_bytes: 1,
                    content_hash: hash.into(),
                    width: None,
                    height: None,
                    embeds_by: vec![],
                    linked_by: vec![],
                });
        };

        // Referenced asset + an unreferenced identical copy.
        add_asset("ref.png", "H");
        add_asset("refdup.png", "H");
        // Unique orphan.
        add_asset("orphan.png", "O");
        // Unreferenced duplicate pair — exactly one copy must survive.
        add_asset("k1.png", "K");
        add_asset("k2.png", "K");

        // Make the reference real: b.md embeds ref.png, then the replay
        // derives ref.png's reverse reference and arms the cleanup guard.
        {
            let b_abs = root.join("b.md").to_string_lossy().to_string();
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.add_note(&b_abs, "![[ref.png]]");
            vault.rebuild_asset_relationships();
            assert_eq!(
                vault.asset_index.get("ref.png").unwrap().embeds_by,
                vec![b_abs],
                "replay resolves the embed to the indexed asset"
            );
        }

        let res = cleanup_assets_impl(&state).unwrap();

        assert!(root.join("ref.png").exists(), "referenced asset kept");
        assert!(
            !root.join("refdup.png").exists(),
            "unreferenced duplicate of referenced content deleted"
        );
        assert!(!root.join("orphan.png").exists(), "unique orphan deleted");
        assert!(
            root.join("k1.png").exists(),
            "keeper of unreferenced dup group kept"
        );
        assert!(
            !root.join("k2.png").exists(),
            "extra unreferenced dup deleted"
        );

        assert_eq!(res.orphans_deleted, 1, "only the unique orphan");
        assert_eq!(res.duplicates_deleted, 2, "refdup + k2");
    }

    fn sample_png(path: &str) -> basalt_types::AssetInfo {
        basalt_types::AssetInfo {
            path: path.into(),
            file_name: path.rfind('/').map_or(path, |i| &path[i + 1..]).into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 1,
            content_hash: String::new(),
            width: None,
            height: None,
            embeds_by: vec![],
            linked_by: vec![],
        }
    }

    /// The rebuilt marker means "a replay covered these rows", not "a replay
    /// ran". Until the asset rows exist and reconcile replays them, cleanup
    /// must stay closed.
    #[test]
    fn cleanup_is_closed_until_the_warm_boot_replay_runs() {
        let (root, state) = temp_vault();
        std::fs::write(root.join("photo.png"), b"png").unwrap();
        let session = state.session().unwrap();
        {
            let mut vault = session.vault.write();
            // Warm-boot shape: note metadata is hydrated, assets are not.
            vault.add_note("note.md", "![[photo.png]]");
            // The row existing before the replay is the guarded state: it has
            // no reverse references, and the flag must still be false.
            vault.asset_index.upsert(sample_png("photo.png"));
            assert!(!vault.asset_index.relationships_rebuilt());
        }

        let error = match cleanup_assets_impl(&state) {
            Ok(_) => panic!("cleanup must be closed before the replay"),
            Err(error) => error,
        };
        assert!(error.to_string().contains("relationships"), "got {error}");

        {
            let mut vault = session.vault.write();
            basalt_vault::reconcile_assets_from_disk(&mut vault, &root);
            assert!(vault.asset_index.relationships_rebuilt());
            assert_eq!(vault.asset_index.audit().orphan_count, 0);
        }

        let res = cleanup_assets_impl(&state).expect("cleanup after the replay");
        assert_eq!(res.orphans_deleted, 0);
        assert_eq!(res.duplicates_deleted, 0);
        assert!(root.join("photo.png").exists());
    }

    /// Deleting an attachment is irreversible: an index whose relationships
    /// were never replayed reports every asset as an orphan, so cleanup must
    /// refuse instead of wiping them.
    #[test]
    fn cleanup_refuses_when_relationships_were_never_rebuilt() {
        let (root, state) = temp_vault();
        std::fs::write(root.join("orphan.png"), [0x89u8]).unwrap();
        state
            .session()
            .unwrap()
            .vault
            .write()
            .asset_index
            .upsert(sample_png("orphan.png"));

        let error = match cleanup_assets_impl(&state) {
            Ok(_) => panic!("cleanup must fail closed"),
            Err(error) => error,
        };
        assert!(
            error.to_string().contains("relationships"),
            "error should name the missing replay, got {error}"
        );
        assert!(
            root.join("orphan.png").exists(),
            "refused cleanup must not touch disk"
        );
    }

    /// After a replay, a note-referenced attachment is not scheduled for
    /// deletion (the first half of the orphan false-positive bug).
    #[test]
    fn cleanup_after_rebuild_plans_no_deletion_for_embedded_asset() {
        let (root, state) = temp_vault();
        std::fs::write(root.join("photo.png"), b"png").unwrap();
        state
            .session()
            .unwrap()
            .vault
            .write()
            .asset_index
            .upsert(sample_png("photo.png"));

        let session = state.session().unwrap();
        {
            let mut vault = session.vault.write();
            vault.add_note("note.md", "![[photo.png]]");
            vault.rebuild_asset_relationships();
        }

        let res = cleanup_assets_impl(&state).expect("cleanup after rebuild");
        assert_eq!(res.orphans_deleted, 0);
        assert_eq!(res.duplicates_deleted, 0);
        assert!(root.join("photo.png").exists(), "referenced asset kept");
    }
}
