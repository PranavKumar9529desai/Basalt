//! Entry routing commands (document-entry-routing plan, Step 4).
//!
//! `classify_entry` answers the two content facts for one vault path.
//! `open_in_system` hands a non-document file to the OS default handler.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use basalt_types::{is_md_path, sniff_content, ContentKind, EntryFacts, SNIFF_BYTES};
use basalt_vault::classify_document;

use super::common::resolve_vault_path;
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

/// Extensions the OS handler must never receive: launching them runs code.
const EXECUTABLE_EXTENSIONS: &[&str] = &[
    "app", "appimage", "bat", "cmd", "com", "desktop", "exe", "htm", "html", "jar", "js", "lnk",
    "msi", "ps1", "scr", "sh", "vbs",
];

/// Content facts for one vault path. Non-notes read at most `SNIFF_BYTES`.
/// Note paths are read whole because their content markers decide the
/// document kind; a binary or non-UTF-8 note has no document surface, so it
/// never reaches the markdown leaf.
#[tauri::command]
pub fn classify_entry(path: String, state: State<AppState>) -> AppResult<EntryFacts> {
    let abs = resolve_vault_path(&path, &state)?;
    if is_md_path(&abs) {
        let bytes = std::fs::read(&abs)?;
        return Ok(facts_for_note_bytes(&abs, &bytes));
    }
    let bytes = read_prefix(&abs)?;
    Ok(EntryFacts {
        document: classify_document(&abs, None),
        content: sniff_content(&bytes),
    })
}

/// Facts for a `.md`-suffixed path from its full bytes. Binary or non-UTF-8
/// content has no document surface, so it never reaches the markdown leaf.
fn facts_for_note_bytes(abs: &Path, bytes: &[u8]) -> EntryFacts {
    let content = sniff_content(bytes);
    let document = match (content, std::str::from_utf8(bytes)) {
        (ContentKind::Text, Ok(text)) => classify_document(abs, Some(text)),
        _ => None,
    };
    EntryFacts { document, content }
}

/// Open a vault file with the OS default handler. Executable-capable types
/// are refused: the vault may be synced or shared, and launching its files
/// runs code.
#[tauri::command]
pub fn open_in_system(path: String, app: AppHandle, state: State<AppState>) -> AppResult<()> {
    let abs = resolve_vault_path(&path, &state)?;
    if is_executable_capable(&abs) {
        return Err(AppError::Validation(format!(
            "refusing to open executable-capable file: {path}"
        )));
    }
    let abs_str = abs
        .to_str()
        .ok_or_else(|| AppError::Validation(format!("path is not valid UTF-8: {path}")))?;
    app.opener()
        .open_path(abs_str, None::<&str>)
        .map_err(|e| AppError::Other(e.to_string()))
}

fn read_prefix(path: &Path) -> std::io::Result<Vec<u8>> {
    let mut buf = Vec::with_capacity(SNIFF_BYTES);
    File::open(path)?
        .take(SNIFF_BYTES as u64)
        .read_to_end(&mut buf)?;
    Ok(buf)
}

fn is_executable_capable(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| {
            EXECUTABLE_EXTENSIONS
                .iter()
                .any(|x| x.eq_ignore_ascii_case(e))
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::DocumentKind;

    #[test]
    fn binary_markdown_note_has_no_document_surface() {
        let facts = facts_for_note_bytes(Path::new("foo.md"), &[0x89, 0x50, 0x00, 0xff, 0x00]);
        assert_eq!(facts.document, None);
        assert_eq!(facts.content, ContentKind::Binary);
    }

    #[test]
    fn binary_kanban_named_note_has_no_document_surface() {
        let facts = facts_for_note_bytes(Path::new("x.kanban.md"), &[0x00, 0xff, 0xfe, 0x00]);
        assert_eq!(facts.document, None);
        assert_eq!(facts.content, ContentKind::Binary);
    }

    #[test]
    fn invalid_utf8_markdown_note_has_no_document_surface() {
        let facts = facts_for_note_bytes(Path::new("note.md"), &[b'#', b' ', 0xc3, 0x28]);
        assert_eq!(facts.document, None);
    }

    #[test]
    fn prose_excalidraw_md_is_markdown_not_drawing() {
        let text = "# Meeting notes\n\nNothing to see here.\n";
        let facts = facts_for_note_bytes(Path::new("x.excalidraw.md"), text.as_bytes());
        assert_eq!(facts.document, Some(DocumentKind::Markdown));
        assert_eq!(facts.content, ContentKind::Text);
    }

    #[test]
    fn executable_capable_extensions_are_refused_case_insensitively() {
        assert!(is_executable_capable(Path::new("run.sh")));
        assert!(is_executable_capable(Path::new("page.HTML")));
        assert!(is_executable_capable(Path::new("setup.Exe")));
    }

    #[test]
    fn media_and_documents_are_not_refused() {
        assert!(!is_executable_capable(Path::new("photo.png")));
        assert!(!is_executable_capable(Path::new("report.pdf")));
        assert!(!is_executable_capable(Path::new("board.kanban.md")));
    }
}
