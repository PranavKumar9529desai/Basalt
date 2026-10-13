//! Read/write choke point for markdown files.  This is the WRITE CHOKE POINT
//! for editor autosaves (see `common` module header for the full contract).
//!
//! Heavy mutations (create, rename, delete, move, assets) live in sibling
//! modules: `notes`, `folders`, `assets`.

use tauri::State;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::{canonical_md_path, index_upsert};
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
    let abs = canonical_md_path(&path)?;

    // Register BEFORE the write so the watcher can never observe the file
    // in a written-but-unregistered state.
    if let Ok(mut guard) = state.self_writes.lock() {
        guard.insert(abs.clone());
    }

    // Lint the document before it reaches disk: the text committed to disk is
    // the source of truth for the index, VaultDb rows and anything else that
    // reads the file. The returned value is what was written (equal to input
    // when no rule fired), so callers can diff it against the document they
    // sent and transparently apply the correction in the editor.
    let config = crate::config::load_config(&app);
    let get = |name: &str| config.settings.get(name).and_then(|v| v.as_bool());
    let opts = LintOptions {
        trailing_whitespace: get("lintTrailingWhitespace").unwrap_or(true),
        collapse_blank_lines: get("lintCollapseBlankLines").unwrap_or(true),
        heading_spacing: get("lintHeadingSpacing").unwrap_or(true),
        list_markers: get("lintListMarkers").unwrap_or(false),
        yaml_sort: get("lintYamlSort").unwrap_or(false),
    };
    let written = lint_note(&content, &opts);

    if let Err(e) = std::fs::write(&abs, written.as_ref().as_bytes()) {
        // Roll the marker back so a failed save doesn't swallow the next
        // genuine external event for this file.
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&abs);
        }
        return Err(AppError::Io(format!("failed to write file: {e}")));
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

    // Commit policy is owned by the search layer.
    if let Some(path_str) = abs.to_str() {
        index_upsert(&state, path_str, &written);

        // Incremental atomic row write to VaultDb (<0.2ms, single row write)
        if let Some(meta) = saved_meta {
            let db_opt = {
                let cached = state.vault_db.read().ok().and_then(|g| g.clone());
                if cached.is_some() {
                    cached
                } else if let (Some(app_handle), Some(vault_path)) = (
                    state.app_handle.read().ok().and_then(|g| g.clone()),
                    state.vault_path.read().ok().and_then(|g| g.clone()),
                ) {
                    let redb_file = crate::cache::db_path(&app_handle, &vault_path);
                    if let Ok(db) = basalt_vault::VaultDb::open_or_create(&redb_file) {
                        if let Ok(mut g) = state.vault_db.write() {
                            *g = Some(db.clone());
                        }
                        Some(db)
                    } else {
                        None
                    }
                } else {
                    None
                }
            };
            if let Some(db) = db_opt {
                let mtime = basalt_types::mtime_secs(&abs).unwrap_or(0);
                if let Err(e) = db.upsert_note(path_str, mtime, &meta) {
                    eprintln!("[vault-db] incremental note save failed: {e}");
                }
            }
        }
    }

    Ok(written.into_owned())
}
