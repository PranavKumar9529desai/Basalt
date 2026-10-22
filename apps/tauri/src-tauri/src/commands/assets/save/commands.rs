use std::path::Path;

use tauri::State;

use crate::app_state::AppState;
use crate::commands::assets::{SaveAttachmentResult, Settings};
use crate::error::{AppError, AppResult};

use super::pipeline::{read_external, save_attachment_impl};

/// Optional pixel dimensions for a pasted image delivered as raw RGBA bytes
/// (Tauri clipboard plugin). When present, `data` is re-encoded to PNG before
/// saving so the written file is always a decodable image — the Linux plugin
/// normalizes clipboard images to RGBA, never to file-encoded bytes.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RgbaSize {
    pub width: u32,
    pub height: u32,
}

/// Save a binary attachment (pasted/dropped image, PDF, etc.) to the vault.
///
/// Placement and naming come from the attachment policy: `pathTemplate` /
/// `nameTemplate` when set, otherwise the legacy `attachmentOrganization` /
/// `attachmentNaming` keys they map onto. Tokens: `${notepath}`, `${notename}`,
/// `${parent}`, `${originalname}`, `${date}`, `${date:FORMAT}`, `${md5}`,
/// `${extension}`, `${filetype}`, `${attachmentfolder}`.
///
/// Dedup: an asset with the same content hash already in the resolved folder
/// is reused instead of writing a copy.
#[tauri::command]
pub fn save_attachment(
    name: String,
    data: Vec<u8>,
    note_path: Option<String>,
    rgba: Option<RgbaSize>,
    state: State<AppState>,
) -> AppResult<SaveAttachmentResult> {
    let session = state.session()?;
    let vault_root = session.path.to_string_lossy().to_string();
    let merged = state.effective_settings_map();
    let settings = Settings::from_map(&merged);
    // Pinned RGBA pixels (plugin path) are re-encoded to PNG before the save
    // pipeline sees them, so naming/dedup/ext inference operate on a real file.
    let data = match rgba {
        Some(rgba) => encode_rgba_png(&data, rgba.width, rgba.height)?,
        None => data,
    };
    save_attachment_impl(
        &name,
        &data,
        note_path.as_deref(),
        &settings,
        Path::new(&vault_root),
        &state,
    )
}

/// Encode raw rows-top-to-bottom RGBA pixels to PNG bytes. The buffer length
/// must equal `width * height * 4`; anything else is a corrupt paste and is
/// rejected rather than written as a broken `.png`.
pub(crate) fn encode_rgba_png(rgba: &[u8], width: u32, height: u32) -> AppResult<Vec<u8>> {
    use image::{ImageFormat, RgbaImage};
    let expected = (width as usize) * (height as usize) * 4;
    if rgba.len() != expected {
        return Err(AppError::Validation(format!(
            "RGBA {width}x{height} expects {expected} bytes, got {}",
            rgba.len()
        )));
    }
    let img = RgbaImage::from_raw(width, height, rgba.to_vec())
        .ok_or_else(|| AppError::Validation("invalid RGBA dimensions".into()))?;
    let mut out = Vec::new();
    img.write_to(&mut std::io::Cursor::new(&mut out), ImageFormat::Png)
        .map_err(|e| AppError::Other(format!("failed to encode pasted image to PNG: {e}")))?;
    Ok(out)
}

/// Copy an external file (delivered as a `file://` URI from an OS paste) into
/// the vault. Reuses the exact `save_attachment_impl` pipeline so pasted-from-
/// disk and pasted-from-bytes files take identical organization/naming/dedup.
#[tauri::command]
pub fn copy_attachment_from_path(
    source_path: String,
    note_path: Option<String>,
    state: State<AppState>,
) -> AppResult<SaveAttachmentResult> {
    let session = state.session()?;
    let vault_root = session.path.to_string_lossy().to_string();
    let merged = state.effective_settings_map();
    let settings = Settings::from_map(&merged);

    let (name, data) = read_external(&source_path)?;
    save_attachment_impl(
        &name,
        &data,
        note_path.as_deref(),
        &settings,
        Path::new(&vault_root),
        &state,
    )
}
