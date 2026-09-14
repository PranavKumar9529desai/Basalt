use std::path::{Path, PathBuf};

use crate::app_state::AppState;
use crate::commands::assets::infer::{
    infer_ext_from_data, infer_ext_from_name, strip_ext_from_name,
};
use crate::commands::assets::SaveAttachmentResult;
use crate::commands::common::register_self_writes;
use crate::error::{AppError, AppResult};

use super::dates::current_date;

/// Read an OS-delivered external file (`file://` URI or plain path) into a
/// `(name, bytes)` pair for the shared save pipeline.
pub(crate) fn read_external(source_path: &str) -> AppResult<(String, Vec<u8>)> {
    let source = source_path.strip_prefix("file://").unwrap_or(source_path);
    let path = Path::new(source);
    let data = std::fs::read(path)
        .map_err(|e| AppError::Io(format!("failed to read external file '{source}': {e}")))?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("attachment")
        .to_string();
    Ok((name, data))
}

/// Read the attachment org policy (`attachmentFolder` / `attachmentOrganization`
/// / `attachmentNaming`) from user settings so pasted/imported assets share one
/// code path for placement rules.
pub(crate) fn attachment_policy(app: &tauri::AppHandle) -> (String, String, String) {
    use crate::config::load_config;
    let config = load_config(app);
    let attachments_dir = config
        .settings
        .get("attachmentFolder")
        .and_then(|v| v.as_str())
        .unwrap_or("_attachments");
    let organization = config
        .settings
        .get("attachmentOrganization")
        .and_then(|v| v.as_str())
        .unwrap_or("flat");
    let naming = config
        .settings
        .get("attachmentNaming")
        .and_then(|v| v.as_str())
        .unwrap_or("{original_name}");
    (
        attachments_dir.to_string(),
        organization.to_string(),
        naming.to_string(),
    )
}

/// Shared save pipeline: resolve ext + org subdir + naming, dedup by content
/// hash, write, and update the asset index. Used by both paste-from-bytes
/// (`save_attachment`) and paste-from-disk (`copy_attachment_from_path`).
pub(crate) fn save_attachment_impl(
    name: &str,
    data: &[u8],
    note_path: Option<&str>,
    attachments_dir: &str,
    organization: &str,
    naming: &str,
    vault_root: &Path,
    state: &AppState,
) -> AppResult<SaveAttachmentResult> {
    use basalt_vault::asset_index::{compute_md5, infer_file_type, infer_mime_type, AssetInfo};

    // Determine extension. Magic bytes are authoritative: a file whose
    // *content* says PNG/JPEG/etc. is written with the content-derived ext,
    // even when the pasted name lied (e.g. a JPEG delivered as "x.png").
    // Name-based ext is only a fallback for formats with no sniffable magic.
    let ext = infer_ext_from_data(data)
        .or_else(|| infer_ext_from_name(name))
        .unwrap_or("bin");
    let original_stem = strip_ext_from_name(name);

    // Compute organization subdirectory. `vault_root` and `same_folder`
    // ignore `attachments_dir` entirely (Obsidian's "vault root" /
    // "same folder as note" attachment locations). `subfolder` mirrors
    // Obsidian's "subfolder under current folder": the configured attachment
    // folder is created BESIDE the note (notes/prj/_attachments for
    // notes/prj/report.md); a note at the vault root falls back to the
    // global attachment folder.
    let base_dir = vault_root.join(attachments_dir);
    let sub_dir = match organization {
        "vault_root" => vault_root.to_path_buf(),
        "same_folder" => {
            let note_dir = note_path
                .and_then(|p| Path::new(p).parent())
                .and_then(|s| s.to_str())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .unwrap_or_default();
            vault_root.join(note_dir)
        }
        "subfolder" => {
            let note_dir = note_path
                .and_then(|p| Path::new(p).parent())
                .and_then(|s| s.to_str())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .unwrap_or_default();
            let note_root = vault_root.join(note_dir);
            if note_root == vault_root {
                base_dir.clone()
            } else {
                note_root.join(attachments_dir)
            }
        }
        "by_note" => {
            let note_stem = note_path
                .and_then(|p| Path::new(p).file_stem())
                .and_then(|s| s.to_str())
                .unwrap_or("_unfiled");
            base_dir.join(note_stem)
        }
        "by_type" => {
            let type_dir = match ext {
                "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" => "images",
                "mp3" | "wav" | "flac" | "ogg" | "aac" | "m4a" => "audio",
                "mp4" | "mov" | "avi" | "webm" | "mkv" => "video",
                "pdf" | "doc" | "docx" | "xls" | "xlsx" => "documents",
                _ => "other",
            };
            base_dir.join(type_dir)
        }
        "by_date" => {
            let (y, m, _) = current_date();
            base_dir.join(format!("{y:04}-{m:02}"))
        }
        _ => base_dir, // "flat" or unknown
    };

    std::fs::create_dir_all(&sub_dir)
        .map_err(|e| AppError::Io(format!("failed to create dir: {e}")))?;

    // Apply naming template.
    let base_name = match naming {
        "{note_name}-{n}" => {
            let note_stem = note_path
                .and_then(|p| Path::new(p).file_stem())
                .and_then(|s| s.to_str())
                .unwrap_or("note");
            // Counter will be applied in collision loop.
            note_stem.to_string()
        }
        "{date}-{original_name}" => {
            let (y, m, d) = current_date();
            format!("{y:04}{m:02}{d:02}-{original_stem}")
        }
        _ => original_stem.to_string(), // "{original_name}" or unknown
    };

    // Content hash for dedup check.
    let content_hash = compute_md5(data);

    // Dedup: check if an asset with this content hash already exists.
    if let Ok(vault) = state.vault.read() {
        for existing in vault.asset_index.all() {
            if existing.content_hash == content_hash && !existing.content_hash.is_empty() {
                // Found a duplicate — return the existing file's path.
                return Ok(SaveAttachmentResult {
                    rel_path: existing.rel_path.clone(),
                    abs_path: existing.abs_path.clone(),
                    name: existing.file_name.clone(),
                });
            }
        }
    }

    // Collision handling: append -1, -2, … until we find a free name.
    let mut final_name = format!("{base_name}.{ext}");
    let mut final_path = sub_dir.join(&final_name);
    let mut counter = 1u32;
    while final_path.exists() {
        final_name = format!("{base_name}-{counter}.{ext}");
        final_path = sub_dir.join(&final_name);
        counter += 1;
    }

    // Register self-write BEFORE writing so the watcher stays silent.
    let abs_path = final_path.to_string_lossy().to_string();
    register_self_writes(state, &[final_path.clone()]);

    std::fs::write(&final_path, data).map_err(|e| {
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&final_path);
        }
        AppError::Io(format!("failed to write attachment: {e}"))
    })?;

    // Rel path is relative to vault root.
    let rel_path = final_path
        .strip_prefix(vault_root)
        .unwrap_or(&final_path)
        .to_string_lossy()
        .to_string();

    // Update the asset index.
    if let Ok(mut vault) = state.vault.write() {
        vault.asset_index.upsert(AssetInfo {
            rel_path: rel_path.clone(),
            abs_path: abs_path.clone(),
            file_name: final_name.clone(),
            file_type: infer_file_type(&final_name),
            mime_type: infer_mime_type(&final_name).to_string(),
            size_bytes: data.len() as u64,
            content_hash,
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });

        // Register note→asset embed if caller provided a source note. Use the
        // full `rel_path` (with extension) — it resolves via exact match, and
        // the pasted note writes `![[rel_path]]` verbatim.
        if let Some(note) = note_path {
            vault
                .asset_index
                .register_embeds(note, std::slice::from_ref(&rel_path));
        }
    }

    Ok(SaveAttachmentResult {
        rel_path,
        abs_path,
        name: final_name,
    })
}
