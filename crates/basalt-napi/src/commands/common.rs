//! Shared filesystem + index helpers for the file-management command modules.
//!
//! Every app-initiated filesystem mutation goes through the same contract:
//!   1. Register self-write markers BEFORE touching disk — the watcher
//!      consumes them and stays silent.
//!   2. Update the vault cache directly.
//!   3. Update the search index directly (in-memory; commit policy is owned
//!      by the search layer) — the watcher no longer does it for us.
//!   4. Emit NOTHING: the frontend initiated the operation and refreshes its
//!      own tree. `vault://file-changed` means "changed by something OTHER
//!      than the app".

use std::path::{Path, PathBuf};

use basalt_types::VaultPath;

use basalt_vault::asset_index::compute_md5;

use super::args::ExpectedRev;
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use crate::core::write_choke::rollback_self_write_on;
pub(crate) use crate::core::write_choke::{
    index_remove_on, index_upsert_on, index_upsert_with_tags_on, register_self_writes_on,
};

pub(super) fn register_self_writes(state: &AppState, paths: &[PathBuf]) {
    if let Ok(session) = state.session() {
        register_self_writes_on(&session.self_writes, paths);
    }
}

pub(super) fn register_self_write(state: &AppState, path: &Path) {
    if let Ok(session) = state.session() {
        crate::core::write_choke::register_self_write_on(&session.self_writes, path);
    }
}

pub(super) fn rollback_self_write(state: &AppState, path: &Path) {
    if let Ok(session) = state.session() {
        crate::core::write_choke::rollback_self_write_on(&session.self_writes, path);
    }
}

#[allow(dead_code)]
pub(super) fn rollback_self_writes(state: &AppState, paths: &[PathBuf]) {
    if let Ok(session) = state.session() {
        for p in paths {
            crate::core::write_choke::rollback_self_write_on(&session.self_writes, p);
        }
    }
}

pub(super) fn index_upsert(state: &AppState, path_str: &str, content: &str) {
    if let Ok(session) = state.session() {
        let tags = {
            let vault = session.vault.read();
            vault.metadata(path_str).map(|meta| meta.tags.join(" "))
        };
        match tags {
            Some(tags) => index_upsert_with_tags_on(&session.search, path_str, content, &tags),
            None => index_upsert_on(&session.search, path_str, content),
        }
    }
}

pub(super) fn index_remove(state: &AppState, path_str: &str) {
    if let Ok(session) = state.session() {
        index_remove_on(&session.search, path_str);
    }
}

/// Rewrite `![[old]]` embeds to their moved asset paths across every note that
/// references one, under the ADR-063 choke point: self-write markers BEFORE the
/// disk write, rollback on failure, then vault cache + search index + VaultDb.
///
/// `moved` holds `(old, new)` vault-relative asset paths and is shared by the
/// bulk reorganize and single-note rename flows. Returns the number of notes
/// rewritten.
pub(super) fn rewrite_moved_asset_embeds(
    state: &AppState,
    vault_root: &Path,
    moved: &[(String, String)],
) -> AppResult<u32> {
    use basalt_parser::link_rewrite::{rewrite_wikilinks_asset, AssetRename};

    let session = state.session()?;
    let candidates: Vec<String> = session
        .vault
        .read()
        .note_paths()
        .into_iter()
        .filter(|p| p.ends_with(".md"))
        .collect();

    // A note referencing several moved assets is visited once per asset; keep
    // only the latest content so the cache/index see a single write.
    let mut rewritten: Vec<(String, String)> = Vec::new();
    for (old_path, new_path) in moved {
        let old_target = strip_asset_ext(Path::new(old_path));
        let new_target = strip_asset_ext(Path::new(new_path));
        let needle = format!("![[{}", old_target);
        for note_path in &candidates {
            let note_fs = match VaultPath::new(note_path) {
                Ok(vp) => vp.to_fs_path(vault_root),
                Err(_) => PathBuf::from(note_path),
            };
            let Ok(content) = std::fs::read_to_string(&note_fs) else {
                continue;
            };
            if !content.contains(&needle) {
                continue;
            }
            let next = rewrite_wikilinks_asset(
                &content,
                &AssetRename::new(old_target.as_ref(), new_target.as_ref()),
            );
            if next == content {
                continue;
            }
            if let Some(entry) = rewritten.iter_mut().find(|(p, _)| p == note_path) {
                entry.1 = next;
            } else {
                rewritten.push((note_path.clone(), next));
            }
        }
    }

    if rewritten.is_empty() {
        return Ok(0);
    }

    let paths: Vec<PathBuf> = rewritten
        .iter()
        .map(|(p, _)| match VaultPath::new(p) {
            Ok(vp) => vp.to_fs_path(vault_root),
            Err(_) => PathBuf::from(p),
        })
        .collect();

    // 1. Self-write markers BEFORE the disk I/O.
    register_self_writes_on(&session.self_writes, &paths);
    // 2. Disk writes; roll back markers on any failure.
    for (idx, (note_path, next)) in rewritten.iter().enumerate() {
        if let Err(e) = std::fs::write(&paths[idx], next) {
            for p in &paths {
                rollback_self_write_on(&session.self_writes, p);
            }
            return Err(AppError::Io(format!("failed to update '{note_path}': {e}")));
        }
    }

    // 3. Vault cache + search index + VaultDb follow the write.
    {
        let mut vault = session.vault.write();
        for (note_path, next) in &rewritten {
            vault.add_note(note_path, next);
        }
    }
    for (note_path, next) in &rewritten {
        let tags = {
            let vault = session.vault.read();
            vault.metadata(note_path).map(|meta| meta.tags.join(" "))
        };
        match tags {
            Some(tags) => index_upsert_with_tags_on(&session.search, note_path, next, &tags),
            None => index_upsert_on(&session.search, note_path, next),
        }
    }
    // Collect metadata under the read guard, then sync outside it so the redb
    // fsync does not hold the vault read lock.
    let to_sync: Vec<(String, PathBuf, basalt_types::FileMetadata)> = {
        let vault = session.vault.read();
        rewritten
            .iter()
            .enumerate()
            .filter_map(|(idx, (note_path, _))| {
                vault
                    .metadata(note_path)
                    .cloned()
                    .map(|meta| (note_path.clone(), paths[idx].clone(), meta))
            })
            .collect()
    };
    for (note_path, abs, meta) in &to_sync {
        state.sync_note_to_db(note_path, abs, meta);
    }

    Ok(rewritten.len() as u32)
}

pub(super) fn canonical_vault_path(state: &AppState) -> AppResult<PathBuf> {
    let session = state.session()?;
    Ok(session.path.clone())
}

pub(super) fn ensure_inside_vault(path: &Path, vault_root: &Path) -> AppResult<()> {
    let mut ancestor = path;
    while std::fs::symlink_metadata(ancestor).is_err() {
        ancestor = ancestor
            .parent()
            .ok_or_else(|| AppError::Validation("path is outside the current vault".to_string()))?;
    }
    let canonical_ancestor = basalt_types::path_utils::canonicalize(ancestor)
        .map_err(|e| AppError::Io(format!("failed to validate path: {e}")))?;
    let suffix = path
        .strip_prefix(ancestor)
        .map_err(|_| AppError::Validation("path is outside the current vault".to_string()))?;
    if canonical_ancestor.join(suffix).starts_with(vault_root) {
        Ok(())
    } else {
        Err(AppError::Validation(
            "path is outside the current vault".to_string(),
        ))
    }
}

pub(super) fn relative_vault_path(path: &Path, vault_root: &Path) -> AppResult<String> {
    let relative = path
        .strip_prefix(vault_root)
        .map_err(|_| AppError::Validation("path is outside the current vault".to_string()))?;
    let normalized = relative.to_string_lossy().replace('\\', "/");
    VaultPath::new(&normalized)
        .map(VaultPath::into_inner)
        .map_err(|e| AppError::Validation(format!("invalid vault-relative path: {e}")))
}

/// Resolve a canonical vault-relative path to an absolute path for filesystem I/O.
pub(super) fn resolve_vault_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    let vault_root = canonical_vault_path(state)?;
    let relative = match VaultPath::new(path) {
        Ok(v) => v,
        Err(_) => VaultPath::from_fs_path(&vault_root, Path::new(path))
            .map_err(|e| AppError::Validation(format!("invalid vault-relative path: {e}")))?,
    };
    let candidate = relative.to_fs_path(&vault_root);
    let resolved = if candidate.exists() {
        basalt_types::path_utils::canonicalize(&candidate)
            .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?
    } else if candidate.extension().is_none() && candidate.with_extension("md").exists() {
        basalt_types::path_utils::canonicalize(candidate.with_extension("md"))
            .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?
    } else {
        candidate
    };
    ensure_inside_vault(&resolved, &vault_root)?;
    Ok(resolved)
}

pub(super) fn resolve_md_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    let abs = resolve_vault_path(path, state)?;
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if !matches!(
        ext.as_deref(),
        Some("md" | "canvas" | "excalidraw" | "base")
    ) {
        return Err(AppError::Validation(
            "only .md, .canvas, .excalidraw and .base files are supported".to_string(),
        ));
    }
    if !abs.exists() {
        return Err(AppError::Io(format!(
            "failed to resolve path: {}",
            std::io::Error::from(std::io::ErrorKind::NotFound)
        )));
    }
    Ok(abs)
}

pub(super) fn prune_nested_paths(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut sorted = paths;
    sorted.sort_by_key(|p| p.components().count());

    let mut kept: Vec<PathBuf> = Vec::new();
    for path in sorted {
        let has_ancestor = kept.iter().any(|parent| path.starts_with(parent));
        if !has_ancestor {
            kept.push(path);
        }
    }
    kept
}

/// Strip the extension from an asset path for use as an embed target.
/// `"_attachments/foo/image.png"` → `"_attachments/foo/image"`.
pub(super) fn strip_asset_ext(p: &std::path::Path) -> std::borrow::Cow<'_, str> {
    match p.file_stem() {
        Some(stem) => {
            let parent = p.parent().unwrap_or(std::path::Path::new(""));
            if parent.as_os_str().is_empty() {
                std::borrow::Cow::Owned(stem.to_string_lossy().to_string())
            } else {
                std::borrow::Cow::Owned(format!("{}/{}", parent.display(), stem.to_string_lossy()))
            }
        }
        None => p.to_string_lossy(),
    }
}

/// Validate a user-supplied name (stem or path segment): trimmed, non-empty,
/// not `.`/`..`, and free of path separators.
pub(super) fn validate_name(raw: &str) -> AppResult<String> {
    let name = raw.trim().to_string();
    if name.is_empty() {
        return Err(AppError::Validation("name cannot be empty".to_string()));
    }
    if name == "." || name == ".." {
        return Err(AppError::Validation("invalid name".to_string()));
    }
    if name.contains('/') || name.contains('\\') || name.contains('\0') {
        return Err(AppError::Validation(
            "name must not contain '/' or '\\' characters".to_string(),
        ));
    }
    Ok(name)
}

/// Canonicalize a creation-parent folder (or the vault root), rejecting
/// traversal: `..` components in a not-yet-existing path, and any resolved
/// path that escapes the vault.
pub(super) fn resolve_parent_dir(vault_root: &Path, parent: Option<&str>) -> AppResult<PathBuf> {
    match parent {
        Some(rel) if !rel.is_empty() => {
            let clean_rel = VaultPath::new(rel)
                .map_err(|e| AppError::Validation(format!("invalid parent path: {e}")))?;
            let candidate = clean_rel.to_fs_path(vault_root);
            if candidate.exists() {
                let canonical = basalt_types::path_utils::canonicalize(&candidate)
                    .map_err(|e| AppError::Io(format!("invalid parent path: {e}")))?;
                ensure_inside_vault(&canonical, vault_root)?;
                Ok(canonical)
            } else {
                ensure_inside_vault(&candidate, vault_root)?;
                Ok(candidate)
            }
        }
        _ => Ok(vault_root.to_path_buf()),
    }
}
/// First free `Untitled` / `Untitled {i}` name (`0..=99`) in `parent_dir`.
/// `is_taken` decides whether a candidate name collides with an existing
/// file; errors propagate (e.g. path resolution failure).
pub(super) fn first_available_untitled_name(
    parent_dir: &Path,
    is_taken: impl Fn(&Path, &str) -> AppResult<bool>,
) -> AppResult<String> {
    for i in 0u32..=99 {
        let name = if i == 0 {
            "Untitled".to_string()
        } else {
            format!("Untitled {i}")
        };
        if !is_taken(parent_dir, &name)? {
            return Ok(name);
        }
    }
    Err(AppError::Other(
        "too many untitled files (Untitled through Untitled 99 all exist)".to_string(),
    ))
}

/// Write a new Markdown file and update every index (self-write marker, vault
/// cache, search) in the canonical order all creation commands use.
///
/// `parent_dir` must already be resolved and inside the vault — use
/// [`resolve_parent_dir`]. The `name` may contain `/` segments to create
/// nested folders (e.g. a date format like `2026/March/2026-Mar-08`).
/// Returns the canonical vault-relative path and display name (stem).
pub(super) fn write_markdown_note(
    state: &AppState,
    parent_dir: &Path,
    name: &str,
    content: &str,
) -> AppResult<(String, String)> {
    let vault_root = canonical_vault_path(state)?;
    let (target_dir, file_path, file_name) =
        basalt_types::path_utils::resolve_creation_path(parent_dir, None, name, false)?;

    if file_path.exists() {
        return Err(AppError::Validation(format!("'{name}' already exists")));
    }

    ensure_inside_vault(&file_path, &vault_root)?;

    if !target_dir.exists() {
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| AppError::Io(format!("failed to create directory: {e}")))?;
    }

    // Choke point: marker BEFORE the write so the watcher stays silent.
    register_self_writes(state, std::slice::from_ref(&file_path));

    if let Err(e) = std::fs::write(&file_path, content) {
        if let Ok(session) = state.session() {
            session.self_writes.lock().remove(&file_path);
        }
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    let abs_path = basalt_types::path_utils::canonicalize(&file_path)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?;
    let relative = relative_vault_path(&abs_path, &vault_root)?;

    let session = state.session()?;
    session.vault.write().add_note(&relative, content);
    index_upsert(state, &relative, content);

    let clean_name = file_name.trim_end_matches(".md").to_string();
    Ok((relative, clean_name))
}

#[cfg(test)]
#[path = "common_tests.rs"]
pub(crate) mod tests;

/// Atomically write content to disk: temp file in the same directory, then
/// rename over the target. `std::fs::write` truncates in place, so a crash or
/// ENOSPC mid-write leaves the file empty or half-written.
///
/// The temp file inherits the target's permissions when it exists — a fresh
/// `NamedTempFile` is 0600 on Unix, and persisting it over a note would silently
/// tighten (or on Windows alter) the ACLs of a file the user chose.
pub(crate) fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
    use std::io::Write;
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        std::fs::create_dir_all(parent)?;
    }
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    if let Ok(existing) = std::fs::metadata(path) {
        temp.as_file().set_permissions(existing.permissions())?;
    }
    temp.write_all(content.as_bytes())?;
    temp.as_file().sync_data()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

/// Compare a document-leaf save's expected revision against the current
/// on-disk MD5 inside the write path (the caller holds the per-path write
/// lock), returning the coded `conflict` error on mismatch — no overwrite,
/// no resurrection of a deleted file. `force` is the keep-mine resolution
/// and skips the compare. Callers that already read the existing bytes pass
/// them via `existing` to avoid a second read.
pub(crate) fn cas_check(
    disk_rev: Option<String>,
    expected: &ExpectedRev,
    force: bool,
    relative_path: &str,
) -> AppResult<()> {
    if force || matches!(expected, ExpectedRev::Blind) {
        return Ok(());
    }
    let expected_rev: Option<&str> = match expected {
        ExpectedRev::Blind => None,
        ExpectedRev::Absent => None,
        ExpectedRev::Rev(rev) => Some(rev.as_str()),
    };
    if expected_rev == disk_rev.as_deref() {
        return Ok(());
    }
    let reason = match (expected, disk_rev.is_some()) {
        (ExpectedRev::Rev(_), false) => {
            format!("document was deleted on disk before save: {relative_path}")
        }
        (ExpectedRev::Absent, true) => {
            format!("document appeared on disk before save: {relative_path}")
        }
        _ => format!("document changed on disk before save: {relative_path}"),
    };
    Err(AppError::Conflict(reason))
}

/// Read a file's bytes (missing file is `None`) for a CAS compare.
pub(crate) fn read_disk_rev(abs: &Path) -> AppResult<Option<String>> {
    match std::fs::read(abs) {
        Ok(bytes) => Ok(Some(compute_md5(&bytes))),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(AppError::Io(format!("failed to read file: {err}"))),
    }
}

pub(crate) fn missing_restore_parents(file: &Path, vault_root: &Path) -> AppResult<Vec<PathBuf>> {
    let parent = file
        .parent()
        .ok_or_else(|| AppError::Validation("restored file has no parent directory".to_string()))?;
    let mut existing = parent;
    while !existing.exists() {
        existing = existing.parent().ok_or_else(|| {
            AppError::Validation("restored file parent is outside the vault".to_string())
        })?;
    }
    let existing =
        basalt_types::path_utils::canonicalize(existing).map_err(AppError::InvalidVaultPath)?;
    ensure_inside_vault(&existing, vault_root)?;

    let mut to_create = Vec::new();
    let mut curr = parent;
    while curr != existing {
        to_create.push(curr.to_path_buf());
        curr = curr.parent().ok_or_else(|| {
            AppError::Validation("restored file parent is outside the vault".to_string())
        })?;
    }
    to_create.reverse();
    Ok(to_create)
}
