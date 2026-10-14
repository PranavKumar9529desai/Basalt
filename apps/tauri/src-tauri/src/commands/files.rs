//! Read/write choke point for markdown files.  This is the WRITE CHOKE POINT
//! for editor autosaves (see `common` module header for the full contract).
//!
//! Heavy mutations (create, rename, delete, move, assets) live in sibling
//! modules: `notes`, `folders`, `assets`.

use std::path::Path;
use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{canonical_md_path, index_upsert, register_self_writes};
use basalt_vault::linter::{lint_note, LintOptions};

/// Resolve a vault-relative path to its canonical absolute form (the
/// frontend can't — it only holds the vault root inside React context).
#[tauri::command]
pub fn resolve_path(path: String, state: State<AppState>) -> AppResult<String> {
    let abs = super::common::resolve_vault_path(&path, &state)?;
    Ok(abs.to_string_lossy().into_owned())
}
/// Read a markdown file from disk synchronously. Fast-path: canonicalizing and
/// reading a markdown file takes <40µs on disk, so avoiding Tokio's spawn_blocking
/// eliminates threadpool queueing and context-switch latency under background load.
#[tauri::command]
pub fn open_note(path: String) -> AppResult<String> {
    let abs = canonical_md_path(&path)
        .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?;
    std::fs::read_to_string(abs).map_err(|e| AppError::Io(format!("failed to read file: {e}")))
}

/// Write content to a markdown file and re-index it in the vault.
/// Save a markdown file — the WRITE CHOKE POINT for editor autosaves
/// (ADR-011 follow-up: single source of truth for file changes).
///
/// Contract:
///   - Registers the path as a SELF-WRITE before touching disk, so the OS
///     watcher consumes the marker and stays silent: no duplicate events,
///     no search reindex churn from the watcher path.
///   - Updates the vault cache and search index directly (the index update
///     is in-memory; commit policy is owned by the search layer).
///   - Emits NOTHING: the frontend initiated this write and already knows.
///     `vault://file-changed` therefore means "changed by something OTHER
///     than the app" — the contract graph view and plugins will rely on.
#[tauri::command]
pub fn save_note(
    app: tauri::AppHandle,
    path: String,
    content: String,
    state: State<AppState>,
) -> AppResult<String> {
    write_note(&app, &path, &content, &state, false)
}

pub(crate) fn write_note(
    app: &tauri::AppHandle,
    path: &str,
    content: &str,
    state: &AppState,
    create_new: bool,
) -> AppResult<String> {
    let abs = if create_new {
        let abs = super::common::resolve_vault_path(path, state)?;
        if abs
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref()
            != Some("md")
        {
            return Err(AppError::Validation(
                "only markdown files can be restored".to_string(),
            ));
        }
        let vault_root = super::common::canonical_vault_path(state)?;
        super::common::ensure_inside_vault(&abs, &vault_root)?;
        let created_parents = missing_restore_parents(&abs, &vault_root)?;
        if !created_parents.is_empty() {
            register_self_writes(state, &created_parents);
            for parent in &created_parents {
                std::fs::create_dir_all(parent).map_err(|error| {
                    AppError::Io(format!("failed to create recovery folder: {error}"))
                })?;
            }
        }
        abs
    } else {
        canonical_md_path(path)?
    };

    if let Ok(mut guard) = state.self_writes.lock() {
        guard.insert(abs.clone());
    }

    let config = crate::config::load_config(app);
    let get = |name: &str| config.settings.get(name).and_then(|v| v.as_bool());
    let opts = LintOptions {
        trailing_whitespace: get("lintTrailingWhitespace").unwrap_or(true),
        collapse_blank_lines: get("lintCollapseBlankLines").unwrap_or(true),
        heading_spacing: get("lintHeadingSpacing").unwrap_or(true),
        list_markers: get("lintListMarkers").unwrap_or(false),
        yaml_sort: get("lintYamlSort").unwrap_or(false),
    };
    let written = lint_note(content, &opts);

    let write_result = if create_new {
        use std::io::Write;
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&abs)
        {
            Ok(mut file) => file
                .write_all(written.as_ref().as_bytes())
                .map_err(|error| {
                    let _ = std::fs::remove_file(&abs);
                    error
                }),
            Err(error) => Err(error),
        }
    } else {
        std::fs::write(&abs, written.as_ref().as_bytes())
    };
    if let Err(error) = write_result {
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&abs);
        }
        return Err(AppError::Io(format!("failed to write file: {error}")));
    }

    let mut vault = state
        .vault
        .write()
        .map_err(|_| AppError::LockPoisoned("vault"))?;
    let saved_meta = if let Some(path_str) = abs.to_str() {
        vault.add_note(path_str, &written);
        vault.metadata(path_str).cloned()
    } else {
        None
    };
    drop(vault);

    if let Some(path_str) = abs.to_str() {
        index_upsert(state, path_str, &written);
        if let Some(meta) = saved_meta {
            state.sync_note_to_db(path_str, &abs, &meta);
        }
    }

    Ok(written.into_owned())
}
fn missing_restore_parents(file: &Path, vault_root: &Path) -> AppResult<Vec<std::path::PathBuf>> {
    let parent = file
        .parent()
        .ok_or_else(|| AppError::Validation("restored note has no parent directory".to_string()))?;
    let mut existing = parent;
    while !existing.exists() {
        existing = existing.parent().ok_or_else(|| {
            AppError::Validation("restored note parent is outside the vault".to_string())
        })?;
    }
    let existing =
        basalt_types::path_utils::canonicalize(existing).map_err(AppError::InvalidVaultPath)?;
    super::common::ensure_inside_vault(&existing, vault_root)?;

    let mut to_create = Vec::new();
    let mut curr = parent;
    while curr != existing {
        to_create.push(curr.to_path_buf());
        curr = curr.parent().ok_or_else(|| {
            AppError::Validation("restored note parent is outside the vault".to_string())
        })?;
    }
    to_create.reverse();
    Ok(to_create)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_restore_parents_identifies_uncreated_folders_inside_the_vault() {
        let vault = tempfile::tempdir().expect("tempdir");
        let file = vault.path().join("nested/folder/note.md");

        let missing = missing_restore_parents(&file, vault.path()).expect("find missing parents");

        assert_eq!(
            missing,
            vec![
                vault.path().join("nested"),
                vault.path().join("nested/folder")
            ]
        );
    }
}
