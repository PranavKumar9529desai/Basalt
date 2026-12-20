//! Note rename: file move and wikilink rewriting (attachment relocation lives in `rename_attachments`).

use std::collections::HashMap;
use std::path::PathBuf;

use crate::app_state::AppState;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{
    BatchCommitItem, BatchCommitOptions, BatchCommitRequest, PrepareOutcome,
};
use crate::error::{AppError, AppResult};

use super::rename_attachments::rename_attachments_for_note;
use super::RenameNoteResult;
use crate::commands::common::{
    canonical_vault_path, index_remove, index_upsert, register_self_writes, resolve_md_path,
    rollback_self_writes, validate_name,
};
use basalt_parser::{rewrite_markdown_links, rewrite_wikilinks, NoteRename};
use basalt_types::path_utils::{leaf_suffix, stem_of};
use basalt_types::VaultPath;

/// Normalize and validate a user-supplied note name (a stem — no path).
/// Strips a trailing `.md`/`.markdown`, trims, and rejects directory
/// separators and empty/`.`/`..` names.
fn sanitize_name(raw: &str) -> AppResult<String> {
    let mut name = raw.trim().to_string();
    let suffix = leaf_suffix(&name);
    if !suffix.is_empty() {
        name.truncate(name.len() - suffix.len());
    }
    validate_name(name.trim_end())
}

/// One candidate planned into the rewrite batch: the file to commit, the vault
/// key it is indexed under, and whether it is the renamed note itself (always
/// re-indexed, even when its text is untouched).
struct PlannedRewrite {
    key: String,
    is_target: bool,
}

/// Rename a note in place (same folder) and keep the vault consistent with
/// itself: the note file moves, every other note that wikilinks it gets its
/// links rewritten, the graph + search index follow, and the watcher stays
/// silent for the whole operation.
///
/// Follows the write choke point contract (see the module header):
///   1. Self-write markers for the old and new path BEFORE the structural move.
///   2. The move itself, and the workspace-db path migrations, stay outside the
///      write lane.
///   3. Rewritten backlinking notes commit through one
///      [`WriteState::commit_batch`], which owns their per-path locks, atomic
///      writes, markers, and the batched vault/search/db/body-cache tail.
///   4. Emits NOTHING — the frontend initiated this and refreshes its own
///      tree; `vault://file-changed` stays "external change only".
pub fn rename_note(
    path: String,
    new_name: String,
    state: &AppState,
) -> AppResult<RenameNoteResult> {
    let settings = state.effective_settings();
    rename_note_impl(&path, &new_name, &state, Some(&settings))
}

/// Testable core of [`rename_note`] — separated from the host `State` wrapper
/// so a unit test can drive a real `AppState` over a temp vault.
/// `settings`: when `Some`, enables rename-with-note (moving assets on by_note org).
/// Tests pass `None` to use in-memory defaults.
fn rename_note_impl(
    path: &str,
    new_name: &str,
    state: &AppState,
    settings: Option<&std::collections::HashMap<String, serde_json::Value>>,
) -> AppResult<RenameNoteResult> {
    let old_abs = resolve_md_path(path, state)?;

    let new_stem = sanitize_name(new_name)?;
    let old_file_name = old_abs
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| AppError::Validation("invalid old file name".to_string()))?
        .to_string();
    // One extension table (`basalt_types::path_utils::leaf_suffix`) decides the
    // suffix this file keeps; the stem comes from the same table.
    let suffix = leaf_suffix(&old_file_name);
    let suffix = if suffix.is_empty() { ".md" } else { suffix };
    let old_stem = &stem_of(&old_file_name)
        .ok_or_else(|| AppError::Validation("invalid old file name".to_string()))?
        .to_string();
    if new_stem.eq_ignore_ascii_case(old_stem) {
        return Err(AppError::Validation(
            "the note already has that name".to_string(),
        ));
    }

    let parent = old_abs
        .parent()
        .ok_or_else(|| AppError::Validation("invalid parent directory".to_string()))?;
    let new_abs = parent.join(format!("{new_stem}{suffix}"));
    if new_abs.exists() {
        return Err(AppError::Validation(format!(
            "a note named '{new_stem}' already exists"
        )));
    }

    let rename = NoteRename::new(&old_file_name, &new_stem);
    let old_path_str = old_abs.to_string_lossy().to_string();
    let new_path_str = new_abs.to_string_lossy().to_string();
    let vault_root = canonical_vault_path(state)?;
    let old_rel = VaultPath::from_fs_path(&vault_root, &old_abs)
        .map(|v| v.into_inner())
        .unwrap_or_else(|_| old_path_str.clone());
    let new_rel = VaultPath::from_fs_path(&vault_root, &new_abs)
        .map(|v| v.into_inner())
        .unwrap_or_else(|_| new_path_str.clone());

    // 1. Candidate notes: every cached note whose links resolve to the old
    //    note (mirrors the graph resolver's normalized forms), plus the note
    //    itself so self-links are rewritten too.
    let mut candidates: Vec<String> = Vec::new();
    let preferred_key = {
        let session = state.session()?;
        let vault = session.vault.read();
        let is_relative_in_vault = vault.note_paths().iter().any(|p| p == &old_rel);
        for path_str in vault.note_paths() {
            if !basalt_types::is_note_path(std::path::Path::new(&path_str)) {
                continue;
            }
            let links_match = vault
                .metadata(&path_str)
                .map(|meta| meta.links.iter().any(|t| rename.matches(t)))
                .unwrap_or(false);
            if path_str == old_path_str || path_str == old_rel || links_match {
                candidates.push(path_str);
            }
        }
        if is_relative_in_vault {
            new_rel.clone()
        } else {
            new_path_str.clone()
        }
    };

    // 2. Self-writes BEFORE the rename so the watcher observes no transitions
    //    for the move itself. Candidate rewrites register their own marker at
    //    the write site (step 4): a candidate whose text does not change never
    //    produces an event, so a marker here would leak forever and silently
    //    swallow the NEXT external edit to that note.
    let self_write_paths: Vec<PathBuf> = vec![old_abs.clone(), new_abs.clone()];
    register_self_writes(state, &self_write_paths);

    // 3. Actually move the file. The markers exist for the transition itself,
    //    so a failed move must take them back — a leftover marker here would
    //    swallow the next EXTERNAL edit to either path.
    if let Err(e) = std::fs::rename(&old_abs, &new_abs) {
        rollback_self_writes(state, &self_write_paths);
        return Err(AppError::Io(format!("failed to rename: {e}")));
    }
    if let Some(db) = state.current_workspace_db() {
        if let Err(error) = db.migrate_folder_view_move(&old_rel, &new_rel, false) {
            eprintln!(
                "[folder_view] failed to migrate note rename {old_rel} -> {new_rel}: {error}"
            );
        }
        if let Err(error) = db.migrate_recovery_paths(&[(old_rel.clone(), new_rel.clone())]) {
            eprintln!("[recovery] failed to migrate note rename {old_rel} -> {new_rel}: {error}");
        }
        if let Err(error) = db.rekey_file_view_state(&old_rel, &new_rel) {
            eprintln!("[view_state] failed to rekey note rename {old_rel} -> {new_rel}: {error}");
        }
    }

    // A non-note document (`.base`, …) has no link graph and no search entry:
    // move its asset-index entry and stop. Running the note path would register
    // the YAML as a note and push it into full-text search.
    if !basalt_types::is_note_path(&old_abs) {
        let session = state.session()?;
        let mut vault = session.vault.write();
        if let Some(mut info) = vault.asset_index.remove(&old_rel) {
            info.path = new_rel.clone();
            info.file_name = new_abs
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or(&new_rel)
                .to_string();
            vault.asset_index.upsert(info);
        }
        return Ok(RenameNoteResult {
            path: new_rel,
            name: new_stem,
            updated_files: Vec::new(),
        });
    }

    // 4. Plan the rewrites (no vault lock held): candidates whose text will
    //    change, plus the renamed note itself so its new path is re-indexed
    //    even when its text is untouched. The lane re-reads each file and
    //    re-applies the rewrite at commit time, so an attachment rewrite in
    //    step 5 is never clobbered.
    let mut planned: HashMap<PathBuf, PlannedRewrite> = HashMap::new();
    let mut planned_order: Vec<PathBuf> = Vec::new();
    let mut target_planned = false;
    for c in &candidates {
        let is_target = *c == old_path_str || *c == old_rel;
        let (disk, key) = if is_target {
            (new_abs.clone(), preferred_key.clone())
        } else {
            let fs = match VaultPath::new(c) {
                Ok(vp) => vp.to_fs_path(&vault_root),
                Err(_) => PathBuf::from(c),
            };
            (fs, c.clone())
        };
        let Ok(content) = std::fs::read_to_string(&disk) else {
            continue;
        };
        let next = rewrite_markdown_links(&rewrite_wikilinks(&content, &rename), &rename);
        if is_target {
            target_planned = true;
        }
        if is_target || next != content {
            planned_order.push(disk.clone());
            planned.insert(disk.clone(), PlannedRewrite { key, is_target });
        }
    }

    // 5. Rename attachments when `renameAttachmentsWithNote` is on.
    //    Run BEFORE the vault reindex so the old note's embeds_by references
    //    are still present in the asset index. Updates index paths; the lane
    //    below re-registers references against the renamed note.
    rename_attachments_for_note(state, settings, &old_abs, &new_abs)?;

    // 6. Retire the old key(s), then hand every rewritten note to the lane:
    //    it owns the per-path locks, atomic writes, self-write markers and the
    //    batched vault/search/VaultDb/body-cache tail.
    let session = state.session()?;
    session.invalidate_cached_note(&old_path_str);
    session.invalidate_cached_note(&old_rel);
    {
        let mut vault = session.vault.write();
        vault.remove_note(&old_path_str);
        vault.remove_note(&old_rel);
        if target_planned {
            vault.replace_path(&old_rel, &preferred_key);
        }
    }
    index_remove(state, &old_path_str);
    index_remove(state, &old_rel);

    let mut updated_files: Vec<String> = Vec::new();
    if !planned_order.is_empty() {
        let requests: Vec<BatchCommitRequest> = planned_order
            .iter()
            .map(|abs| BatchCommitRequest::new(abs.clone()))
            .collect();
        let st = WriteState::from_session(&session);
        let mut changed_keys: Vec<String> = Vec::new();
        let items = st.commit_batch(
            requests,
            BatchCommitOptions::default(),
            |request, existing| {
                let Some(plan) = planned.get(&request.abs) else {
                    return Ok(PrepareOutcome::Skip);
                };
                let Some(existing) = existing else {
                    return Ok(PrepareOutcome::Skip);
                };
                let Ok(content) = std::str::from_utf8(existing) else {
                    return Ok(PrepareOutcome::Skip);
                };
                let next = rewrite_markdown_links(&rewrite_wikilinks(content, &rename), &rename);
                if next != content {
                    changed_keys.push(plan.key.clone());
                }
                if plan.is_target || next != content {
                    Ok(PrepareOutcome::Apply(next))
                } else {
                    Ok(PrepareOutcome::Skip)
                }
            },
        )?;
        updated_files = changed_keys;
        // The lane indexes under canonical vault-relative paths. A vault that
        // keys notes by absolute path keeps its existing key: move the
        // committed entry back so its metadata (and search doc) stay reachable.
        for (abs, item) in planned_order.into_iter().zip(items) {
            let BatchCommitItem::Applied(outcome) = item else {
                continue;
            };
            let Some(plan) = planned.get(&abs) else {
                continue;
            };
            if plan.key == outcome.relative_path {
                continue;
            }
            {
                let mut vault = session.vault.write();
                vault.remove_note(&outcome.relative_path);
                vault.add_note(&plan.key, &outcome.content);
            }
            index_remove(state, &outcome.relative_path);
            index_upsert(state, &plan.key, &outcome.content);
        }
    }

    Ok(RenameNoteResult {
        path: preferred_key,
        name: new_stem,
        updated_files,
    })
}

#[path = "rename_tests.rs"]
#[cfg(test)]
mod tests;
