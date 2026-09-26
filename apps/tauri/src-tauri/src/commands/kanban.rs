//! Kanban board commands (ADR-050 Phase 2): marker-authoritative read/write
//! of obsidian-kanban-format `.md` notes through the `basalt-kanban` crate.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use basalt_kanban::{
    create_untitled_board, is_kanban_content, parse_kanban, serialize_kanban, KanbanBoard,
};

use super::common::{
    index_upsert, register_self_writes, resolve_parent_dir, resolve_vault_path, write_markdown_note,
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
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

/// Leaf-kind resolution for the leaf router (ADR-052). The indexed
/// materialization in `FileMetadata::leaf_kind` is the primary source of
/// truth; only a file created after the last index pass falls back to a live
/// content read via `basalt_vault::classify_leaf`. Any error (unreadable,
/// vanished) soft-fails to `"markdown"`.
#[tauri::command]
pub fn resolve_note_kind(path: String, state: State<AppState>) -> String {
    let Ok(abs) = resolve_vault_path(&path, &state) else {
        return "markdown".to_string();
    };
    let indexed = state.vault.read().ok().and_then(|v| {
        v.metadata(abs.to_str().unwrap_or_default())
            .and_then(|m| m.leaf_kind.clone())
    });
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

    let abs_str = abs.to_string_lossy().to_string();
    {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.add_note(&abs_str, &content);
    }
    index_upsert(&state, &abs_str, &content);

    Ok(())
}

/// Create a new untitled board (`Untitled.md`, `Untitled 1.md`, …) under the
/// given parent directory, with the canonical three-lane shell.
#[tauri::command]
pub fn create_untitled_kanban(
    parent: Option<String>,
    state: State<AppState>,
) -> AppResult<CreateKanbanResult> {
    let vault_path_str = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    let vault_root = PathBuf::from(&vault_path_str)
        .canonicalize()
        .map_err(AppError::InvalidVaultPath)?;

    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;

    for i in 0u32..=99 {
        let name = if i == 0 {
            "Untitled".to_string()
        } else {
            format!("Untitled {i}")
        };

        let file_path = parent_dir.join(format!("{name}.md"));
        if file_path.exists() {
            continue;
        }

        let (abs_path, clean_name) =
            write_markdown_note(&state, &parent_dir, &name, &create_untitled_board())?;
        return Ok(CreateKanbanResult {
            path: abs_path.to_string_lossy().to_string(),
            name: clean_name,
        });
    }

    Err(AppError::Other(
        "too many untitled boards (Untitled through Untitled 99 all exist)".to_string(),
    ))
}
