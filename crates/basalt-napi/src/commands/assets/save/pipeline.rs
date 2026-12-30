use std::path::Path;

use crate::app_state::AppState;
use crate::commands::assets::infer::{infer_ext_from_data, infer_ext_from_name};
use crate::commands::assets::{resolve_at, Request, SaveAttachmentResult, Settings};
use crate::error::{AppError, AppResult};

/// Largest external file a paste may import. A `file://` URI is chosen by
/// whoever wrote the clipboard, so the read must be bounded: a char device such
/// as `/dev/zero` never reaches EOF and would otherwise grow the allocation
/// until the core dies.
const MAX_EXTERNAL_BYTES: u64 = 256 * 1024 * 1024;

/// Read an OS-delivered external file (`file://` URI or plain path) into a
/// `(name, bytes)` pair for the shared save pipeline.
pub(crate) fn read_external(source_path: &str) -> AppResult<(String, Vec<u8>)> {
    use std::io::Read as _;

    let source = source_path.strip_prefix("file://").unwrap_or(source_path);
    let path = Path::new(source);

    // `is_file()` rejects directories, FIFOs and device nodes, which a plain
    // `read` would happily follow.
    let metadata = std::fs::metadata(path)
        .map_err(|e| AppError::Io(format!("failed to inspect external file '{source}': {e}")))?;
    if !metadata.is_file() {
        return Err(AppError::Validation(format!(
            "external paste is not a regular file: '{source}'"
        )));
    }
    if metadata.len() > MAX_EXTERNAL_BYTES {
        return Err(AppError::Validation(format!(
            "external paste is larger than {} MiB: '{source}'",
            MAX_EXTERNAL_BYTES / (1024 * 1024)
        )));
    }

    // Read through a cap as well: `metadata().len()` is advisory for files that
    // grow while being read.
    let file = std::fs::File::open(path)
        .map_err(|e| AppError::Io(format!("failed to open external file '{source}': {e}")))?;
    let mut data = Vec::with_capacity(metadata.len().min(MAX_EXTERNAL_BYTES) as usize);
    file.take(MAX_EXTERNAL_BYTES + 1)
        .read_to_end(&mut data)
        .map_err(|e| AppError::Io(format!("failed to read external file '{source}': {e}")))?;
    if data.len() as u64 > MAX_EXTERNAL_BYTES {
        return Err(AppError::Validation(format!(
            "external paste grew past {} MiB while reading: '{source}'",
            MAX_EXTERNAL_BYTES / (1024 * 1024)
        )));
    }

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
    settings: &Settings,
    vault_root: &Path,
    state: &AppState,
) -> AppResult<SaveAttachmentResult> {
    use basalt_types::AssetInfo;
    use basalt_vault::asset_index::{compute_md5, infer_file_type, infer_mime_type};

    // Attachment saves create directories, reserve/write files, and update the
    // asset index. Hold the vault-wide structural lock shared, like lane
    // writes, so a folder-tree rename cannot snapshot the subtree mid-write.
    let structural_lock = state
        .session()
        .ok()
        .map(|session| std::sync::Arc::clone(&session.structural_lock));
    let _structural = structural_lock.as_deref().map(|lock| lock.read());

    // Determine extension. Magic bytes are authoritative: a file whose
    // *content* says PNG/JPEG/etc. is written with the content-derived ext,
    // even when the pasted name lied (e.g. a JPEG delivered as "x.png").
    // Name-based ext is only a fallback for formats with no sniffable magic.
    let ext = infer_ext_from_data(data)
        .or_else(|| infer_ext_from_name(name))
        .unwrap_or("bin");
    let content_hash = compute_md5(data);

    let target = resolve_at(
        settings,
        &Request {
            note_path,
            original_name: name,
            extension: ext,
            md5: &content_hash,
        },
        chrono::Local::now(),
    )?;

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
                    path: existing.path.to_string(),
                    name: existing.file_name().to_string(),
                });
            }
        }
    }

    let sub_dir = vault_root.join(&target.dir);
    std::fs::create_dir_all(&sub_dir)
        .map_err(|e| AppError::Io(format!("failed to create dir: {e}")))?;

    // Collision handling: append -1, -2, … until a name is reserved.
    //
    // `create_new` is the reservation: four paste workers write concurrently, and
    // a `exists()` check would let two of them pick the same name and let the
    // second silently overwrite the first.
    let mut counter = 0u32;
    let (final_name, final_path) = loop {
        let candidate = if counter == 0 {
            format!("{}.{ext}", target.stem)
        } else {
            format!("{}-{counter}.{ext}", target.stem)
        };
        let path = sub_dir.join(&candidate);
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(_) => break (candidate, path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => counter += 1,
            Err(e) => {
                return Err(AppError::Io(format!(
                    "failed to reserve attachment name: {e}"
                )))
            }
        }
    };

    if let Ok(session) = state.session() {
        session.register_self_write_path(&final_path);
    }

    if let Err(e) = std::fs::write(&final_path, data) {
        // The name was reserved by creating the file; a failed write would leave
        // an empty attachment in the vault.
        let _ = std::fs::remove_file(&final_path);
        if let Ok(session) = state.session() {
            session.rollback_self_write_path(&final_path);
        }
        return Err(AppError::Io(format!("failed to write attachment: {e}")));
    }

    // Canonical slash-separated path relative to the vault root.
    let path = basalt_types::VaultPath::from_fs_path(vault_root, &final_path)
        .map(|v| v.into_inner())
        .map_err(|e| AppError::Validation(e.to_string()))?;

    // Update the asset index.
    if let Ok(session) = state.session() {
        let mut vault = session.vault.write();
        vault.upsert_asset(AssetInfo {
            path: path.clone().into(),
            file_type: infer_file_type(&final_name),
            mime_type: infer_mime_type(&final_name).to_string().into(),
            size_bytes: data.len() as u64,
            content_hash: basalt_types::asset::content_hash_from_hex(&content_hash),
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        });

        // Register the canonical embed path when a source note is provided.
        if let Some(note) = note_path {
            let embed = basalt_types::CompactString::from(path.as_str());
            vault
                .asset_index
                .register_embeds(note, std::slice::from_ref(&embed));
        }
    }
    // The tree payload is generation-cached; this write emitted no watcher
    // event, so its node must invalidate the cache itself.
    state.invalidate_tree_cache();

    Ok(SaveAttachmentResult {
        path,
        name: final_name,
    })
}

#[cfg(test)]
mod read_external_tests {
    use super::read_external;

    #[test]
    fn reads_a_regular_file() {
        let dir = std::env::temp_dir().join("basalt-read-external");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.txt");
        std::fs::write(&file, b"hello").unwrap();

        let (name, bytes) = read_external(file.to_str().unwrap()).unwrap();
        assert_eq!(name, "note.txt");
        assert_eq!(bytes, b"hello");
    }

    #[test]
    fn rejects_a_directory() {
        let dir = std::env::temp_dir().join("basalt-read-external-dir");
        std::fs::create_dir_all(&dir).unwrap();

        assert!(read_external(dir.to_str().unwrap()).is_err());
    }

    #[test]
    fn rejects_a_character_device() {
        // The clipboard can name any path; a device node never reaches EOF, so
        // this must fail before a read starts.
        if std::path::Path::new("/dev/zero").exists() {
            assert!(read_external("/dev/zero").is_err());
        }
    }
}
