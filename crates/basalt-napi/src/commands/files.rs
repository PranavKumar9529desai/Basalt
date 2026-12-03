//! Read/write choke point for markdown files.  This is the WRITE CHOKE POINT
//! for editor autosaves (see `common` module header for the full contract).
//!
//! Heavy mutations (create, rename, delete, move, assets) live in sibling
//! modules: `notes`, `folders`, `assets`.

use std::path::Path;

use serde::Serialize;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{
    canonical_vault_path, ensure_inside_vault, index_upsert, register_self_write,
    register_self_writes, relative_vault_path, resolve_md_path, resolve_vault_path,
    rollback_self_write,
};
use basalt_vault::linter::{lint_note, LintOptions};

/// Result of duplicating a vault file (`<stem> copy[.<ext>]` or `copy N`).
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct DuplicateFileResult {
    /// Vault-relative path of the duplicated file.
    pub path: String,
    /// Filename of the duplicated file.
    pub name: String,
}

fn split_stem_and_suffix(file_name: &str) -> (&str, &str) {
    let suffix = basalt_types::path_utils::leaf_suffix(file_name);
    if !suffix.is_empty() {
        return (&file_name[..file_name.len() - suffix.len()], suffix);
    }
    if let Some(dot) = file_name.rfind('.') {
        if dot > 0 {
            return (&file_name[..dot], &file_name[dot..]);
        }
    }
    (file_name, "")
}

/// Duplicate any vault file (Markdown, Canvas, `.base`, PDF, images, etc.) in the
/// same folder with collision-safe `<stem> copy[.<ext>]` / `copy N` naming.
pub fn duplicate_file(path: String, state: &AppState) -> AppResult<DuplicateFileResult> {
    let vault_root = canonical_vault_path(state)?;
    let src_abs = resolve_vault_path(&path, state)?;
    if !src_abs.exists() {
        return Err(AppError::Io(format!(
            "failed to resolve path: {}",
            std::io::Error::from(std::io::ErrorKind::NotFound)
        )));
    }
    if src_abs.is_dir() {
        return Err(AppError::Validation(
            "cannot duplicate a folder".to_string(),
        ));
    }

    let parent = src_abs
        .parent()
        .ok_or_else(|| AppError::Validation("invalid parent directory".to_string()))?;
    let file_name = src_abs
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| AppError::Validation("invalid file name".to_string()))?;
    let (stem, suffix) = split_stem_and_suffix(file_name);

    let mut candidate_name = format!("{stem} copy{suffix}");
    let mut dst_abs = parent.join(&candidate_name);
    if dst_abs.exists() {
        let mut found = None;
        for index in 2u32..=9999 {
            let next_name = format!("{stem} copy {index}{suffix}");
            let next_abs = parent.join(&next_name);
            if !next_abs.exists() {
                found = Some((next_name, next_abs));
                break;
            }
        }
        let (next_name, next_abs) = found.ok_or_else(|| {
            AppError::Other(format!("too many copies of '{file_name}'"))
        })?;
        candidate_name = next_name;
        dst_abs = next_abs;
    }

    ensure_inside_vault(&dst_abs, &vault_root)?;
    let src_rel = relative_vault_path(&src_abs, &vault_root)?;

    // 1. Self-write marker BEFORE disk copy so watcher stays silent.
    register_self_write(state, &dst_abs);
    if let Err(error) = std::fs::copy(&src_abs, &dst_abs) {
        rollback_self_write(state, &dst_abs);
        return Err(AppError::Io(format!("failed to duplicate file: {error}")));
    }

    let dst_abs = basalt_types::path_utils::canonicalize(&dst_abs)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?;
    let dst_rel = relative_vault_path(&dst_abs, &vault_root)?;

    // 2. Update in-memory vault cache + search index + VaultDb.
    let session = state.session()?;
    let note_content = if basalt_types::is_note_path(&dst_abs) {
        std::fs::read_to_string(&dst_abs).ok().filter(|content| {
            basalt_types::sniff_content(content.as_bytes()) == basalt_types::ContentKind::Text
        })
    } else {
        None
    };

    if let Some(content) = note_content {
        let saved_meta = {
            let mut vault = session.vault.write();
            vault.add_note(&dst_rel, &content);
            let (mtime, ctime) = basalt_vault::tree::path_timestamps(&dst_abs);
            vault.set_timestamps(&dst_rel, mtime, ctime);
            vault.metadata(&dst_rel).cloned()
        };
        index_upsert(state, &dst_rel, &content);
        if let Some(meta) = saved_meta {
            state.sync_note_to_db(&dst_rel, &dst_abs, &meta);
        }
    } else if let Some(info) = basalt_vault::build_asset_info(&dst_abs, &vault_root) {
        session.vault.write().upsert_asset(info);
    }

    if let Some(db) = state.current_workspace_db() {
        if let Err(error) = db.insert_duplicate_in_folder_base(&src_rel, &dst_rel) {
            tracing::warn!(
                src = %src_rel,
                dst = %dst_rel,
                %error,
                "failed to update folder_base manual_order for duplicated file"
            );
        }
    }

    Ok(DuplicateFileResult {
        path: dst_rel,
        name: candidate_name,
    })
}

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

    #[test]
    fn duplicate_file_copies_any_file_with_collision_safe_names_and_updates_indexes() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/alpha.md"), "# Alpha").unwrap();
        std::fs::write(root.join("docs/board.canvas"), "{}").unwrap();
        std::fs::write(root.join("docs/docs.base"), "views:\n  - name: Grid\n    type: cards\n").unwrap();
        std::fs::write(root.join("docs/report.pdf"), b"%PDF-1.4\n\x00\xff").unwrap();
        std::fs::write(root.join("docs/arch.excalidraw.md"), "# Excalidraw").unwrap();

        {
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.add_note("docs/alpha.md", "# Alpha");
            vault.add_note("docs/board.canvas", "{}");
            vault.add_note("docs/arch.excalidraw.md", "# Excalidraw");
            if let Some(info) = basalt_vault::build_asset_info(&root.join("docs/docs.base"), &root) {
                vault.upsert_asset(info);
            }
            if let Some(info) = basalt_vault::build_asset_info(&root.join("docs/report.pdf"), &root) {
                vault.upsert_asset(info);
            }
        }

        crate::commands::patch_folder_base(
            serde_json::from_value(serde_json::json!({
                "path": "docs",
                "sort": [{ "property": "manual", "direction": "asc" }],
                "manual_order": ["alpha.md", "report.pdf"],
            }))
            .unwrap(),
            &state,
        )
        .unwrap();

        let md1 = duplicate_file("docs/alpha.md".to_string(), &state).expect("dup md 1");
        assert_eq!(md1.path, "docs/alpha copy.md");
        assert_eq!(md1.name, "alpha copy.md");
        assert_eq!(std::fs::read_to_string(root.join(&md1.path)).unwrap(), "# Alpha");

        let md2 = duplicate_file("docs/alpha.md".to_string(), &state).expect("dup md 2");
        assert_eq!(md2.path, "docs/alpha copy 2.md");

        let canvas = duplicate_file("docs/board.canvas".to_string(), &state).expect("dup canvas");
        assert_eq!(canvas.path, "docs/board copy.canvas");

        let base = duplicate_file("docs/docs.base".to_string(), &state).expect("dup base");
        assert_eq!(base.path, "docs/docs copy.base");

        let pdf = duplicate_file("docs/report.pdf".to_string(), &state).expect("dup pdf");
        assert_eq!(pdf.path, "docs/report copy.pdf");
        assert_eq!(std::fs::read(root.join(&pdf.path)).unwrap(), b"%PDF-1.4\n\x00\xff");

        let excalidraw = duplicate_file("docs/arch.excalidraw.md".to_string(), &state).expect("dup excalidraw");
        assert_eq!(excalidraw.path, "docs/arch copy.excalidraw.md");

        let session = state.session().unwrap();
        let vault = session.vault.read();
        assert!(vault.metadata("docs/alpha copy.md").is_some());
        assert!(vault.metadata("docs/board copy.canvas").is_some());
        assert!(vault.asset_index.get("docs/docs copy.base").is_some());
        assert!(vault.asset_index.get("docs/report copy.pdf").is_some());
        drop(vault);

        let folder_state = state
            .current_workspace_db()
            .unwrap()
            .get_folder_base_state("docs")
            .unwrap()
            .unwrap();
        assert_eq!(
            folder_state.manual_order.as_deref(),
            Some(
                [
                    "alpha.md".to_string(),
                    "alpha copy 2.md".to_string(),
                    "alpha copy.md".to_string(),
                    "report.pdf".to_string(),
                    "report copy.pdf".to_string(),
                    "board copy.canvas".to_string(),
                    "docs copy.base".to_string(),
                    "arch copy.excalidraw.md".to_string(),
                ]
                .as_slice()
            )
        );
    }
}
