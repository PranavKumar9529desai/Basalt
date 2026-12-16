use std::path::{Path, PathBuf};

use crate::core::write_choke::WriteState;
use serde::Serialize;

use super::args::ExpectedRev;
use super::common::{
    canonical_vault_path, first_available_untitled_name, index_upsert, register_self_writes,
    relative_vault_path, resolve_parent_dir, resolve_vault_path, rollback_self_write,
};
use crate::core::write_lane::{CommitRequest, IndexPolicy};
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use basalt_vault::asset_index::compute_md5;
use basalt_drawing::{
    create_drawing_file, is_drawing_content, parse_drawing_content, serialize_drawing_content,
    DrawingPayload, EMPTY_DRAWING_JSON,
};
use basalt_types::is_drawing_path;

/// Atomically write content to disk via a temporary file in the same directory,
/// preventing file corruption or partial writes.
fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
    super::common::atomic_write_file(path, content)
}

#[derive(Serialize, ts_rs::TS)]
pub struct CreateDrawingResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    pub name: String,
}

/// May a drawing scene be written to `abs`? An existing file must already be a
/// drawing by content; the extension only decides for new files.
fn may_write_drawing(abs: &Path, existing: Option<&str>) -> bool {
    match existing {
        Some(text) => is_drawing_content(text),
        None => is_drawing_path(abs),
    }
}

/// Read a drawing file from disk and return its structured DrawingPayload.
/// Parse drawing content (`.excalidraw.md` plugin shell or raw `.excalidraw`
/// JSON) into a structured payload. Used by the view-mode toggle to rebuild
/// the scene from raw markdown edits without a TS re-parse.
pub fn parse_drawing(content: String) -> DrawingPayload {
    parse_drawing_content(&content)
}

/// Serialize a scene into the Obsidian Excalidraw shell without writing to
/// disk. Used by the view-mode toggle to preview the generated markdown.
pub fn serialize_drawing(data_json: String, existing_markdown: Option<String>) -> String {
    serialize_drawing_content(&data_json, existing_markdown.as_deref())
}

/// Read a drawing file from disk and return its structured DrawingPayload.
/// Classification is marker-authoritative: an `.md` renamed drawing
/// (`carfleet.md`) opens here, while a plain note is rejected even when it
/// wears a drawing-looking extension.
pub fn read_drawing(path: String, state: &AppState) -> AppResult<DrawingPayload> {
    read_drawing_timed(path, state).map(|(payload, _, _)| payload)
}

pub fn read_drawing_timed(path: String, state: &AppState) -> AppResult<(DrawingPayload, u64, u64)> {
    let abs = resolve_vault_path(&path, &state)?;
    let t_io = std::time::Instant::now();
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read drawing: {e}")))?;
    let disk_io_us = t_io.elapsed().as_micros() as u64;
    let t_parse = std::time::Instant::now();
    if !is_drawing_content(&content) {
        return Err(AppError::Validation(
            "not a drawing file (missing the Excalidraw plugin marker)".to_string(),
        ));
    }
    let payload = parse_drawing_content(&content);
    let parse_us = t_parse.elapsed().as_micros() as u64;
    Ok((payload, disk_io_us, parse_us))
}

/// Drawing payload plus the MD5 revision its save CAS compares against.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct ReadDrawingWithRevResult {
    pub payload: DrawingPayload,
    pub rev: String,
}

/// Read a drawing together with the MD5 revision of its disk bytes, in one
/// read, so the revision always describes the returned payload.
pub fn read_drawing_with_rev(
    path: String,
    state: &AppState,
) -> AppResult<ReadDrawingWithRevResult> {
    let abs = resolve_vault_path(&path, &state)?;
    let bytes = std::fs::read(&abs)
        .map_err(|e| AppError::Io(format!("failed to read drawing: {e}")))?;
    let rev = compute_md5(&bytes);
    let content = String::from_utf8(bytes)
        .map_err(|e| AppError::Io(format!("failed to read drawing: {e}")))?;
    if !is_drawing_content(&content) {
        return Err(AppError::Validation(
            "not a drawing file (missing the Excalidraw plugin marker)".to_string(),
        ));
    }
    Ok(ReadDrawingWithRevResult {
        payload: parse_drawing_content(&content),
        rev,
    })
}

/// Write drawing content atomically to disk and synchronize vault cache and search index.
///
/// Runs off the main thread — the drawing autosave fires on a 400ms cadence
/// while drawing, and its file IO + vault-cache + search-index work must
/// never stall the renderer or other IPC.
pub async fn save_drawing(
    path: String,
    data_json: String,
    raw_markdown: Option<String>,
    expected: ExpectedRev,
    force: bool,
    state: &AppState,
) -> AppResult<String> {
    let abs = resolve_vault_path(&path, &state)?;
    let relative_path = relative_vault_path(&abs, &canonical_vault_path(&state)?)?;
    let st = WriteState::from_state(&state)?;
    // The per-path write lock spans the blocking compare-and-write: acquire
    // the handle here, lock inside the blocking task.
    let lock = state.session()?.note_write_lock(&abs);
    tokio::task::spawn_blocking(move || {
        save_drawing_blocking(abs, relative_path, data_json, raw_markdown, expected, force, lock, st)
    })
    .await
    .map_err(|e| AppError::Io(format!("drawing save task failed: {e}")))?
}

fn save_drawing_blocking(
    abs: PathBuf,
    _relative_path: String,
    data_json: String,
    raw_markdown: Option<String>,
    expected: ExpectedRev,
    force: bool,
    lock: std::sync::Arc<parking_lot::Mutex<()>>,
    st: WriteState,
) -> AppResult<String> {
    // The WriteState snapshot was taken before `spawn_blocking`; if the
    // vault switched in between, fail loudly instead of landing the scene
    // in the previous vault's session state. This recheck does not widen
    // the pre-existing snapshot window beyond the blocking queue.
    if st.session_token.is_stale() {
        return Err(AppError::Other(
            "drawing save superseded by vault switch".to_string(),
        ));
    }
    let outcome = st.commit(
        &lock,
        CommitRequest::new(abs.clone(), expected, force, IndexPolicy::Note)
            .recovery(crate::commands::recovery::REASON_EDITED)
            .noun("drawing file"),
        |existing| {
            // Never let a drawing scene overwrite a plain note: the guard
            // reads the lane's existing bytes (extension decides only for
            // new files), so a prose `foo.excalidraw.md` is never clobbered.
            let existing_text = match existing {
                Some(bytes) => Some(
                    std::str::from_utf8(bytes)
                        .map_err(|e| AppError::Io(format!("failed to read drawing file: {e}")))?,
                ),
                None => None,
            };
            if !may_write_drawing(&abs, existing_text) {
                return Err(AppError::Validation(
                    "not a drawing file (missing the Excalidraw plugin marker)".to_string(),
                ));
            }
            Ok(if let Some(raw) = raw_markdown {
                raw
            } else {
                // Obsidian-shell files get a surgical in-place update (only
                // the `## Drawing` block changes); legacy Basalt hybrids are
                // migrated to the shell; missing files are created fresh.
                serialize_drawing_content(&data_json, existing_text)
            })
        },
    )?;
    Ok(outcome.rev)
}
/// Create a new untitled `.excalidraw.md` file under the given parent directory.
pub fn create_untitled_drawing(
    parent: Option<String>,
    state: &AppState,
) -> AppResult<CreateDrawingResult> {
    let vault_root = canonical_vault_path(&state)?;
    let parent_dir = resolve_parent_dir(&vault_root, parent.as_deref())?;

    let name = first_available_untitled_name(&parent_dir, |dir, name| {
        Ok(dir.join(format!("{name}.excalidraw.md")).exists())
    })?;

    let file_path = parent_dir.join(format!("{name}.excalidraw.md"));

    if !parent_dir.exists() {
        std::fs::create_dir_all(&parent_dir)
            .map_err(|e| AppError::Io(format!("failed to create directory: {e}")))?;
    }

    let content = create_drawing_file(EMPTY_DRAWING_JSON);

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

    Ok(CreateDrawingResult {
        path: relative_path,
        name,
    })
}

#[cfg(test)]
mod tests {
    use super::super::common::tests::temp_vault;
    use super::*;

    #[test]
    fn test_save_drawing_blocking_round_trip() {
        let (root, state) = temp_vault();
        let abs = root.join("sketch.excalidraw.md");
        let scene = r##"{"type":"excalidraw","version":2,"source":"basalt","elements":[{"type":"rectangle","id":"r1","x":10,"y":20,"width":100,"height":80,"isDeleted":false}],"appState":{"viewBackgroundColor":"transparent"},"files":{}}"##;

        save_drawing_blocking(
            abs.clone(),
            "sketch.excalidraw.md".to_string(),
            scene.to_string(),
            None,
            ExpectedRev::Blind,
            false,
            state.session().unwrap().note_write_lock(&abs),
            WriteState::from_state(&state).unwrap(),
        )
        .expect("blocking save failed");
        assert!(state
            .session()
            .unwrap()
            .vault
            .read()
            .metadata("sketch.excalidraw.md")
            .is_some());

        let content = std::fs::read_to_string(&abs).expect("saved file missing");
        assert!(is_drawing_content(&content));
        let reparsed = parse_drawing_content(&content);
        assert_eq!(reparsed.data_json.trim(), scene.trim());
        assert_eq!(reparsed.text_elements, Vec::<String>::new());
    }

    #[test]
    fn test_save_drawing_blocking_rejects_plain_note() {
        let (root, state) = temp_vault();
        let abs = root.join("a.md");
        let lock = state.session().unwrap().note_write_lock(&abs);
        let err = save_drawing_blocking(
            abs,
            "a.md".to_string(),
            EMPTY_DRAWING_JSON.to_string(),
            None,
            ExpectedRev::Blind,
            false,
            lock,
            WriteState::from_state(&state).unwrap(),
        )
        .expect_err("plain-note overwrite must be rejected");
        assert!(matches!(err, AppError::Validation(_)));
    }

    #[test]
    fn new_drawing_file_is_decided_by_path() {
        assert!(is_drawing_path(Path::new("test.excalidraw.md")));
        assert!(is_drawing_path(Path::new("test.drawing.md")));
        assert!(is_drawing_path(Path::new("test.excalidraw")));
        assert!(!is_drawing_path(Path::new("test.md")));
        assert!(!is_drawing_path(Path::new("test.canvas")));
    }

    #[test]
    fn existing_prose_excalidraw_md_is_never_overwritten() {
        let prose = "# Meeting notes\n\nNot a drawing.\n";
        assert!(!may_write_drawing(
            Path::new("foo.excalidraw.md"),
            Some(prose)
        ));
    }

    #[test]
    fn existing_marked_drawing_is_writable_under_any_name() {
        let shell = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n";
        assert!(may_write_drawing(Path::new("board.md"), Some(shell)));
        assert!(may_write_drawing(
            Path::new("foo.excalidraw.md"),
            Some(shell)
        ));
    }

    #[test]
    fn new_file_is_decided_by_extension() {
        assert!(may_write_drawing(Path::new("new.excalidraw.md"), None));
        assert!(!may_write_drawing(Path::new("new.md"), None));
    }

    #[test]
    fn save_drawing_blocking_captures_recovery_version() {
        let (root, state) = temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        let abs = root.join("diagram.excalidraw.md");
        save_drawing_blocking(
            abs.clone(),
            "diagram.excalidraw.md".to_string(),
            EMPTY_DRAWING_JSON.to_string(),
            None,
            ExpectedRev::Blind,
            false,
            state.session().unwrap().note_write_lock(&abs),
            WriteState::from_state(&state).unwrap(),
        )
        .unwrap();

        let db = state.current_workspace_db().unwrap();
        let versions = db.list_recovery_versions("diagram.excalidraw.md").unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(
            db.get_recovery_version("diagram.excalidraw.md", versions[0].timestamp)
                .unwrap()
                .as_deref(),
            Some(std::fs::read_to_string(&abs).unwrap().as_str())
        );

        let raw_abs = root.join("sketch.excalidraw");
        save_drawing_blocking(
            raw_abs.clone(),
            "sketch.excalidraw".to_string(),
            EMPTY_DRAWING_JSON.to_string(),
            Some(EMPTY_DRAWING_JSON.to_string()),
            ExpectedRev::Blind,
            false,
            state.session().unwrap().note_write_lock(&raw_abs),
            WriteState::from_state(&state).unwrap(),
        )
        .unwrap();
        let raw_versions = db.list_recovery_versions("sketch.excalidraw").unwrap();
        assert_eq!(raw_versions.len(), 1);
        assert_eq!(
            db.get_recovery_version("sketch.excalidraw", raw_versions[0].timestamp)
                .unwrap()
                .as_deref(),
            Some(EMPTY_DRAWING_JSON)
        );
    }

    #[test]
    fn save_drawing_blocking_cas_conflicts_on_external_write_and_never_resurrects() {
        let (root, state) = temp_vault();
        let abs = root.join("sketch.excalidraw.md");
        let rel = "sketch.excalidraw.md".to_string();
        let write = |drawing: &str, expected: ExpectedRev, force: bool, abs: &std::path::Path| {
            save_drawing_blocking(
                abs.to_path_buf(),
                rel.clone(),
                drawing.to_string(),
                None,
                expected,
                force,
                state.session().unwrap().note_write_lock(abs),
                WriteState::from_state(&state).unwrap(),
            )
        };

        let rev1 = write(EMPTY_DRAWING_JSON, ExpectedRev::Absent, false, &abs)
            .expect("expected-absent creates");
        assert_eq!(rev1, compute_md5(std::fs::read(&abs).unwrap().as_slice()));

        // External write between load and the next save: stale rev conflicts
        // and the external bytes survive untouched.
        let external = std::fs::read(&abs).unwrap();
        let mut external_text = String::from_utf8(external).unwrap();
        external_text.push_str("\n<!-- external -->\n");
        std::fs::write(&abs, &external_text).unwrap();
        let err = write(EMPTY_DRAWING_JSON, ExpectedRev::Rev(rev1.clone()), false, &abs)
            .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), external_text);

        let err = write(EMPTY_DRAWING_JSON, ExpectedRev::Absent, false, &abs)
            .expect_err("expected-absent must conflict when file exists");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), external_text);

        std::fs::remove_file(&abs).unwrap();
        let err = write(EMPTY_DRAWING_JSON, ExpectedRev::Rev(rev1), false, &abs)
            .expect_err("deleted file must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert!(!abs.exists());

        write(EMPTY_DRAWING_JSON, ExpectedRev::Rev("deadbeef".to_string()), true, &abs)
            .expect("forced save recreates");
        assert!(abs.exists());
    }

    #[test]
    fn save_drawing_blocking_through_lane_writes_stamp_and_bumps_and_conflict_is_clean() {
        let (root, state) = temp_vault();
        let abs = root.join("lane.excalidraw.md");
        let rel = "lane.excalidraw.md".to_string();
        let session = state.session().unwrap();
        let body_before = session.body_revision();
        let write = |drawing: &str, expected: ExpectedRev| {
            save_drawing_blocking(
                abs.clone(),
                rel.clone(),
                drawing.to_string(),
                None,
                expected,
                false,
                state.session().unwrap().note_write_lock(&abs),
                WriteState::from_state(&state).unwrap(),
            )
        };

        write(EMPTY_DRAWING_JSON, ExpectedRev::Absent).expect("lane create lands");
        assert_eq!(session.body_revision(), body_before + 1);
        let stamps = crate::core::write_choke::resolve_or_open_vault_db(
            &session.vault_db,
            &root,
        )
        .expect("db opens")
        .get_all_stamps()
        .unwrap();
        assert_eq!(
            stamps.get(&rel),
            basalt_vault::indexer::file_stamp(&abs).as_ref()
        );

        let saved = std::fs::read(&abs).unwrap();
        let err = write(EMPTY_DRAWING_JSON, ExpectedRev::Rev("deadbeef".to_string()))
            .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read(&abs).unwrap(), saved);
        assert_eq!(session.body_revision(), body_before + 1);
        assert_eq!(
            crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
                .unwrap()
                .get_all_stamps()
                .unwrap()
                .get(&rel),
            stamps.get(&rel)
        );
    }
}
