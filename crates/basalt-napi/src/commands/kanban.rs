//! Kanban board commands (ADR-042 Phase 2): marker-authoritative read/write
//! of obsidian-kanban-format `.md` notes through the `basalt-kanban` crate.

use crate::host::State;
use serde::Serialize;

use basalt_kanban::{
    create_untitled_board, is_kanban_content, parse_kanban, serialize_kanban, KanbanBoard,
};

use super::common::{
    canonical_vault_path, first_available_untitled_name, index_upsert, register_self_writes,
    relative_vault_path, resolve_parent_dir, resolve_vault_path, rollback_self_write,
};
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

pub(crate) use super::common::atomic_write_file;

/// Parse board text into the structured model without touching disk.
///
/// Used by surfaces that already hold the file text (search preview) so the
/// board is derived by the same parser as the leaf, with no second file read
/// and no second parser.
pub fn parse_kanban_content(content: String) -> AppResult<KanbanBoard> {
    parse_kanban(&content).map_err(|e| AppError::Validation(e.to_string()))
}

#[derive(Serialize)]
pub struct CreateKanbanResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

/// Read a board file from disk as the structured model. Classification is
/// marker-authoritative: a renamed `.md` board opens here, a plain note is
/// rejected even at a board-looking path.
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
        rollback_self_write(&state, &abs);
        return Err(AppError::Io(format!("failed to write kanban board: {e}")));
    }

    let session = state.session()?;
    let meta = {
        let mut vault = session.vault.write();
        vault.add_note(&relative_path, &content);
        vault.metadata(&relative_path).cloned()
    };
    index_upsert(&state, &relative_path, &content);
    if let Some(m) = meta {
        state.sync_note_to_db(&relative_path, &abs, &m);
    }
    if let Some(error) = crate::commands::recovery::capture_recovery_version(
        &state,
        &relative_path,
        &content,
        crate::commands::recovery::REASON_EDITED,
    )
    .err()
    {
        eprintln!("[recovery] failed to capture {relative_path}: {error}");
    }
    Ok(())
}

/// Create a new untitled board (`Untitled.md`, `Untitled 1.md`, …) under the
/// Create a new untitled `.kanban.md` file with `kanban-plugin: board` frontmatter
/// under the given parent directory, with the canonical three-lane shell.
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
        rollback_self_write(&state, &file_path);
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    let abs_path = basalt_types::path_utils::canonicalize(&file_path)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?;
    let relative_path = relative_vault_path(&abs_path, &vault_root)?;

    let session = state.session()?;
    session.vault.write().add_note(&relative_path, &content);
    index_upsert(&state, &relative_path, &content);
    if let Some(error) = crate::commands::recovery::capture_recovery_version(
        &state,
        &relative_path,
        &content,
        crate::commands::recovery::REASON_EDITED,
    )
    .err()
    {
        eprintln!("[recovery] failed to capture {relative_path}: {error}");
    }

    Ok(CreateKanbanResult {
        path: relative_path,
        name,
    })
}
