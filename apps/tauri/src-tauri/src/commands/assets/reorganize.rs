//! Bulk-reorganize existing attachments; embed-target rewriting lives in `rewrite`.

use std::path::{Path, PathBuf};

use tauri::State;

use crate::app_state::AppState;
use crate::commands::common::{register_self_writes, strip_asset_ext};
use crate::error::{AppError, AppResult};

use super::save::file_mtime_date;
use super::ReorganizeResult;
use basalt_parser::link_rewrite::{rewrite_wikilinks_asset, AssetRename};

/// Bulk-reorganize all existing attachments according to the current
/// `attachmentOrganization` and `attachmentNaming` settings.
///
/// For every tracked asset, computes where it *should* live under the active
/// rules.  Files already in the correct location are skipped.  Moves update
/// the asset index, and all `![[...]]` embed targets across every note are
/// rewritten to match.
#[tauri::command]
pub fn reorganize_assets(
    state: State<AppState>,
) -> AppResult<ReorganizeResult> {
    let config = state.config.read();
    reorganize_assets_impl(state.inner(), &config.settings)
}

/// Testable core of `reorganize_assets`. `settings` mirrors `config.settings`
/// so unit tests can drive the rules directly with a real `AppState`;
/// `None` uses in-memory defaults (flat / `_attachments` / `{original_name}`).
fn reorganize_assets_impl(
    state: &AppState,
    settings: &std::collections::HashMap<String, serde_json::Value>,
) -> AppResult<ReorganizeResult> {
    use basalt_vault::asset_index::AssetInfo;

    let get = |key: &str| settings.get(key).and_then(|v| v.as_str());

    let session = state.session()?;
    let vault_root = session.path.clone();
    let attachments_dir = get("attachmentFolder").unwrap_or("_attachments");
    let organization = get("attachmentOrganization").unwrap_or("flat");
    let naming = get("attachmentNaming").unwrap_or("{original_name}");

    let base_dir = vault_root.join(attachments_dir);

    // Helper: file-type sub-directory for `by_type` organization.
    let type_dir_for = |ext: &str| -> &'static str {
        match ext {
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" => "images",
            "mp3" | "wav" | "flac" | "ogg" | "aac" | "m4a" => "audio",
            "mp4" | "mov" | "avi" | "webm" | "mkv" => "video",
            "pdf" | "doc" | "docx" | "xls" | "xlsx" => "documents",
            _ => "other",
        }
    };

    // Helper: extract the embedding note stem from asset.embeds_by.
    // Returns (note_stem, note_path) or None.
    let note_from_embeds = |embeds: &[String]| -> Option<(String, String)> {
        if embeds.is_empty() {
            return None;
        }
        // Pick the first embedding note by alphabetical basename.
        let mut notes: Vec<&String> = embeds.iter().collect();
        notes.sort_by(|a, b| {
            let na = Path::new(a)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            let nb = Path::new(b)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            na.cmp(nb)
        });
        let note_abs = notes[0].clone();
        let stem = Path::new(&note_abs)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("_unfiled")
            .to_string();
        Some((stem, note_abs))
    };

    // Helper: extension from asset file_name.
    let ext_of = |fn_name: &str| -> String {
        Path::new(fn_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("bin")
            .to_string()
    };

    // Helper: compute the target directory for an asset under the current rules.
    let compute_target_dir = |asset: &AssetInfo| -> std::path::PathBuf {
        match organization {
            "by_note" => {
                if let Some((note_stem, _)) = note_from_embeds(&asset.embeds_by) {
                    base_dir.join(note_stem)
                } else {
                    base_dir.join("_unfiled")
                }
            }
            "by_type" => base_dir.join(type_dir_for(&ext_of(&asset.file_name))),
            "by_date" => {
                let (y, m, _d) = file_mtime_date(&vault_root.join(&asset.path));
                base_dir.join(format!("{y:04}-{m:02}"))
            }
            _ => base_dir.clone(), // "flat"
        }
    };

    // Helper: compute the target filename stem for an asset under naming rules.
    let compute_stem = |asset: &AssetInfo| -> String {
        match naming {
            "{note_name}-{n}" => {
                let note_stem = note_from_embeds(&asset.embeds_by)
                    .map(|(s, _)| s)
                    .unwrap_or_else(|| "note".to_string());
                // Parity with save_attachment: `{n}` is a collision counter
                // (`foo.png`, `foo-1.png`, …), not the original stem. Preserve
                // an existing `-N` suffix so reorganize doesn't renumber
                // already-filed assets.
                let cur_stem = Path::new(&asset.file_name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("");
                if let Some(rest) = cur_stem.strip_prefix(&format!("{note_stem}-")) {
                    if !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()) {
                        return format!("{note_stem}-{rest}");
                    }
                }
                note_stem
            }
            "{date}-{original_name}" => {
                let (y, m, d) = file_mtime_date(&vault_root.join(&asset.path));
                let original_stem = Path::new(&asset.file_name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&asset.file_name);
                format!("{y:04}{m:02}{d:02}-{original_stem}")
            }
            _ => {
                // "{original_name}" or unknown — keep original filename stem.
                Path::new(&asset.file_name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&asset.file_name)
                    .to_string()
            }
        }
    };

    // Phase 1: Plan moves using absolute paths only for filesystem operations.
    struct PlannedMove {
        old_path: String,
        new_path: String,
        new_abs: PathBuf,
    }

    let all_assets: Vec<AssetInfo> = {
        let vault = session.vault.read();
        vault.asset_index.all()
    };

    let mut planned: Vec<PlannedMove> = Vec::new();
    let mut claimed: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
    for asset in &all_assets {
        let ext = ext_of(&asset.file_name);
        let target_dir = compute_target_dir(asset);
        let target_stem = compute_stem(asset);

        // Resolve collision: if target path exists on disk or is claimed by
        // an earlier planned move, append -1, -2, … until free.
        let mut final_name = format!("{target_stem}.{ext}");
        let mut final_path = target_dir.join(&final_name);
        let mut counter = 1u32;
        loop {
            if !final_path.exists() && !claimed.contains(&final_path) {
                break; // Free slot.
            }
            if final_path == vault_root.join(&asset.path) {
                break; // Already at the target — will be skipped below.
            }
            final_name = format!("{target_stem}-{counter}.{ext}");
            final_path = target_dir.join(&final_name);
            counter += 1;
        }

        // Skip if already in the correct location.
        if final_path == vault_root.join(&asset.path) {
            continue;
        }

        claimed.insert(final_path.clone());

        let rel_path = match basalt_types::VaultPath::from_fs_path(&vault_root, &final_path) {
            Ok(vp) => vp.into_inner(),
            Err(e) => return Err(AppError::Validation(e.to_string())),
        };

        planned.push(PlannedMove {
            old_path: asset.path.clone(),
            new_path: rel_path,
            new_abs: final_path,
        });
    }
    if planned.is_empty() {
        return Ok(ReorganizeResult {
            files_moved: 0,
            embeds_rewritten: 0,
        });
    }

    // Phase 2: Execute moves, update asset index.
    let mut files_moved: u32 = 0;
    let mut moved_pairs: Vec<(String, String)> = Vec::new(); // (old_path, new_path)

    {
        let mut vault = session.vault.write();

        for mv in &planned {
            // Ensure target directory exists.
            let target_dir = mv.new_abs.parent().unwrap_or(&vault_root);
            let _ = std::fs::create_dir_all(target_dir);

            let old_abs = vault_root.join(&mv.old_path);
            register_self_writes(state, std::slice::from_ref(&old_abs));

            if std::fs::rename(&old_abs, &mv.new_abs).is_err() {
                crate::commands::common::rollback_self_write(state, &old_abs);
                continue;
            }

            // Update index: remove old entry, insert updated.
            if let Some(old_info) = vault.asset_index.remove(&mv.old_path) {
                let mut updated = old_info;
                updated.path = mv.new_path.clone();
                updated.file_name = mv
                    .new_abs
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&updated.file_name)
                    .to_string();
                updated.file_type = basalt_vault::asset_index::infer_file_type(&updated.file_name);
                updated.mime_type =
                    basalt_vault::asset_index::infer_mime_type(&updated.file_name).to_string();
                vault.asset_index.upsert(updated);
            }

            files_moved += 1;
            moved_pairs.push((mv.old_path.clone(), mv.new_path.clone()));
        }
    }

    // Phase 3: Rewrite embed targets in all notes for moved assets.
    let mut embeds_rewritten: u32 = 0;
    if !moved_pairs.is_empty() {
        let candidates: Vec<String> = {
            let vault = session.vault.read();
            vault.note_paths()
        };

        // (relative path, new content) for every note whose embeds changed.
        let mut rewritten: Vec<(String, String)> = Vec::new();
        for (old_path, new_path) in &moved_pairs {
            let old_target = strip_asset_ext(Path::new(old_path));
            let new_target = strip_asset_ext(Path::new(new_path));
            for note_path in &candidates {
                let note_fs = match basalt_types::VaultPath::new(note_path) {
                    Ok(vp) => vp.to_fs_path(&vault_root),
                    Err(_) => PathBuf::from(note_path),
                };
                let Ok(content) = std::fs::read_to_string(&note_fs) else {
                    continue;
                };
                if !content.contains(old_target.as_ref()) {
                    continue;
                }
                let next = rewrite_wikilinks_asset(
                    &content,
                    &AssetRename::new(old_target.as_ref(), new_target.as_ref()),
                );
                if next == content {
                    continue;
                }
                // Overlapping asset pairs can touch the same note twice; keep
                // only the latest content so cache/index see a single write.
                if let Some(entry) = rewritten.iter_mut().find(|(p, _)| p == note_path) {
                    entry.1 = next;
                } else {
                    rewritten.push((note_path.clone(), next));
                }
            }
        }

        if !rewritten.is_empty() {
            let rewrite_paths: Vec<PathBuf> = rewritten
                .iter()
                .map(|(p, _)| match basalt_types::VaultPath::new(p) {
                    Ok(vp) => vp.to_fs_path(&vault_root),
                    Err(_) => PathBuf::from(p),
                })
                .collect();
            // 1. Self-write markers BEFORE the disk I/O.
            register_self_writes(state, &rewrite_paths);

            // 2. Disk writes; roll back markers on any failure.
            for (idx, (note_path, next)) in rewritten.iter().enumerate() {
                if let Err(e) = std::fs::write(&rewrite_paths[idx], next) {
                    for p in &rewrite_paths {
                        crate::commands::common::rollback_self_write(state, p);
                    }
                    return Err(AppError::Io(format!("failed to update '{note_path}': {e}")));
                }
                embeds_rewritten += 1;
            }

            // 3. Vault cache + search index + VaultDb for every rewritten note.
            {
                let mut vault = session.vault.write();
                for (note_path, next) in &rewritten {
                    vault.add_note(note_path, next);
                }
            }
            for (note_path, next) in &rewritten {
                crate::commands::common::index_upsert(state, note_path, next);
            }
            let vault = session.vault.read();
            for (idx, (note_path, _)) in rewritten.iter().enumerate() {
                if let Some(meta) = vault.metadata(note_path).cloned() {
                    state.sync_note_to_db(note_path, &rewrite_paths[idx], &meta);
                }
            }
        }
    }
    if files_moved > 0 {
        // Invalidate media server canonical path cache when assets move (ADR-068)
        crate::commands::media::clear_path_cache();
    }

    Ok(ReorganizeResult {
        files_moved,
        embeds_rewritten,
    })
}

#[path = "reorganize_tests.rs"]
#[cfg(test)]
mod tests;
