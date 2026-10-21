use std::path::Path;

use crate::app_state::AppState;
use crate::commands::assets::infer::{infer_ext_from_data, infer_ext_from_name};
use crate::commands::assets::{
    resolve, AttachmentSettings, NamingContext, SaveAttachmentResult,
};
use crate::commands::common::register_self_writes;
use crate::error::{AppError, AppResult};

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

/// Shared save pipeline: resolve destination through the attachment policy,
/// dedup by content hash within that destination, write, and update the asset
/// index. Used by both paste-from-bytes (`save_attachment`) and paste-from-disk
/// (`copy_attachment_from_path`).
pub(crate) fn save_attachment_impl(
    name: &str,
    data: &[u8],
    note_path: Option<&str>,
    settings: &AttachmentSettings,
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
    let content_hash = compute_md5(data);

    let ctx = NamingContext {
        note_path,
        original_name: name,
        extension: ext,
        md5: &content_hash,
        attachment_folder: &settings.folder,
        now: chrono::Local::now(),
    };
    let target = resolve(settings.for_note(note_path, ext), &ctx)?;

    if let Ok(session) = state.session() {
        let vault = session.vault.read();
        if let Some(existing) = vault
            .asset_index
            .find_by_hash_in_dir(&content_hash, &target.dir)
        {
            // The index claims a byte-identical asset here. Only reuse it when
            // the file still exists on disk — otherwise fall through and write
            // a fresh copy (the watcher may have missed an external deletion).
            if vault_root.join(&existing.path).exists() {
                return Ok(SaveAttachmentResult {
                    path: existing.path.clone(),
                    name: existing.file_name.clone(),
                });
            }
        }
    }

    let sub_dir = vault_root.join(&target.dir);
    std::fs::create_dir_all(&sub_dir)
        .map_err(|e| AppError::Io(format!("failed to create dir: {e}")))?;

    // Collision handling: append -1, -2, … until we find a free name.
    let mut final_name = format!("{}.{ext}", target.stem);
    let mut final_path = sub_dir.join(&final_name);
    let mut counter = 1u32;
    while final_path.exists() {
        final_name = format!("{}-{counter}.{ext}", target.stem);
        final_path = sub_dir.join(&final_name);
        counter += 1;
    }

    register_self_writes(state, &[final_path.clone()]);

    std::fs::write(&final_path, data).map_err(|e| {
        crate::commands::common::rollback_self_write(state, &final_path);
        AppError::Io(format!("failed to write attachment: {e}"))
    })?;

    // Canonical slash-separated path relative to the vault root.
    let path = basalt_types::VaultPath::from_fs_path(vault_root, &final_path)
        .map(|v| v.into_inner())
        .map_err(|e| AppError::Validation(e.to_string()))?;

    // Update the asset index.
    if let Ok(session) = state.session() {
        let mut vault = session.vault.write();
        vault.asset_index.upsert(AssetInfo {
            path: path.clone(),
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

        // Register the canonical embed path when a source note is provided.
        if let Some(note) = note_path {
            let embed = basalt_types::CompactString::from(path.as_str());
            vault
                .asset_index
                .register_embeds(note, std::slice::from_ref(&embed));
        }
    }

    Ok(SaveAttachmentResult {
        path,
        name: final_name,
    })
}
