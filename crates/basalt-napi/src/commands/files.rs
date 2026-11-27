//! Read/write choke point for markdown files.  This is the WRITE CHOKE POINT
//! for editor autosaves (see `common` module header for the full contract).
//!
//! Heavy mutations (create, rename, delete, move, assets) live in sibling
//! modules: `notes`, `folders`, `assets`.

use std::path::Path;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, index_upsert, register_self_write, register_self_writes,
    relative_vault_path, resolve_md_path,
};
use basalt_vault::linter::{lint_note, LintOptions};

/// Read a markdown file from disk synchronously. Fast-path: canonicalizing and
/// reading a markdown file takes <40µs on disk, so avoiding Tokio's spawn_blocking
/// eliminates threadpool queueing and context-switch latency under background load.
pub fn open_note(state: &AppState, args: crate::commands::args::PathArgs) -> AppResult<String> {
    let path = args.path;
    if path.starts_with("view://") {
        return Ok(String::new());
    }
    let session = state.session()?;
    session.unlinked_search.next();
    let vault_root = canonical_vault_path(&state)?;
    let rel_key = match basalt_types::VaultPath::new(&path) {
        Ok(vp) => vp.into_inner(),
        Err(_) => {
            let abs = resolve_md_path(&path, &state)?;
            relative_vault_path(&abs, &vault_root).unwrap_or_else(|_| path.replace('\\', "/"))
        }
    };
    if let Some(cached) = session.get_cached_note(&rel_key) {
        return Ok(cached);
    }

    let abs = resolve_md_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;

    session.cache_note(rel_key, &content);
    Ok(content)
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
pub fn save_note(path: String, content: String, state: &AppState) -> AppResult<String> {
    write_note(&path, &content, &state)
}

/// Overwrite an existing note (or create it at a resolved path).
pub(crate) fn write_note(path: &str, content: &str, state: &AppState) -> AppResult<String> {
    let abs = resolve_md_path(path, state)?;
    write_note_resolved(abs, content, state, Some(super::recovery::REASON_EDITED))
}

/// Restore a recovery version over the note at `path`, creating any missing
/// parent folders first. The restore itself is recorded by the caller.
pub(crate) fn write_recovery_version(
    path: &str,
    content: &str,
    state: &AppState,
) -> AppResult<String> {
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
    write_note_resolved(abs, content, state, None)
}

fn write_note_resolved(
    abs: std::path::PathBuf,
    content: &str,
    state: &AppState,
    recovery_reason: Option<&str>,
) -> AppResult<String> {
    let relative_path = relative_vault_path(&abs, &canonical_vault_path(state)?)?;

    register_self_write(state, &abs);

    let opts = {
        let settings = state.effective_settings();
        let get = |name: &str| settings.get(name).and_then(|v| v.as_bool());
        LintOptions {
            trailing_whitespace: get("lintTrailingWhitespace").unwrap_or(false),
            collapse_blank_lines: get("lintCollapseBlankLines").unwrap_or(false),
            heading_spacing: get("lintHeadingSpacing").unwrap_or(false),
            list_markers: get("lintListMarkers").unwrap_or(false),
            yaml_sort: get("lintYamlSort").unwrap_or(false),
        }
    };
    let written = lint_note(content, &opts);

    // Autosave path: write via a temp file in the same directory and rename.
    // `std::fs::write` truncates in place, so a crash or ENOSPC mid-write
    // would leave the note empty or half-written.
    let write_result = super::common::atomic_write_file(&abs, written.as_ref());
    let session = state.session()?;
    if let Err(error) = write_result {
        session.self_writes.lock().remove(&abs);
        return Err(AppError::Io(format!("failed to write file: {error}")));
    }

    let saved_meta = {
        let mut vault = session.vault.write();
        vault.add_note(&relative_path, &written);
        // Tree payloads carry mtime/ctime (the Modified sort reads them), so a
        // self-write updates them here; the watcher event for this path is
        // suppressed by the self-write marker.
        let (mtime, ctime) = basalt_vault::tree::path_timestamps(&abs);
        vault.set_timestamps(&relative_path, mtime, ctime);
        vault.metadata(&relative_path).cloned()
    };

    index_upsert(state, &relative_path, &written);
    if let Some(meta) = saved_meta {
        state.sync_note_to_db(&relative_path, &abs, &meta);
    }
    if let Some(reason) = recovery_reason {
        if let Some(error) = crate::commands::recovery::capture_recovery_version(
            state,
            &relative_path,
            written.as_ref(),
            reason,
        )
        .err()
        {
            eprintln!("[recovery] failed to capture {relative_path}: {error}");
        }
    }
    session.cache_note(relative_path, written.as_ref());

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

    #[test]
    fn write_note_reads_lint_options_from_in_memory_config() {
        let (_root, state) = crate::commands::common::tests::temp_vault();

        // Default: no save-time edits at all.
        let written = write_note("a.md", "hello \nworld", &state).expect("write note");
        assert_eq!(written, "hello \nworld");

        // Explicit opt-in: 1 trailing space stripped (2+ is a hard break).
        state
            .config
            .write()
            .settings
            .insert("lintTrailingWhitespace".into(), serde_json::json!(true));

        let written = write_note("a.md", "hello \nworld", &state).expect("write note");
        assert_eq!(written, "hello\nworld");
    }
}
