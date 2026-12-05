//! Asset management: list, audit, cleanup, reorganize, and save attachments.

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

#[derive(Serialize, ts_rs::TS)]
/// Result of a bulk asset reorganization.
pub struct ReorganizeResult {
    /// Number of attachment files moved to their correct location.
    pub files_moved: u32,
    /// Number of notes whose `![[...]]` / `[[...]]` asset targets were
    /// rewritten.
    pub embeds_rewritten: u32,
}

#[derive(Serialize, ts_rs::TS)]
/// Result of saving a binary attachment to the vault.
pub struct SaveAttachmentResult {
    /// Canonical vault-relative path, e.g. `"_attachments/image.png"`.
    pub path: String,
    /// Filename written (may differ from input due to collision handling).
    pub name: String,
}

/// Return all non-markdown assets tracked in the vault.
pub fn get_assets(state: &AppState) -> AppResult<Vec<basalt_types::AssetInfo>> {
    let session = state.session()?;
    let all = session.vault.read().asset_index.all();
    Ok(all)
}

/// Run a consistency audit: count orphans and duplicates.
pub fn get_asset_audit(state: &AppState) -> AppResult<basalt_vault::AssetAuditReport> {
    let session = state.session()?;
    let audit = session.vault.read().asset_index.audit();
    Ok(audit)
}

#[derive(Serialize, ts_rs::TS)]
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
pub fn cleanup_assets(state: &AppState) -> AppResult<CleanupResult> {
    cleanup_assets_impl(state)
}

/// Testable core of `cleanup_assets` (no `crate::host::State`).
fn cleanup_assets_impl(state: &AppState) -> AppResult<CleanupResult> {
    let session = state.session()?;
    let vault_root = session.path.clone();

    // Fail closed if WorkspaceDb is absent or its recovery table cannot be read.
    let db = state.current_workspace_db().ok_or_else(|| {
        crate::error::AppError::Workspace(
            "workspace database is not open; refusing to delete assets".to_string(),
        )
    })?;
    let recovery_rows = db.all_recovery_contents()?;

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

        let mut recovery_protected: std::collections::HashSet<String> =
            std::collections::HashSet::new();
        for (source_path, content) in &recovery_rows {
            collect_recovery_asset_refs(
                source_path,
                content,
                &vault.asset_index,
                &mut recovery_protected,
            );
        }

        let is_referenced = |asset: &basalt_types::AssetInfo| {
            !asset.embeds_by.is_empty()
                || !asset.linked_by.is_empty()
                || recovery_protected.contains(&asset.path)
        };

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
            if group.iter().any(|a| is_referenced(a)) {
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
            if is_referenced(asset) || keep.contains(&asset.path) {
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
                vault.remove_asset(path);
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

fn resolve_recovery_target(
    asset_index: &basalt_vault::AssetIndex,
    raw_target: &str,
    source_dir: Option<&str>,
    protected: &mut std::collections::HashSet<String>,
) {
    let trimmed = basalt_types::wikilink_target(raw_target);
    if trimmed.is_empty() {
        return;
    }
    let normalized = trimmed.replace('\\', "/");
    let clean = normalized.strip_prefix("./").unwrap_or(&normalized);
    if let Some(asset) = asset_index.resolve_asset(clean, source_dir) {
        protected.insert(asset.path.clone());
    }
}

fn collect_markdown_asset_refs(
    content: &str,
    asset_index: &basalt_vault::AssetIndex,
    source_dir: Option<&str>,
    protected: &mut std::collections::HashSet<String>,
) {
    let meta = basalt_parser::extract_metadata(content);
    for target in meta.embeds.iter().chain(meta.links.iter()) {
        resolve_recovery_target(asset_index, target.as_str(), source_dir, protected);
    }
}

fn collect_expr_asset_refs(
    expr: &basalt_parser::query::Expr,
    asset_index: &basalt_vault::AssetIndex,
    source_dir: Option<&str>,
    protected: &mut std::collections::HashSet<String>,
) {
    use basalt_parser::query::{Expr, Literal};
    match expr {
        Expr::Literal(Literal::Link(link)) => {
            resolve_recovery_target(asset_index, &link.path, source_dir, protected);
        }
        Expr::Func { name, args } => {
            if matches!(
                name.to_ascii_lowercase().as_str(),
                "haslink" | "link" | "image"
            ) {
                for arg in args {
                    if let Expr::Literal(Literal::Text(s)) = arg {
                        resolve_recovery_target(asset_index, s, source_dir, protected);
                    }
                }
            }
            for arg in args {
                collect_expr_asset_refs(arg, asset_index, source_dir, protected);
            }
        }
        Expr::Comparison { left, right, .. }
        | Expr::And(left, right)
        | Expr::Or(left, right)
        | Expr::Binary { left, right, .. } => {
            collect_expr_asset_refs(left, asset_index, source_dir, protected);
            collect_expr_asset_refs(right, asset_index, source_dir, protected);
        }
        Expr::Not(inner) | Expr::Negate(inner) => {
            collect_expr_asset_refs(inner, asset_index, source_dir, protected);
        }
        Expr::Call { target, args } => {
            collect_expr_asset_refs(target, asset_index, source_dir, protected);
            for arg in args {
                collect_expr_asset_refs(arg, asset_index, source_dir, protected);
            }
        }
        Expr::Index { target, index } => {
            collect_expr_asset_refs(target, asset_index, source_dir, protected);
            collect_expr_asset_refs(index, asset_index, source_dir, protected);
        }
        Expr::Object { entries } => {
            for (_, val) in entries {
                collect_expr_asset_refs(val, asset_index, source_dir, protected);
            }
        }
        Expr::List { items } => {
            for item in items {
                collect_expr_asset_refs(item, asset_index, source_dir, protected);
            }
        }
        Expr::Lambda { body, .. } => {
            collect_expr_asset_refs(body, asset_index, source_dir, protected);
        }
        Expr::Field(_) | Expr::Literal(_) => {}
    }
}

fn collect_recovery_asset_refs(
    source_path: &str,
    content: &str,
    asset_index: &basalt_vault::AssetIndex,
    protected: &mut std::collections::HashSet<String>,
) {
    let path = std::path::Path::new(source_path);
    let source_dir = path.parent().and_then(|p| p.to_str());

    if basalt_types::is_canvas_path(path) {
        if let Ok(doc) = basalt_canvas::parse(content) {
            for node in &doc.nodes {
                match node {
                    basalt_canvas::CanvasNode::File(f) => {
                        resolve_recovery_target(asset_index, &f.file, source_dir, protected);
                    }
                    basalt_canvas::CanvasNode::Group(g) => {
                        if let Some(bg) = &g.background {
                            resolve_recovery_target(asset_index, bg, source_dir, protected);
                        }
                    }
                    basalt_canvas::CanvasNode::Text(t) => {
                        collect_markdown_asset_refs(&t.text, asset_index, source_dir, protected);
                    }
                    basalt_canvas::CanvasNode::Link(_) => {}
                }
            }
        }
    } else if basalt_types::is_drawing_path(path) {
        let payload = basalt_drawing::parse_drawing_content(content);
        for text in &payload.text_elements {
            collect_markdown_asset_refs(text, asset_index, source_dir, protected);
        }
        if basalt_types::is_md_path(path) {
            collect_markdown_asset_refs(content, asset_index, source_dir, protected);
        }
    } else if basalt_types::is_base_path(path) {
        for spec in basalt_parser::scan_wikilinks(content) {
            if let Some(target) = content.get(spec.target_from..spec.target_to) {
                resolve_recovery_target(asset_index, target, source_dir, protected);
            }
        }
        if let Ok(config) = basalt_bases::BaseConfig::parse(content) {
            if let Some(filter) = config.global_filters() {
                if let Ok(expr) = basalt_bases::lower_filter(filter) {
                    collect_expr_asset_refs(&expr, asset_index, source_dir, protected);
                }
            }
            for view in config.views() {
                if let Some(filter) = &view.filters {
                    if let Ok(expr) = basalt_bases::lower_filter(filter) {
                        collect_expr_asset_refs(&expr, asset_index, source_dir, protected);
                    }
                }
            }
            for formula in config.formulas().values() {
                if let Ok(expr) = basalt_bases::lower_expression(formula) {
                    collect_expr_asset_refs(&expr, asset_index, source_dir, protected);
                }
            }
            for summary in config.summaries().values() {
                if let Ok(expr) = basalt_bases::lower_expression(summary) {
                    collect_expr_asset_refs(&expr, asset_index, source_dir, protected);
                }
            }
        }
    } else if basalt_types::is_md_path(path) {
        collect_markdown_asset_refs(content, asset_index, source_dir, protected);
        if basalt_drawing::is_drawing_content(content) {
            let payload = basalt_drawing::parse_drawing_content(content);
            for text in &payload.text_elements {
                collect_markdown_asset_refs(text, asset_index, source_dir, protected);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::commands::common::tests::temp_vault;

    fn install_db(root: &std::path::Path, state: &AppState) -> crate::core::workspace::WorkspaceDb {
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        state.current_workspace_db().expect("workspace db")
    }

    fn insert_test_asset(root: &std::path::Path, state: &AppState, name: &str, hash: &str) {
        if let Some(parent) = root.join(name).parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(root.join(name), [0x89u8]).unwrap();
        state
            .session()
            .unwrap()
            .vault
            .write()
            .asset_index
            .upsert(basalt_types::AssetInfo {
                path: name.into(),
                file_name: name.rsplit('/').next().unwrap_or(name).into(),
                file_type: basalt_types::FileType::Image,
                mime_type: "image/png".into(),
                size_bytes: 1,
                content_hash: hash.into(),
                width: None,
                height: None,
                embeds_by: vec![],
                linked_by: vec![],
            });
    }

    /// Cleanup must never delete a referenced asset (even a byte-identical
    /// duplicate), and must keep one copy per unreferenced duplicate group.
    #[test]
    fn cleanup_preserves_referenced_duplicates_and_keeps_one_copy() {
        let (root, state) = temp_vault();
        install_db(&root, &state);

        // Referenced asset + an unreferenced identical copy.
        insert_test_asset(&root, &state, "ref.png", "H");
        insert_test_asset(&root, &state, "refdup.png", "H");
        // Unique orphan.
        insert_test_asset(&root, &state, "orphan.png", "O");
        // Unreferenced duplicate pair — exactly one copy must survive.
        insert_test_asset(&root, &state, "k1.png", "K");
        insert_test_asset(&root, &state, "k2.png", "K");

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
        install_db(&root, &state);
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
        install_db(&root, &state);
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
        install_db(&root, &state);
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

    #[test]
    fn cleanup_fails_closed_when_workspace_db_is_missing() {
        let (root, state) = temp_vault();
        insert_test_asset(&root, &state, "orphan.png", "O");
        {
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.rebuild_asset_relationships();
            assert!(vault.asset_index.relationships_rebuilt());
        }

        let error = match cleanup_assets_impl(&state) {
            Ok(_) => panic!("cleanup must fail closed when WorkspaceDb is absent"),
            Err(error) => error,
        };
        assert!(
            matches!(error, crate::error::AppError::Workspace(_)),
            "expected AppError::Workspace, got {error:?}"
        );
        assert!(
            root.join("orphan.png").exists(),
            "refused cleanup must not delete files on disk"
        );
        assert!(
            state
                .session()
                .unwrap()
                .vault
                .read()
                .asset_index
                .get("orphan.png")
                .is_some(),
            "refused cleanup must not mutate asset_index"
        );
    }

    #[test]
    fn cleanup_protects_recovery_referenced_assets_across_all_leaf_types() {
        let (root, state) = temp_vault();
        let db = install_db(&root, &state);

        insert_test_asset(&root, &state, "assets/md_ref.png", "H1");
        insert_test_asset(&root, &state, "assets/canvas_file.png", "H2");
        insert_test_asset(&root, &state, "assets/canvas_text.png", "H3");
        insert_test_asset(&root, &state, "assets/canvas_bg.png", "H4");
        insert_test_asset(&root, &state, "assets/draw_raw.png", "H5");
        insert_test_asset(&root, &state, "assets/draw_md.png", "H6");
        insert_test_asset(&root, &state, "assets/base_filter.png", "H7");
        insert_test_asset(&root, &state, "assets/base_wiki.png", "H8");
        insert_test_asset(&root, &state, "assets/true_orphan.png", "H9");

        {
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.rebuild_asset_relationships();
        }

        let t0 = 1_700_000_000_000u64;
        // 1. Markdown recovery snapshot (embed + stem link)
        db.capture_version(
            "notes/draft.md",
            "Recovered draft with ![[md_ref.png]]",
            "edited",
            t0,
            false,
        )
        .unwrap();

        // 2. Canvas recovery snapshot (file node, text node, group background)
        let canvas_json = r#"{
            "nodes": [
                {"id": "1", "type": "file", "x": 0, "y": 0, "width": 100, "height": 100, "file": "assets/canvas_file.png"},
                {"id": "2", "type": "text", "x": 0, "y": 0, "width": 100, "height": 100, "text": "See ![[canvas_text.png]]"},
                {"id": "3", "type": "group", "x": 0, "y": 0, "width": 200, "height": 200, "background": "assets/canvas_bg.png"}
            ],
            "edges": []
        }"#;
        db.capture_version("boards/board.canvas", canvas_json, "edited", t0 + 1, false)
            .unwrap();

        // 3. Raw .excalidraw recovery snapshot
        let raw_drawing = r#"{
            "type": "excalidraw",
            "version": 2,
            "elements": [
                {"type": "text", "id": "t1", "text": "[[draw_raw.png]]", "isDeleted": false}
            ],
            "files": {}
        }"#;
        db.capture_version(
            "draw/sketch.excalidraw",
            raw_drawing,
            "edited",
            t0 + 2,
            false,
        )
        .unwrap();

        // 4. .excalidraw.md recovery snapshot
        let md_drawing = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Embedded Files\nf1: [[assets/draw_md.png]]\n\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"elements\":[]}\n```\n";
        db.capture_version(
            "draw/arch.excalidraw.md",
            md_drawing,
            "edited",
            t0 + 3,
            false,
        )
        .unwrap();

        // 5. .base recovery snapshot (hasLink filter + wikilink in view config)
        let base_yaml = "filters: 'file.hasLink(\"assets/base_filter.png\")'\nviews:\n  - name: Gallery\n    type: cards\n    image: \"![[base_wiki.png]]\"\n";
        db.capture_version("views/items.base", base_yaml, "edited", t0 + 4, false)
            .unwrap();

        let res = cleanup_assets_impl(&state).expect("cleanup with recovery snapshots");
        assert_eq!(res.orphans_deleted, 1, "only true_orphan.png deleted");
        assert_eq!(res.duplicates_deleted, 0);

        for kept in [
            "assets/md_ref.png",
            "assets/canvas_file.png",
            "assets/canvas_text.png",
            "assets/canvas_bg.png",
            "assets/draw_raw.png",
            "assets/draw_md.png",
            "assets/base_filter.png",
            "assets/base_wiki.png",
        ] {
            assert!(root.join(kept).exists(), "{kept} must be protected by recovery");
        }
        assert!(!root.join("assets/true_orphan.png").exists());
    }

    #[test]
    fn cleanup_protects_recovery_referenced_duplicate_copy() {
        let (root, state) = temp_vault();
        let db = install_db(&root, &state);

        // Two byte-identical copies: `a_unreferenced.png` has the shorter path,
        // `z_recovery_ref.png` is referenced ONLY by a recovery snapshot.
        // Cleanup must keep `z_recovery_ref.png` and delete `a_unreferenced.png`.
        insert_test_asset(&root, &state, "a_unreferenced.png", "DUP_HASH");
        insert_test_asset(&root, &state, "z_recovery_ref.png", "DUP_HASH");

        // Second duplicate group where both copies are referenced (one live, one recovery):
        // neither may be deleted.
        insert_test_asset(&root, &state, "live_copy.png", "BOTH_HASH");
        insert_test_asset(&root, &state, "rec_copy.png", "BOTH_HASH");

        {
            let b_abs = root.join("b.md").to_string_lossy().to_string();
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.add_note(&b_abs, "![[live_copy.png]]");
            vault.rebuild_asset_relationships();
        }

        let t0 = 1_700_000_000_000u64;
        db.capture_version(
            "draft.md",
            "![[z_recovery_ref.png]] and ![[rec_copy.png]]",
            "edited",
            t0,
            false,
        )
        .unwrap();

        let res = cleanup_assets_impl(&state).expect("cleanup duplicate groups");
        assert_eq!(res.orphans_deleted, 0);
        assert_eq!(res.duplicates_deleted, 1, "only a_unreferenced.png deleted");

        assert!(!root.join("a_unreferenced.png").exists());
        assert!(root.join("z_recovery_ref.png").exists());
        assert!(root.join("live_copy.png").exists());
        assert!(root.join("rec_copy.png").exists());
    }
}
