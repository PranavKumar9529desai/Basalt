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

use crate::app_state::AppState;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{
    BatchCommitItem, BatchCommitOptions, BatchCommitRequest, PrepareOutcome,
};
use crate::error::{AppError, AppResult};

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
/// references one, under the ADR-063 choke point: the whole rewrite set commits
/// as one write-lane batch (sorted per-path locks, atomic writes, one batched
/// vault cache + search index + VaultDb tail). The pre-scan only selects
/// candidates; each rewrite is recomputed in `prepare` on the bytes read under
/// the note's write lock.
///
/// `moved` holds `(old, new)` vault-relative asset paths and is shared by the
/// bulk reorganize and single-note rename flows. Returns the number of notes
/// rewritten.
pub(super) fn rewrite_moved_asset_embeds(
    state: &AppState,
    vault_root: &Path,
    moved: &[(String, String)],
) -> AppResult<u32> {
    if moved.is_empty() {
        return Ok(0);
    }
    let session = state.session()?;
    let candidates: Vec<String> = session
        .vault
        .read()
        .note_paths()
        .into_iter()
        .filter(|p| p.ends_with(".md"))
        .collect();

    let candidates = scan_moved_embed_candidates(&candidates, vault_root, moved);
    if candidates.is_empty() {
        return Ok(0);
    }

    // Every rewrite commits in one batch: per-path locks, atomic writes, and
    // one batched vault/search/VaultDb/cache tail instead of one per note.
    let st = WriteState::from_session(&session);
    let requests: Vec<BatchCommitRequest> = candidates
        .into_iter()
        .map(BatchCommitRequest::new)
        .collect();
    let items = st.commit_batch(requests, BatchCommitOptions::default(), |_req, existing| {
        let Some(existing) = existing else {
            return Ok(PrepareOutcome::Skip);
        };
        let Ok(content) = std::str::from_utf8(existing) else {
            return Ok(PrepareOutcome::Skip);
        };
        Ok(match rewrite_moved_embeds(content, moved) {
            Some(next) => PrepareOutcome::Apply(next),
            None => PrepareOutcome::Skip,
        })
    })?;

    Ok(items
        .iter()
        .filter(|item| matches!(item, BatchCommitItem::Applied(_)))
        .count() as u32)
}

/// Read every candidate once and keep the notes whose embeds follow a moved
/// asset: a note referencing several moved assets gets selected once. This is
/// only a filter for the batch, which re-reads and re-rewrites under lock.
fn scan_moved_embed_candidates(
    candidates: &[String],
    vault_root: &Path,
    moved: &[(String, String)],
) -> Vec<PathBuf> {
    // The vault can hold one file under several keys (relative and absolute
    // spellings); the batch rejects duplicate targets, so resolve and dedupe.
    let mut unique: Vec<PathBuf> = candidates
        .iter()
        .map(|note_path| match VaultPath::new(note_path) {
            Ok(vp) => vp.to_fs_path(vault_root),
            Err(_) => PathBuf::from(note_path),
        })
        .map(|path| basalt_types::path_utils::canonicalize(&path).unwrap_or(path))
        .collect();
    unique.sort();
    unique.dedup();

    let mut matching: Vec<PathBuf> = Vec::new();
    for note_fs in unique {
        let Ok(content) = std::fs::read_to_string(&note_fs) else {
            continue;
        };
        if rewrite_moved_embeds(&content, moved).is_some() {
            matching.push(note_fs);
        }
    }
    matching
}

/// Apply every moved asset rename to `content`; `None` when nothing matched.
fn rewrite_moved_embeds(content: &str, moved: &[(String, String)]) -> Option<String> {
    use basalt_parser::link_rewrite::{rewrite_wikilinks_asset, AssetRename};

    let mut next = content.to_string();
    for (old_path, new_path) in moved {
        let old_target = strip_asset_ext(Path::new(old_path));
        let new_target = strip_asset_ext(Path::new(new_path));
        if !next.contains(&format!("![[{}", old_target)) {
            continue;
        }
        next = rewrite_wikilinks_asset(
            &next,
            &AssetRename::new(old_target.as_ref(), new_target.as_ref()),
        );
    }
    (next != content).then_some(next)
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
    let (_target_dir, file_path, file_name) =
        basalt_types::path_utils::resolve_creation_path(parent_dir, None, name, false)?;

    if file_path.exists() {
        return Err(AppError::Validation(format!("'{name}' already exists")));
    }

    ensure_inside_vault(&file_path, &vault_root)?;

    // Through the write lane like every save (ExpectedAbsent closes the
    // exists-check race): atomic write, vault+search indexes, vault-db row
    // with its stamp, body bump. No recovery capture — creation flows keep
    // their previous no-capture behavior via this helper.
    let session = state.session()?;
    let lock = session.note_write_lock(&file_path);
    let st = crate::core::write_choke::WriteState::from_session(&session);
    let content = content.to_string();
    let outcome = st.commit(
        &lock,
        crate::core::write_lane::CommitRequest::new(
            file_path,
            crate::core::write_choke::ExpectedRev::Absent,
            false,
            crate::core::write_lane::IndexPolicy::Note,
        ),
        |_existing| Ok(content),
    )?;

    let clean_name = file_name.trim_end_matches(".md").to_string();
    Ok((outcome.relative_path, clean_name))
}

#[cfg(test)]
#[path = "common_tests.rs"]
pub(crate) mod tests;

/// Ignored 25k-note timing probes for ADR-0143; see the module docs for the
/// exact release-mode command.
#[cfg(test)]
#[path = "write_lane_probes.rs"]
mod write_lane_probes;

#[cfg(test)]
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
