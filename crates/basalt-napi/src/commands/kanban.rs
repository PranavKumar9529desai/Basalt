//! Kanban board commands (ADR-042 Phase 2): marker-authoritative read/write
//! of obsidian-kanban-format `.md` notes through the `basalt-kanban` crate.

use serde::Serialize;

use basalt_kanban::{
    create_untitled_board, is_kanban_content, parse_kanban, serialize_kanban, KanbanBoard,
};

use super::args::ExpectedRev;
use super::common::{
    canonical_vault_path, first_available_untitled_name, index_upsert, register_self_writes,
    relative_vault_path, resolve_parent_dir, resolve_vault_path, rollback_self_write,
};
use crate::app_state::AppState;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{CommitRequest, IndexPolicy};
use crate::error::{AppError, AppResult};
use basalt_vault::asset_index::compute_md5;

pub(crate) use super::common::atomic_write_file;

/// Parse board text into the structured model without touching disk.
///
/// Used by surfaces that already hold the file text (search preview) so the
/// board is derived by the same parser as the leaf, with no second file read
/// and no second parser.
pub fn parse_kanban_content(content: String) -> AppResult<KanbanBoard> {
    parse_kanban(&content).map_err(|e| AppError::Validation(e.to_string()))
}

#[derive(Serialize, ts_rs::TS)]
pub struct CreateKanbanResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

/// Board model plus the MD5 revision its save CAS compares against.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct ReadKanbanWithRevResult {
    pub board: KanbanBoard,
    pub rev: String,
}

fn parse_board_content(content: &str) -> AppResult<KanbanBoard> {
    if !is_kanban_content(content) {
        return Err(AppError::Validation(
            "not a kanban board (missing the kanban-plugin marker)".to_string(),
        ));
    }
    parse_kanban(content).map_err(|e| {
        AppError::Validation(format!("kanban board did not parse structurally: {e:?}"))
    })
}

/// Read a board file from disk as the structured model. Classification is
/// marker-authoritative: a renamed `.md` board opens here, a plain note is
/// rejected even at a board-looking path.
pub fn read_kanban(path: String, state: &AppState) -> AppResult<KanbanBoard> {
    let abs = resolve_vault_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read kanban board: {e}")))?;
    parse_board_content(&content)
}

/// Read a board together with the MD5 revision of its disk bytes, in one
/// read, so the revision always describes the returned model.
pub fn read_kanban_with_rev(
    path: String,
    state: &AppState,
) -> AppResult<ReadKanbanWithRevResult> {
    let abs = resolve_vault_path(&path, &state)?;
    let bytes = std::fs::read(&abs)
        .map_err(|e| AppError::Io(format!("failed to read kanban board: {e}")))?;
    let rev = compute_md5(&bytes);
    let content = String::from_utf8(bytes)
        .map_err(|e| AppError::Io(format!("failed to read kanban board: {e}")))?;
    Ok(ReadKanbanWithRevResult {
        board: parse_board_content(&content)?,
        rev,
    })
}

/// Serialize the board model and write it atomically to disk under the CAS
/// expectation the caller loaded with, synchronizing vault cache and search
/// index. Never lets a board overwrite a plain note. Returns the MD5
/// revision of the written bytes.
pub fn save_kanban(
    path: String,
    board: KanbanBoard,
    expected: ExpectedRev,
    force: bool,
    state: &AppState,
) -> AppResult<String> {
    let abs = resolve_vault_path(&path, &state)?;
    let session = state.session()?;
    let lock = session.note_write_lock(&abs);
    let st = WriteState::from_session(&session);
    let outcome = st.commit(
        &lock,
        CommitRequest::new(abs, expected, force, IndexPolicy::Note)
            .recovery(crate::commands::recovery::REASON_EDITED)
            .noun("kanban board"),
        |existing| {
            // Shape guard on the lane's single read (same bytes as the CAS).
            let existing_text = existing.and_then(|bytes| std::str::from_utf8(bytes).ok());
            if !existing_text.map(is_kanban_content).unwrap_or(true) {
                return Err(AppError::Validation(
                    "not a kanban board (missing the kanban-plugin marker)".to_string(),
                ));
            }
            Ok(serialize_kanban(&board))
        },
    )?;
    Ok(outcome.rev)
}

/// Create a new untitled board (`Untitled.md`, `Untitled 1.md`, …) under the
/// Create a new untitled `.kanban.md` file with `kanban-plugin: board` frontmatter
/// under the given parent directory, with the canonical three-lane shell.
pub fn create_untitled_kanban(
    parent: Option<String>,
    state: &AppState,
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

#[cfg(test)]
mod tests {
    use super::super::common::tests::temp_vault;
    use super::*;

    fn retitle(board: &mut KanbanBoard, title: &str) {
        if let Some(lane) = board.lanes.first_mut() {
            lane.title = title.to_string();
            lane.heading = format!("## {title}\n");
        }
    }

    #[test]
    fn save_kanban_cas_conflicts_on_external_write_and_never_resurrects() {
        let (root, state) = temp_vault();
        let path = "board.kanban.md";
        let abs = root.join(path);
        let shell = create_untitled_board();
        std::fs::write(&abs, &shell).unwrap();

        let loaded = read_kanban_with_rev(path.to_string(), &state).unwrap();
        assert_eq!(loaded.rev, compute_md5(shell.as_bytes()));

        let mut mine = loaded.board.clone();
        retitle(&mut mine, "Mine");
        let rev1 = save_kanban(
            path.to_string(),
            mine.clone(),
            ExpectedRev::Rev(loaded.rev.clone()),
            false,
            &state,
        )
        .expect("matching CAS save");
        assert_ne!(rev1, loaded.rev);
        assert_eq!(rev1, compute_md5(std::fs::read(&abs).unwrap().as_slice()));

        // External write between load and the next save: stale rev conflicts
        // and the external bytes survive untouched.
        std::fs::write(&abs, &shell).unwrap();
        let err = save_kanban(
            path.to_string(),
            mine.clone(),
            ExpectedRev::Rev(rev1.clone()),
            false,
            &state,
        )
        .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), shell);

        let err = save_kanban(
            path.to_string(),
            mine.clone(),
            ExpectedRev::Absent,
            false,
            &state,
        )
        .expect_err("expected-absent must conflict when file exists");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), shell);

        std::fs::remove_file(&abs).unwrap();
        let err = save_kanban(
            path.to_string(),
            mine.clone(),
            ExpectedRev::Rev(rev1),
            false,
            &state,
        )
        .expect_err("deleted file must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert!(!abs.exists());

        save_kanban(
            path.to_string(),
            mine,
            ExpectedRev::Rev("deadbeef".to_string()),
            true,
            &state,
        )
        .expect("forced save recreates");
        assert!(abs.exists());
    }

    #[test]
    fn save_kanban_through_lane_writes_stamp_and_bumps_and_conflict_is_clean() {
        let (root, state) = temp_vault();
        let path = "lane.kanban.md";
        let abs = root.join(path);
        std::fs::write(&abs, create_untitled_board()).unwrap();
        let session = state.session().unwrap();
        let body_before = session.body_revision();

        let board = read_kanban_with_rev(path.to_string(), &state).unwrap().board;
        save_kanban(path.to_string(), board, ExpectedRev::Blind, false, &state).unwrap();
        assert_eq!(session.body_revision(), body_before + 1);
        let stamps = crate::core::write_choke::resolve_or_open_vault_db(
            &session.vault_db,
            &root,
        )
        .expect("db opens")
        .get_all_stamps()
        .unwrap();
        assert_eq!(
            stamps.get(path),
            basalt_vault::indexer::file_stamp(&abs).as_ref()
        );

        let saved = std::fs::read(&abs).unwrap();
        let err = save_kanban(
            path.to_string(),
            read_kanban(path.to_string(), &state).unwrap(),
            ExpectedRev::Rev("deadbeef".to_string()),
            false,
            &state,
        )
        .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read(&abs).unwrap(), saved);
        assert_eq!(session.body_revision(), body_before + 1);
        assert_eq!(
            crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
                .unwrap()
                .get_all_stamps()
                .unwrap()
                .get(path),
            stamps.get(path)
        );
    }
}
