use std::path::{Path, PathBuf};

use serde::Serialize;

use super::args::ExpectedRev;
use super::common::{
    canonical_vault_path, cas_check, first_available_untitled_name, index_upsert,
    read_disk_rev, register_self_writes, relative_vault_path, resolve_parent_dir,
    resolve_vault_path, rollback_self_write,
};
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use basalt_canvas::CanvasDocument;
use basalt_vault::asset_index::compute_md5;

#[derive(Serialize, ts_rs::TS)]
pub struct CreateCanvasResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    pub name: String,
}

fn resolve_canvas_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    if Path::new(path).is_absolute() {
        return Err(AppError::Validation(
            "path must be vault-relative".to_string(),
        ));
    }
    if Path::new(path).extension().and_then(|e| e.to_str()) != Some("canvas") {
        return Err(AppError::Validation(
            "only .canvas files are supported".to_string(),
        ));
    }
    resolve_vault_path(path, state)
}

/// Read a .canvas file from disk.
pub fn open_canvas(path: String, state: &AppState) -> AppResult<String> {
    let abs = resolve_canvas_path(&path, &state)?;
    std::fs::read_to_string(abs).map_err(|e| AppError::Io(format!("failed to read file: {e}")))
}

/// Read a .canvas file together with the MD5 revision its save CAS compares
/// against (`save_canvas`'s `expected_rev`).
pub fn open_canvas_with_rev(
    path: String,
    state: &AppState,
) -> AppResult<super::files::OpenNoteResult> {
    let abs = resolve_canvas_path(&path, &state)?;
    let bytes = std::fs::read(&abs).map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    let content = String::from_utf8(bytes.clone())
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    Ok(super::files::OpenNoteResult {
        rev: compute_md5(&bytes),
        content,
    })
}

/// Resolve which canvas card owns a flattened search line.
///
/// The search index stores `extract_text_with_anchors`'s lines in order, and a
/// hit's 1-based `lineNumber` (same convention as `tab.line`) indexes that list,
/// so this maps a hit to the card a surface must reveal. Takes the document text
/// the caller already read — no second disk read. `None` for edge labels (no
/// card), out-of-range lines, and a zero line.
pub fn canvas_anchor(content: String, line: usize) -> Option<String> {
    let index = line.checked_sub(1)?;
    basalt_canvas::extract_text_with_anchors(&content)
        .get(index)
        .and_then(|anchor| anchor.node_id.as_deref().map(str::to_string))
}

/// Write validated canvas JSON to disk under the CAS expectation the caller
/// loaded with, returning the MD5 revision of the written bytes.
pub fn save_canvas(
    path: String,
    content: String,
    expected: ExpectedRev,
    force: bool,
    state: &AppState,
) -> AppResult<String> {
    let doc: CanvasDocument =
        serde_json::from_str(&content).map_err(|e| AppError::Validation(e.to_string()))?;
    basalt_canvas::validate(&doc).map_err(|e| AppError::Validation(e.to_string()))?;
    let abs = resolve_canvas_path(&path, &state)?;
    let vault_root = canonical_vault_path(&state)?;
    let relative_path = relative_vault_path(&abs, &vault_root)?;
    let session = state.session()?;
    let lock = session.note_write_lock(&abs);
    let _guard = lock.lock();
    cas_check(read_disk_rev(&abs)?, &expected, force, &relative_path)?;

    // 1. Self-write marker BEFORE disk (ADR-063).
    register_self_writes(&state, std::slice::from_ref(&abs));
    // 2. Disk write; roll back the marker on failure.
    if let Err(e) = std::fs::write(&abs, &content) {
        rollback_self_write(&state, &abs);
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    // 3. Vault cache + search index + VaultDb follow the write.
    let saved_meta = {
        let mut vault = session.vault.write();
        vault.add_note(&relative_path, &content);
        vault.metadata(&relative_path).cloned()
    };
    index_upsert(&state, &relative_path, &content);
    if let Some(meta) = saved_meta {
        state.sync_note_to_db(&relative_path, &abs, &meta);
    }
    if let Err(error) = crate::commands::recovery::capture_recovery_version(
        state,
        &relative_path,
        &content,
        crate::commands::recovery::REASON_EDITED,
    ) {
        eprintln!("[recovery] failed to capture {relative_path}: {error}");
    }
    Ok(compute_md5(content.as_bytes()))
}

/// Create a new untitled .canvas file under the given parent directory.
pub fn create_untitled_canvas(
    parent: Option<String>,
    state: &AppState,
) -> AppResult<CreateCanvasResult> {
    let vault_root = canonical_vault_path(&state)?;
    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;

    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(dir.join(format!("{name}.canvas")).exists())
    })?;

    let file_path = parent_dir.join(format!("{name}.canvas"));

    if !parent_dir.exists() {
        std::fs::create_dir_all(&parent_dir)
            .map_err(|e| AppError::Io(format!("failed to create directory: {e}")))?;
    }

    let content = "{}".to_string();

    register_self_writes(&state, std::slice::from_ref(&file_path));
    if let Err(e) = std::fs::write(&file_path, &content) {
        rollback_self_write(&state, &file_path);
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    let abs_path = basalt_types::path_utils::canonicalize(&file_path)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?;
    let relative_path = relative_vault_path(&abs_path, &vault_root)?;

    let session = state.session()?;
    let saved_meta = {
        let mut vault = session.vault.write();
        vault.add_note(&relative_path, &content);
        vault.metadata(&relative_path).cloned()
    };
    index_upsert(&state, &relative_path, &content);
    if let Some(meta) = saved_meta {
        state.sync_note_to_db(&relative_path, &abs_path, &meta);
    }

    Ok(CreateCanvasResult {
        path: relative_path,
        name,
    })
}

#[cfg(test)]
mod tests {
    use super::super::common::tests::temp_vault;
    use super::*;

    #[test]
    fn canvas_paths_must_be_vault_relative() {
        let (root, state) = temp_vault();
        assert_eq!(
            resolve_canvas_path("Boards/page.canvas", &state).unwrap(),
            root.join("Boards/page.canvas")
        );
        assert!(resolve_canvas_path("../outside.canvas", &state).is_err());
        assert!(
            resolve_canvas_path(&root.join("outside.canvas").to_string_lossy(), &state).is_err()
        );
    }

    #[test]
    fn save_canvas_captures_recovery_version() {
        let (root, state) = temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        let canvas_path = root.join("board.canvas");
        let body = r#"{"nodes":[],"edges":[]}"#;
        std::fs::write(&canvas_path, "{}").unwrap();

        let rev = save_canvas(
            "board.canvas".to_string(),
            body.to_string(),
            ExpectedRev::Blind,
            false,
            &state,
        )
        .unwrap();
        assert_eq!(rev, compute_md5(body.as_bytes()));

        let db = state.current_workspace_db().unwrap();
        let versions = db.list_recovery_versions("board.canvas").unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(
            db.get_recovery_version("board.canvas", versions[0].timestamp)
                .unwrap()
                .as_deref(),
            Some(body)
        );
    }

    #[test]
    fn save_canvas_cas_conflicts_on_external_write_and_never_resurrects() {
        let (root, state) = temp_vault();
        let canvas_path = root.join("board.canvas");
        let v1 = r#"{"nodes":[],"edges":[]}"#;
        std::fs::write(&canvas_path, v1).unwrap();
        let loaded = open_canvas_with_rev("board.canvas".to_string(), &state).unwrap();
        assert_eq!(loaded.rev, compute_md5(v1.as_bytes()));

        let v2 = "{ \"nodes\": [], \"edges\": [] }";
        let rev2 = save_canvas(
            "board.canvas".to_string(),
            v2.to_string(),
            ExpectedRev::Rev(loaded.rev.clone()),
            false,
            &state,
        )
        .expect("matching CAS save");
        assert_eq!(rev2, compute_md5(v2.as_bytes()));

        // External write between load and the next save: stale rev conflicts
        // and the external bytes survive untouched.
        let external = "{\n  \"nodes\": [],\n  \"edges\": []\n}";
        std::fs::write(&canvas_path, external).unwrap();
        let err = save_canvas(
            "board.canvas".to_string(),
            v1.to_string(),
            ExpectedRev::Rev(rev2.clone()),
            false,
            &state,
        )
        .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&canvas_path).unwrap(), external);

        // Expected-absent against an existing file conflicts too.
        let err = save_canvas(
            "board.canvas".to_string(),
            v1.to_string(),
            ExpectedRev::Absent,
            false,
            &state,
        )
        .expect_err("expected-absent must conflict when file exists");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&canvas_path).unwrap(), external);

        // Deleted file + stale rev conflicts without resurrecting it; force
        // (keep-mine) recreates it.
        std::fs::remove_file(&canvas_path).unwrap();
        let err = save_canvas(
            "board.canvas".to_string(),
            v1.to_string(),
            ExpectedRev::Rev(rev2),
            false,
            &state,
        )
        .expect_err("deleted file must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert!(!canvas_path.exists());

        let forced = save_canvas(
            "board.canvas".to_string(),
            v1.to_string(),
            ExpectedRev::Rev("deadbeef".to_string()),
            true,
            &state,
        )
        .expect("forced save recreates");
        assert_eq!(forced, compute_md5(v1.as_bytes()));
        assert_eq!(std::fs::read_to_string(&canvas_path).unwrap(), v1);
    }
}
