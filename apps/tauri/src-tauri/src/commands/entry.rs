//! Entry routing commands (document-entry-routing plan, Step 4).
//!
//! `classify_entry` answers the two content facts for one vault path.
//! `open_in_system` hands a non-document file to the OS default handler.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use basalt_types::{is_md_path, sniff_content, EntryFacts, SNIFF_BYTES};
use basalt_vault::classify_document;

use super::common::resolve_vault_path;
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

/// Extensions the OS handler must never receive: launching them runs code.
const EXECUTABLE_EXTENSIONS: &[&str] = &[
    "app", "appimage", "bat", "cmd", "com", "desktop", "exe", "htm", "html", "jar", "js", "lnk",
    "msi", "ps1", "scr", "sh", "vbs",
];

/// Content facts for one vault path. Reads at most `SNIFF_BYTES` for
/// non-notes; note paths are read whole because the content markers decide
/// their document kind.
#[tauri::command]
pub fn classify_entry(path: String, state: State<AppState>) -> AppResult<EntryFacts> {
    let abs = resolve_vault_path(&path, &state)?;
    let bytes = if is_md_path(&abs) {
        std::fs::read(&abs).map_err(|e| AppError::from(e.to_string()))?
    } else {
        read_prefix(&abs).map_err(|e| AppError::from(e.to_string()))?
    };
    let content = if is_md_path(&abs) {
        std::str::from_utf8(&bytes).ok()
    } else {
        None
    };
    Ok(EntryFacts {
        document: classify_document(&abs, content),
        content: sniff_content(&bytes),
    })
}

/// Open a vault file with the OS default handler. Executable-capable types
/// are refused: the vault may be synced or shared, and launching its files
/// runs code.
#[tauri::command]
pub fn open_in_system(path: String, app: AppHandle, state: State<AppState>) -> AppResult<()> {
    let abs = resolve_vault_path(&path, &state)?;
    if is_executable_capable(&abs) {
        return Err(AppError::from(format!(
            "refusing to open executable-capable file: {path}"
        )));
    }
    app.opener()
        .open_path(abs.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| AppError::from(e.to_string()))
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
