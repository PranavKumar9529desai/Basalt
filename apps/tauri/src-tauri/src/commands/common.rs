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

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

pub(crate) use crate::core::write_choke::{
    index_remove_on, index_upsert_on, register_self_writes_on,
};

pub(super) fn register_self_writes(state: &AppState, paths: &[PathBuf]) {
    register_self_writes_on(&state.self_writes, paths);
}

pub(super) fn index_upsert(state: &AppState, path_str: &str, content: &str) {
    index_upsert_on(&state.search, path_str, content);
}

pub(super) fn index_remove(state: &AppState, path_str: &str) {
    index_remove_on(&state.search, path_str);
}

pub(super) fn canonical_md_path(path: &str) -> std::io::Result<std::path::PathBuf> {
    let p = basalt_types::path_utils::sanitize_path_for_fs(path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("md" | "excalidraw" | "canvas")) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "only .md, .canvas and .excalidraw files are supported",
        ));
    }
    basalt_types::path_utils::canonicalize(&p)
}

pub(super) fn canonical_vault_path(state: &AppState) -> AppResult<PathBuf> {
    let vault_path_str = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;
    let p = basalt_types::path_utils::sanitize_path_for_fs(&vault_path_str);
    basalt_types::path_utils::canonicalize(&p).map_err(AppError::InvalidVaultPath)
}

pub(super) fn ensure_inside_vault(path: &Path, vault_root: &Path) -> AppResult<()> {
    if path.starts_with(vault_root) {
        Ok(())
    } else {
        Err(AppError::Validation(
            "path is outside the current vault".to_string(),
        ))
    }
}

/// Resolve a user-supplied vault-relative or absolute path to a canonical
/// absolute path. Absolute paths must exist; relative paths resolve against
/// the vault root (checked inside the vault when the target exists, and for
/// not-yet-existing relative paths too so writes can't escape).
pub(super) fn resolve_vault_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    let p = basalt_types::path_utils::sanitize_path_for_fs(path);
    if p.is_absolute() {
        if p.exists() {
            return basalt_types::path_utils::canonicalize(&p)
                .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")));
        }
        if p.extension().is_none() {
            let p_md = p.with_extension("md");
            if p_md.exists() {
                return basalt_types::path_utils::canonicalize(&p_md)
                    .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")));
            }
        }
    }

    if let Ok(guard) = state.vault_path.read() {
        if let Some(vault_path_str) = guard.as_ref() {
            let vault_root_p = basalt_types::path_utils::sanitize_path_for_fs(vault_path_str);
            if let Ok(vault_root) = basalt_types::path_utils::canonicalize(&vault_root_p) {
                let candidate = vault_root.join(&p);
                if candidate.exists() {
                    let canonical = basalt_types::path_utils::canonicalize(&candidate)
                        .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?;
                    ensure_inside_vault(&canonical, &vault_root)?;
                    return Ok(canonical);
                }
                if candidate.extension().is_none() {
                    let candidate_md = candidate.with_extension("md");
                    if candidate_md.exists() {
                        let canonical = basalt_types::path_utils::canonicalize(&candidate_md)
                            .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?;
                        ensure_inside_vault(&canonical, &vault_root)?;
                        return Ok(canonical);
                    }
                }
                if !p.is_absolute() {
                    ensure_inside_vault(&candidate, &vault_root)?;
                    return Ok(candidate);
                }
            }
        }
    }

    if p.extension().is_none() {
        let p_md = p.with_extension("md");
        if p_md.exists() {
            return basalt_types::path_utils::canonicalize(&p_md)
                .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")));
        }
    }

    basalt_types::path_utils::canonicalize(&p)
        .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))
}

pub(super) fn resolve_md_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    let abs = resolve_vault_path(path, state)?;
    let ext = abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("md" | "excalidraw" | "canvas")) {
        return Err(AppError::Validation(
            "only .md, .canvas and .excalidraw files are supported".to_string(),
        ));
    }
    if !abs.exists() {
        return Err(AppError::Io(
            "failed to resolve path: No such file or directory (os error 2)".to_string(),
        ));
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
            let clean_rel = basalt_types::path_utils::sanitize_path_for_fs(rel);
            let candidate = vault_root.join(&clean_rel);
            if candidate.exists() {
                let canonical = basalt_types::path_utils::canonicalize(&candidate)
                    .map_err(|e| AppError::Io(format!("invalid parent path: {e}")))?;
                ensure_inside_vault(&canonical, vault_root)?;
                Ok(canonical)
            } else {
                if rel.split(['/', '\\']).any(|c| c == "..") {
                    return Err(AppError::Validation(
                        "parent path must not contain '..'".to_string(),
                    ));
                }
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
/// Returns the canonical absolute path and the display name (stem).
pub(super) fn write_markdown_note(
    state: &AppState,
    parent_dir: &Path,
    name: &str,
    content: &str,
) -> AppResult<(PathBuf, String)> {
    let (target_dir, file_path, file_name) =
        basalt_types::path_utils::resolve_creation_path(parent_dir, None, name, false)?;

    if file_path.exists() {
        return Err(AppError::Validation(format!("'{name}' already exists")));
    }

    if !target_dir.exists() {
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| AppError::Io(format!("failed to create directory: {e}")))?;
    }

    // Choke point: marker BEFORE the write. `file_path` is built from the
    // canonical vault root, so it matches the path the watcher reports.
    register_self_writes(state, std::slice::from_ref(&file_path));

    if let Err(e) = std::fs::write(&file_path, content) {
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&file_path);
        }
        return Err(AppError::Io(format!("failed to write file: {e}")));
    }

    let abs_path = basalt_types::path_utils::canonicalize(&file_path)
        .map_err(|e| AppError::Io(format!("canonicalize failed: {e}")))?
        .to_string_lossy()
        .to_string();

    {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.add_note(&abs_path, content);
    }
    index_upsert(state, &abs_path, content);

    let clean_name = file_name.trim_end_matches(".md").to_string();
    Ok((PathBuf::from(abs_path), clean_name))
}

#[cfg(test)]
#[path = "common_tests.rs"]
pub(crate) mod tests;
