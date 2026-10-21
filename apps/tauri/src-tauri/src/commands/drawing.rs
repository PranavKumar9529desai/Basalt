use std::path::{Path, PathBuf};

use crate::core::write_choke::WriteState;
use serde::Serialize;
use tauri::State;

use super::common::{
    canonical_vault_path, first_available_untitled_name, index_upsert, index_upsert_on,
    register_self_writes, register_self_writes_on, relative_vault_path, resolve_parent_dir,
    resolve_vault_path, rollback_self_write,
};
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use basalt_drawing::{
    create_drawing_file, is_drawing_content, parse_drawing_content, serialize_drawing_content,
    DrawingPayload, EMPTY_DRAWING_JSON,
};
use std::fs;
use std::io::Write;
use tempfile::NamedTempFile;

/// Atomically write content to disk via a temporary file in the same directory,
/// preventing file corruption or partial writes.
fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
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
pub struct CreateDrawingResult {
    /// Vault-relative path of the newly created file.
    pub path: String,
    pub name: String,
}

/// Fast-path extension check. The frontmatter marker ([`is_drawing_content`])
/// is the authoritative classifier — a drawing renamed to `carfleet.md` is
/// still a drawing — so this gate alone is never enough.
fn is_valid_drawing_extension(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    name.ends_with(".excalidraw.md")
        || path.extension().and_then(|e| e.to_str()) == Some("excalidraw")
}

/// May a drawing scene be written to `abs`? An existing file must already be a
/// drawing by content; the extension only decides for new files.
fn may_write_drawing(abs: &Path, existing: Option<&str>) -> bool {
    match existing {
        Some(text) => is_drawing_content(text),
        None => is_valid_drawing_extension(abs),
    }
}

/// Read a drawing file from disk and return its structured DrawingPayload.
/// Parse drawing content (`.excalidraw.md` plugin shell or raw `.excalidraw`
/// JSON) into a structured payload. Used by the view-mode toggle to rebuild
/// the scene from raw markdown edits without a TS re-parse.
#[tauri::command]
pub fn parse_drawing(content: String) -> DrawingPayload {
    parse_drawing_content(&content)
}

/// Serialize a scene into the Obsidian Excalidraw shell without writing to
/// disk. Used by the view-mode toggle to preview the generated markdown.
#[tauri::command]
pub fn serialize_drawing(data_json: String, existing_markdown: Option<String>) -> String {
    serialize_drawing_content(&data_json, existing_markdown.as_deref())
}

/// Read a drawing file from disk and return its structured DrawingPayload.
/// Classification is marker-authoritative: an `.md` renamed drawing
/// (`carfleet.md`) opens here, while a plain note is rejected even when it
/// wears a drawing-looking extension.
#[tauri::command]
pub fn read_drawing(path: String, state: State<AppState>) -> AppResult<DrawingPayload> {
    let abs = resolve_vault_path(&path, &state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read drawing: {e}")))?;
    if !is_drawing_content(&content) {
        return Err(AppError::Validation(
            "not a drawing file (missing the Excalidraw plugin marker)".to_string(),
        ));
    }
    Ok(parse_drawing_content(&content))
}

/// Write drawing content atomically to disk and synchronize vault cache and search index.
///
/// Runs off the main thread — the drawing autosave fires on a 400ms cadence
/// while drawing, and its file IO + vault-cache + search-index work must
/// never stall the renderer or other IPC.
#[tauri::command]
pub async fn save_drawing(
    path: String,
    data_json: String,
    raw_markdown: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let abs = resolve_vault_path(&path, &state)?;
    let relative_path = relative_vault_path(&abs, &canonical_vault_path(&state)?)?;
    let st = WriteState::from_state(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        save_drawing_blocking(abs, relative_path, data_json, raw_markdown, st)
    })
    .await
    .map_err(|e| AppError::Io(format!("drawing save task failed: {e}")))?
}

fn save_drawing_blocking(
    abs: PathBuf,
    relative_path: String,
    data_json: String,
    raw_markdown: Option<String>,
    st: WriteState,
) -> AppResult<()> {
    // Never let a drawing scene overwrite a plain note: the guard reads the
    // existing file (extension decides only for new files), so a prose
    // `foo.excalidraw.md` is never clobbered.
    let existing = match std::fs::read_to_string(&abs) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => {
            return Err(AppError::Io(format!("failed to read drawing file: {e}")));
        }
    };
    if !may_write_drawing(&abs, existing.as_deref()) {
        return Err(AppError::Validation(
            "not a drawing file (missing the Excalidraw plugin marker)".to_string(),
        ));
    }

    let content = if let Some(raw) = raw_markdown {
        raw
    } else {
        // Obsidian-shell files get a surgical in-place update (only the
        // `## Drawing` block changes); legacy Basalt hybrids are migrated to
        // the shell; missing files are created fresh with the full shell.
        serialize_drawing_content(&data_json, existing.as_deref())
    };

    register_self_writes_on(&st.self_writes, std::slice::from_ref(&abs));
    if let Err(e) = atomic_write_file(&abs, &content) {
        st.self_writes.lock().remove(&abs);
        return Err(AppError::Io(format!("failed to write drawing file: {e}")));
    }

    let meta = {
        let mut vault = st.vault.write();
        vault.add_note(&relative_path, &content);
        vault.metadata(&relative_path).cloned()
    };
    index_upsert_on(&st.search, &relative_path, &content);
    if let Some(m) = meta {
        st.sync_note_to_db(&relative_path, &abs, &m);
    }
    Ok(())
}
/// Create a new untitled `.excalidraw.md` file under the given parent directory.
#[tauri::command]
pub fn create_untitled_drawing(
    parent: Option<String>,
    state: State<AppState>,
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
        let err = save_drawing_blocking(
            abs,
            "a.md".to_string(),
            EMPTY_DRAWING_JSON.to_string(),
            None,
            WriteState::from_state(&state).unwrap(),
        )
        .expect_err("plain-note overwrite must be rejected");
        assert!(matches!(err, AppError::Validation(_)));
    }

    #[test]
    fn test_valid_drawing_extension() {
        assert!(is_valid_drawing_extension(Path::new("test.excalidraw.md")));
        assert!(is_valid_drawing_extension(Path::new("test.excalidraw.md")));
        assert!(is_valid_drawing_extension(Path::new("test.excalidraw")));
        assert!(!is_valid_drawing_extension(Path::new("test.md")));
        assert!(!is_valid_drawing_extension(Path::new("test.canvas")));
    }

    #[test]
    fn existing_prose_excalidraw_md_is_never_overwritten() {
        let prose = "# Meeting notes\n\nNot a drawing.\n";
        assert!(!may_write_drawing(Path::new("foo.excalidraw.md"), Some(prose)));
    }

    #[test]
    fn existing_marked_drawing_is_writable_under_any_name() {
        let shell = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n";
        assert!(may_write_drawing(Path::new("board.md"), Some(shell)));
        assert!(may_write_drawing(Path::new("foo.excalidraw.md"), Some(shell)));
    }

    #[test]
    fn new_file_is_decided_by_extension() {
        assert!(may_write_drawing(Path::new("new.excalidraw.md"), None));
        assert!(!may_write_drawing(Path::new("new.md"), None));
    }
}
