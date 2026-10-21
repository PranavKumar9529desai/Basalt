//! Bulk-reorganize existing attachments; embed-target rewriting lives in `rewrite`.

use std::borrow::Cow;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Local, TimeZone};
use tauri::State;

use crate::app_state::AppState;
use crate::commands::common::register_self_writes;
use crate::error::{AppError, AppResult};

use super::naming::NamingContext;
use super::policy::resolve;
use super::save::file_mtime_date;
use super::{extension_of, vault_relative_path, AttachmentSettings, ReorganizeResult};

/// Bulk-reorganize all existing attachments according to the active attachment
/// policy.
///
/// For every tracked asset, computes where it *should* live under the active
/// templates. Files already in the correct location are skipped. Moves update
/// the asset index, and all `![[...]]` embed targets across every note are
/// rewritten to match.
#[tauri::command]
pub fn reorganize_assets(state: State<AppState>) -> AppResult<ReorganizeResult> {
    let config = state.config.read();
    reorganize_assets_impl(state.inner(), &config.settings)
}

/// Testable core of `reorganize_assets`. `settings` mirrors `config.settings`
/// so unit tests can drive the rules directly with a real `AppState`.
fn reorganize_assets_impl(
    state: &AppState,
    settings: &std::collections::HashMap<String, serde_json::Value>,
) -> AppResult<ReorganizeResult> {
    use basalt_vault::asset_index::AssetInfo;

    let settings = AttachmentSettings::from_map(settings);
    let session = state.session()?;
    let vault_root = session.path.clone();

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
        let ext = extension_of(&asset.file_name);
        let note_path = owning_note(&asset.embeds_by, &vault_root);
        let policy = settings.for_note(note_path.as_deref(), ext);

        // `by_date` keeps filing assets by their own mtime; every other policy
        // resolves against the clock.
        let now = if policy.path_template.contains("${date") {
            mtime_midnight(&vault_root.join(&asset.path))
        } else {
            Local::now()
        };
        let ctx = NamingContext {
            note_path: note_path.as_deref(),
            original_name: &asset.file_name,
            extension: ext,
            md5: &asset.content_hash,
            attachment_folder: &settings.folder,
            now,
        };
        let mut target = resolve(policy, &ctx)?;

        // Keep an already-correct name, including a `-N` collision suffix, so
        // repeated runs do not renumber filed attachments.
        let current_stem = file_stem(&asset.file_name);
        if current_stem == target.stem || is_counter_of(current_stem, &target.stem) {
            target.stem = current_stem.to_string();
        }

        let target_dir = vault_root.join(&target.dir);

        // Resolve collision: if target path exists on disk or is claimed by
        // an earlier planned move, append -1, -2, … until free.
        let mut final_name = format!("{}.{ext}", target.stem);
        let mut final_path = target_dir.join(&final_name);
        let mut counter = 1u32;
        loop {
            if !final_path.exists() && !claimed.contains(&final_path) {
                break; // Free slot.
            }
            if final_path == vault_root.join(&asset.path) {
                break; // Already at the target — will be skipped below.
            }
            final_name = format!("{}-{counter}.{ext}", target.stem);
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

    // Phase 2: Execute moves on disk without holding the vault lock, then
    // update the asset index in one short write.
    struct ExecutedMove {
        old_path: String,
        updated: basalt_vault::asset_index::AssetInfo,
    }

    let mut files_moved: u32 = 0;
    let mut moved_pairs: Vec<(String, String)> = Vec::new();
    let mut executed: Vec<ExecutedMove> = Vec::new();

    for mv in &planned {
        let target_dir = mv.new_abs.parent().unwrap_or(&vault_root);
        let _ = std::fs::create_dir_all(target_dir);

        let old_abs = vault_root.join(&mv.old_path);
        register_self_writes(state, std::slice::from_ref(&old_abs));

        if std::fs::rename(&old_abs, &mv.new_abs).is_err() {
            crate::commands::common::rollback_self_write(state, &old_abs);
            continue;
        }

        let old_info = session
            .vault
            .read()
            .asset_index
            .iter()
            .find(|a| a.path == mv.old_path)
            .cloned();
        let Some(mut updated) = old_info else { continue; };
        updated.path = mv.new_path.clone();
        updated.file_name = mv
            .new_abs
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&updated.file_name)
            .to_string();
        updated.file_type = basalt_vault::asset_index::infer_file_type(&updated.file_name);
        updated.mime_type = basalt_vault::asset_index::infer_mime_type(&updated.file_name).to_string();
        files_moved += 1;
        moved_pairs.push((mv.old_path.clone(), mv.new_path.clone()));
        executed.push(ExecutedMove {
            old_path: mv.old_path.clone(),
            updated,
        });
    }

    {
        let mut vault = session.vault.write();
        for mv in &executed {
            vault.asset_index.remove(&mv.old_path);
            vault.asset_index.upsert(mv.updated.clone());
        }
    }

    // Phase 3: Rewrite embed targets in all notes for moved assets.
    let embeds_rewritten = if moved_pairs.is_empty() {
        0
    } else {
        crate::commands::common::rewrite_moved_asset_embeds(state, &vault_root, &moved_pairs)?
    };

    Ok(ReorganizeResult {
        files_moved,
        embeds_rewritten,
    })
}

/// Owning note for a `by_note`-style template: the first embedding note by
/// basename, ties broken by path so runs stay deterministic. Paths are
/// normalised to vault-relative first — an absolute entry in `embeds_by` would
/// otherwise resolve to a `tmp/…` mirror of the vault root.
fn owning_note<'a>(embeds: &'a [String], vault_root: &Path) -> Option<Cow<'a, str>> {
    embeds
        .iter()
        .map(|path| vault_relative_path(vault_root, path))
        .min_by(|a, b| file_stem(a).cmp(file_stem(b)).then_with(|| a.cmp(b)))
}

fn file_stem(file_name: &str) -> &str {
    Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name)
}

/// `"{base}-{n}"` with an all-digit `n` — an existing collision suffix.
fn is_counter_of(current_stem: &str, base: &str) -> bool {
    current_stem
        .strip_prefix(&format!("{base}-"))
        .is_some_and(|rest| !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()))
}

fn mtime_midnight(path: &Path) -> DateTime<Local> {
    let (y, m, d) = file_mtime_date(path);
    Local
        .with_ymd_and_hms(y, m, d, 0, 0, 0)
        .single()
        .unwrap_or_else(Local::now)
}

#[path = "reorganize_tests.rs"]
#[cfg(test)]
mod tests;
