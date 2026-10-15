//! Kanban board commands (ADR-042 Phase 2): marker-authoritative read/write
//! of obsidian-kanban-format `.md` notes through the `basalt-kanban` crate.

use std::path::Path;

use serde::Serialize;
use tauri::State;

use basalt_kanban::{
    create_untitled_board, is_kanban_content, parse_kanban, serialize_kanban, KanbanBoard,
};

use super::common::{
    canonical_vault_path, first_available_untitled_name, index_upsert, register_self_writes,
    relative_vault_path, resolve_parent_dir, resolve_vault_path,
};
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use std::fs;
use std::io::Write;
use tempfile::NamedTempFile;

/// Atomically write content to disk via a temporary file in the same directory,
/// preventing file corruption or partial writes.
pub(crate) fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        fs::create_dir_all(parent)?;
    }

    let mut temp = NamedTempFile::new_in(parent)?;
    temp.write_all(content.as_bytes())?;
    temp.flush()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

#[derive(Serialize)]
pub struct CreateKanbanResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

/// Leaf-kind resolution for the leaf router (ADR-044). The indexed
/// materialization in `FileMetadata::leaf_kind` is the primary source of
/// truth; only a file created after the last index pass falls back to a live
/// content read via `basalt_vault::classify_leaf`. Any error (unreadable,
/// vanished) soft-fails to `"markdown"`.
#[tauri::command]
pub fn resolve_note_kind(path: String, state: State<AppState>) -> String {
    let Ok(abs) = resolve_vault_path(&path, &state) else {
        return "markdown".to_string();
    };
    let Ok(vault_root) = canonical_vault_path(&state) else {
        return "markdown".to_string();
    };
    let Ok(relative_path) = relative_vault_path(&abs, &vault_root) else {
        return "markdown".to_string();
    };
    let indexed = state
        .vault
        .read()
        .ok()
        .and_then(|v| v.metadata(&relative_path).and_then(|m| m.leaf_kind.clone()));
    if let Some(kind) = indexed {
        return kind.as_str().to_string();
    }
    let Ok(content) = std::fs::read_to_string(&abs) else {
        return "markdown".to_string();
    };
    basalt_vault::classify_leaf(Path::new(&abs), Some(&content))
        .as_str()
        .to_string()
}

/// Read a board file from disk as the structured model. Classification is
/// marker-authoritative: a renamed `.md` board opens here, a plain note is
/// rejected even at a board-looking path.
#[tauri::command]
pub fn read_kanban(path: String, state: State<AppState>) -> AppResult<KanbanBoard> {
    let abs = resolve_vault_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read kanban board: {e}")))?;
    if !is_kanban_content(&content) {
        return Err(AppError::Validation(
            "not a kanban board (missing the kanban-plugin marker)".to_string(),
        ));
    }
    parse_kanban(&content).map_err(|e| {
        AppError::Validation(format!("kanban board did not parse structurally: {e:?}"))
    })
}

/// Serialize the board model and write it atomically to disk, synchronizing
/// vault cache and search index. Never lets a board overwrite a plain note.
#[tauri::command]
pub fn save_kanban(path: String, board: KanbanBoard, state: State<AppState>) -> AppResult<()> {
    let abs = resolve_vault_path(&path, &state)?;
    let relative_path = relative_vault_path(&abs, &canonical_vault_path(&state)?)?;

    let existing = std::fs::read_to_string(&abs).ok();
    let allowed = existing.as_deref().map(is_kanban_content).unwrap_or(true);
    if !allowed {
        return Err(AppError::Validation(
            "not a kanban board (missing the kanban-plugin marker)".to_string(),
        ));
    }

    let content = serialize_kanban(&board);

    register_self_writes(&state, std::slice::from_ref(&abs));
    if let Err(e) = atomic_write_file(&abs, &content) {
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&abs);
        }
        return Err(AppError::Io(format!("failed to write kanban board: {e}")));
    }

    let meta = {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.add_note(&relative_path, &content);
        vault.metadata(&relative_path).cloned()
    };
    index_upsert(&state, &relative_path, &content);
    if let Some(m) = meta {
        state.sync_note_to_db(&relative_path, &abs, &m);
    }
    Ok(())
}

/// Create a new untitled board (`Untitled.md`, `Untitled 1.md`, …) under the
/// Create a new untitled `.kanban.md` file with `kanban-plugin: board` frontmatter
/// under the given parent directory, with the canonical three-lane shell.
#[tauri::command]
pub fn create_untitled_kanban(
    parent: Option<String>,
    state: State<AppState>,
) -> AppResult<CreateKanbanResult> {
    let vault_root = canonical_vault_path(&state)?;

    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;

    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(dir.join(format!("{name}.kanban.md")).exists())
    })?;

    let file_path = parent_dir.join(format!("{name}.kanban.md"));

    if !parent_dir.exists() {
        std::fs::create_dir_all(&parent_dir)
            .map_err(|e| AppError::Io(format!("failed to create directory: {e}")))?;
    }

    let content = create_untitled_board();

    register_self_writes(&state, std::slice::from_ref(&file_path));
    if let Err(e) = atomic_write_file(&file_path, &content) {
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&file_path);
        }
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    let abs_path = basalt_types::path_utils::canonicalize(&file_path)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?;
    let relative_path = relative_vault_path(&abs_path, &vault_root)?;

    {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.add_note(&relative_path, &content);
    }
    index_upsert(&state, &relative_path, &content);

    Ok(CreateKanbanResult {
        path: relative_path,
        name,
    })
}
