//! Read/write choke point for markdown files.  This is the WRITE CHOKE POINT
//! for editor autosaves (see `common` module header for the full contract).
//!
//! Heavy mutations (create, rename, delete, move, assets) live in sibling
//! modules: `notes`, `folders`, `assets`.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_vault::asset_index::{compute_md5, compute_md5_bytes};
use serde::Serialize;

use crate::app_state::AppState;
use crate::core::session::{
    format_fingerprint, md5_hex, saved_text_fingerprint, saved_text_fingerprint_parts, CachedNote,
    VaultSession, BODY_CACHE_MAX_NOTE_BYTES,
};
use crate::error::{AppError, AppResult};

use super::args::ExpectedRev;
use super::common::{
    canonical_vault_path, ensure_inside_vault, relative_vault_path, resolve_md_path,
    resolve_vault_path,
};
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{BinaryAssetRequest, CommitRequest, IndexPolicy};
use crate::ipc::contract::BinaryBodyBytes;
use basalt_vault::linter::{lint_note, LintOptions};

/// Result of duplicating a vault file (`<stem> copy[.<ext>]` or `copy N`).
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct DuplicateFileResult {
    /// Vault-relative path of the duplicated file.
    pub path: String,
    /// Filename of the duplicated file.
    pub name: String,
}

/// Result of opening a note alongside its content MD5 revision (`rev`).
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct OpenNoteResult {
    /// Note UTF-8 contents.
    pub content: String,
    /// Deterministic MD5 hex digest of `content.as_bytes()`.
    pub rev: String,
}

/// Metadata side of the fused note open payload: MD5 `rev`, saved-text
/// fingerprint matching the renderer reference, and persisted per-file view
/// state. The note body travels as raw UTF-8 bytes alongside.
#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct OpenNoteBundleResult {
    pub rev: String,
    pub view_state: Option<String>,
    /// Saved-text fingerprint (`length:fnv1aHex:sample` over UTF-16 units).
    pub fingerprint: String,
}

/// Result of a CAS note write, carrying the post-lint content and updated `rev`.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct SaveNoteResult {
    /// Exact UTF-8 contents written to disk (may differ from input after linting).
    pub content: String,
    /// Deterministic MD5 hex digest of `content.as_bytes()`.
    pub rev: String,
}

/// Result of saving a collision-safe `<stem> conflict[ N].md` sibling copy.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct SaveConflictCopyResult {
    /// Vault-relative path of the conflict copy.
    pub path: String,
    /// Filename of the conflict copy.
    pub name: String,
    /// Deterministic MD5 hex digest of the conflict copy bytes.
    pub rev: String,
}

fn split_stem_and_suffix(file_name: &str) -> (&str, &str) {
    let suffix = basalt_types::path_utils::leaf_suffix(file_name);
    if !suffix.is_empty() {
        return (&file_name[..file_name.len() - suffix.len()], suffix);
    }
    if let Some(dot) = file_name.rfind('.') {
        if dot > 0 {
            return (&file_name[..dot], &file_name[dot..]);
        }
    }
    (file_name, "")
}

fn next_sibling_copy_path(
    parent: &Path,
    file_name: &str,
    label: &str,
    default_suffix: &str,
) -> AppResult<(String, PathBuf)> {
    let (stem, raw_suffix) = split_stem_and_suffix(file_name);
    let suffix = if raw_suffix.is_empty() {
        default_suffix
    } else {
        raw_suffix
    };
    let candidate_name = format!("{stem} {label}{suffix}");
    let dst_abs = parent.join(&candidate_name);
    if !dst_abs.exists() {
        return Ok((candidate_name, dst_abs));
    }
    for index in 2u32..=9999 {
        let next_name = format!("{stem} {label} {index}{suffix}");
        let next_abs = parent.join(&next_name);
        if !next_abs.exists() {
            return Ok((next_name, next_abs));
        }
    }
    Err(AppError::Other(format!("too many copies of '{file_name}'")))
}

/// Duplicate any vault file (Markdown, Canvas, `.base`, PDF, images, etc.) in the
/// same folder with collision-safe `<stem> copy[.<ext>]` / `copy N` naming.
///
/// Text leaves and binary attachments both commit through the write lane
/// (per-path lock, atomic write, self-write suppression, vault/VaultDb/index
/// updates, revision bumps and Base notification). Binary bytes use
/// [`WriteState::commit_asset_bytes`], which shares the canonical asset tail.
pub fn duplicate_file(path: String, state: &AppState) -> AppResult<DuplicateFileResult> {
    let vault_root = canonical_vault_path(state)?;
    let src_abs = resolve_vault_path(&path, state)?;
    if !src_abs.exists() {
        return Err(AppError::Io(format!(
            "failed to resolve path: {}",
            std::io::Error::from(std::io::ErrorKind::NotFound)
        )));
    }
    if src_abs.is_dir() {
        return Err(AppError::Validation(
            "cannot duplicate a folder".to_string(),
        ));
    }

    let parent = src_abs
        .parent()
        .ok_or_else(|| AppError::Validation("invalid parent directory".to_string()))?;
    let file_name = src_abs
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| AppError::Validation("invalid file name".to_string()))?;
    let (candidate_name, dst_abs) = next_sibling_copy_path(parent, file_name, "copy", "")?;

    ensure_inside_vault(&dst_abs, &vault_root)?;
    let src_rel = relative_vault_path(&src_abs, &vault_root)?;

    let session = state.session()?;
    let lock = session.note_write_lock(&dst_abs);
    let st = WriteState::from_session(&session);
    let bytes = std::fs::read(&src_abs)
        .map_err(|error| AppError::Io(format!("failed to read source file: {error}")))?;

    let dst_rel = match String::from_utf8(bytes) {
        Ok(content) => {
            let is_note = basalt_types::is_note_path(&dst_abs)
                && basalt_types::sniff_content(content.as_bytes())
                    == basalt_types::ContentKind::Text;
            let index = if is_note {
                IndexPolicy::Note
            } else {
                IndexPolicy::AssetOnly
            };
            // `Absent` closes the name-choice race: a concurrent duplicate that
            // lost the name gets a conflict instead of silently overwriting.
            let mut req = CommitRequest::new(dst_abs.clone(), ExpectedRev::Absent, false, index);
            req.touch_timestamps = is_note;
            req.cache_body = is_note;
            st.commit(&lock, req, |_existing| Ok(content))?
                .relative_path
        }
        Err(error) => {
            // Binary leaf: exact bytes, never lossy text. The lane owns the
            // atomic write and the asset/VaultDb/revision/Base tail.
            let bytes = error.into_bytes();
            let req = BinaryAssetRequest::new(dst_abs.clone())
                .expected(ExpectedRev::Absent)
                .noun("file");
            st.commit_asset_bytes(&lock, req, &bytes)?.relative_path
        }
    };

    if let Some(db) = state.current_workspace_db() {
        if let Err(error) = db.insert_duplicate_in_folder_view(&src_rel, &dst_rel) {
            tracing::warn!(
                src = %src_rel,
                dst = %dst_rel,
                %error,
                "failed to update folder_view manual_order for duplicated file"
            );
        }
    }

    Ok(DuplicateFileResult {
        path: dst_rel,
        name: candidate_name,
    })
}

fn canonical_lock_key(path: &Path, vault_root: &Path) -> AppResult<PathBuf> {
    if path.exists() {
        let canonical = basalt_types::path_utils::canonicalize(path)
            .map_err(|e| AppError::Io(format!("failed to resolve path: {e}")))?;
        ensure_inside_vault(&canonical, vault_root)?;
        return Ok(canonical);
    }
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
    let resolved = canonical_ancestor.join(suffix);
    if resolved.starts_with(vault_root) {
        Ok(resolved)
    } else {
        Err(AppError::Validation(
            "path is outside the current vault".to_string(),
        ))
    }
}

fn resolve_note_target_path_in(
    path: &str,
    state: &AppState,
    vault_root: &Path,
) -> AppResult<PathBuf> {
    let abs = resolve_vault_path(path, state)?;
    if !crate::core::workspace::is_recovery_text_leaf(path) {
        return Err(AppError::Validation(
            "only .md, .canvas, .excalidraw and .base files are supported".to_string(),
        ));
    }
    canonical_lock_key(&abs, vault_root)
}

fn resolve_note_target_path(path: &str, state: &AppState) -> AppResult<PathBuf> {
    let vault_root = canonical_vault_path(state)?;
    resolve_note_target_path_in(path, state, &vault_root)
}

/// Resolve the cache key a note open reads and stores under: direct
/// recovery-leaf spellings keep their own key; everything else canonicalizes
/// through the resolved markdown path so stem lookups share one cache entry.
fn open_note_rel_key(path: &str, state: &AppState) -> AppResult<String> {
    let vault_root = canonical_vault_path(state)?;
    match basalt_types::VaultPath::new(path) {
        Ok(vp) if crate::core::workspace::is_recovery_text_leaf(vp.as_str()) => Ok(vp.into_inner()),
        _ => {
            let abs = resolve_md_path(path, state)?;
            Ok(relative_vault_path(&abs, &vault_root).unwrap_or_else(|_| path.replace('\\', "/")))
        }
    }
}

/// Read a markdown file from disk synchronously. Fast-path: canonicalizing and
/// reading a markdown file takes <40µs on disk, so avoiding Tokio's spawn_blocking
/// eliminates threadpool queueing and context-switch latency under background load.
pub fn open_note(state: &AppState, args: crate::commands::args::PathArgs) -> AppResult<String> {
    let path = args.path;
    if path.starts_with("view://") {
        return Ok(String::new());
    }
    let session = state.session()?;
    session.unlinked_search.next();
    let rel_key = open_note_rel_key(&path, state)?;
    if let Some(cached) = session.get_cached_note_arc(&rel_key) {
        return Ok(cached.to_string());
    }

    let abs = resolve_md_path(&path, state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;

    session.cache_note(rel_key, &content);
    Ok(content)
}

/// Read a note together with its deterministic content MD5 revision (`rev`).
/// Reuses `CachedNote.rev` on cache hits (and the revision computed during
/// cache admission on misses) without cloning or re-hashing MD5.
pub fn open_note_with_rev(
    state: &AppState,
    args: crate::commands::args::PathArgs,
) -> AppResult<OpenNoteResult> {
    let path = args.path;
    if path.starts_with("view://") {
        return Ok(OpenNoteResult {
            content: String::new(),
            rev: compute_md5(b""),
        });
    }
    let session = state.session()?;
    session.unlinked_search.next();
    let rel_key = open_note_rel_key(&path, state)?;
    if let Some(cached) = session.get_cached_note_entry(&rel_key) {
        return Ok(OpenNoteResult {
            content: cached.content.to_string(),
            rev: cached.rev_hex(),
        });
    }

    let abs = resolve_md_path(&path, state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    let note = session.cache_note(rel_key, &content);
    Ok(OpenNoteResult {
        content,
        rev: note.rev_hex(),
    })
}

/// Cold bundle read: compute `rev` + saved-text fingerprint once while the
/// bytes are in hand and cache them together with the shared body.
fn read_bundle_from_disk(
    session: &VaultSession,
    rel_key: &str,
    abs: &Path,
) -> AppResult<(String, String, BinaryBodyBytes)> {
    let bytes =
        std::fs::read(abs).map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    let content = std::str::from_utf8(&bytes)
        .map_err(|e| AppError::Io(format!("failed to read file: {e}")))?;
    let rev = compute_md5_bytes(&bytes);
    let fingerprint = saved_text_fingerprint_parts(content);
    let rev_hex = md5_hex(&rev);
    let fingerprint_string = format_fingerprint(fingerprint);
    if content.len() > BODY_CACHE_MAX_NOTE_BYTES {
        session.invalidate_cached_note(rel_key);
        return Ok((rev_hex, fingerprint_string, BinaryBodyBytes::from(bytes)));
    }
    let content_arc: Arc<str> = Arc::from(content);
    session.cache_cached_note(
        rel_key.to_string(),
        CachedNote {
            content: Arc::clone(&content_arc),
            rev,
            fingerprint,
        },
    );
    Ok((
        rev_hex,
        fingerprint_string,
        BinaryBodyBytes::from(content_arc),
    ))
}

/// Read note metadata (`rev` + saved-text fingerprint + Moka-cached per-file
/// view state) and the raw UTF-8 body bytes in one binary-body IPC call.
/// Cache hits borrow the cached metadata and `Arc<str>` body without
/// rehashing; invalid UTF-8/file failures stay coded errors instead of silent
/// replacement.
pub fn open_note_bundle(
    state: &AppState,
    args: crate::commands::args::PathArgs,
) -> AppResult<(OpenNoteBundleResult, BinaryBodyBytes)> {
    let path = args.path;
    let (lookup_key, rev, fingerprint, body) = if path.starts_with("view://") {
        (
            path.clone(),
            compute_md5(b""),
            saved_text_fingerprint(""),
            BinaryBodyBytes::Owned(Vec::new()),
        )
    } else {
        let session = state.session()?;
        session.unlinked_search.next();
        let rel_key = open_note_rel_key(&path, state)?;
        let (rev, fingerprint, body) = if let Some(cached) = session.get_cached_note_entry(&rel_key)
        {
            (
                cached.rev_hex(),
                cached.fingerprint_string(),
                BinaryBodyBytes::from(cached.content),
            )
        } else {
            let abs = resolve_md_path(&path, state)?;
            read_bundle_from_disk(&session, &rel_key, &abs)?
        };
        (rel_key, rev, fingerprint, body)
    };
    // Look view state up under the same resolved key the note cache uses so
    // stem/possibly non-normalized spellings hit the persisted entry.
    let view_state = crate::commands::workspace::get_file_view_state(lookup_key, state)
        .ok()
        .flatten();
    Ok((
        OpenNoteBundleResult {
            rev,
            view_state,
            fingerprint,
        },
        body,
    ))
}

/// Write content to a markdown file and re-index it in the vault.
/// Save a markdown file — the WRITE CHOKE POINT for editor autosaves
/// (ADR-011 follow-up: single source of truth for file changes).
///
/// Contract:
///   - Registers the path as a SELF-WRITE before touching disk, so the OS
///     watcher consumes the marker and stays silent: no duplicate events,
///     no search reindex churn from the watcher path.
///   - Updates the vault cache and search index directly (the index update
///     is in-memory; commit policy is owned by the search layer).
///   - Emits NOTHING: the frontend initiated this write and already knows.
///     `vault://file-changed` therefore means "changed by something OTHER
///     than the app" — the contract graph view and plugins will rely on.
pub fn save_note(path: String, content: String, state: &AppState) -> AppResult<String> {
    write_note(&path, &content, &state)
}

/// Save a note guarded by per-note `expected_rev` compare-and-swap.
pub fn save_note_with_rev(
    state: &AppState,
    args: crate::commands::args::SaveNoteWithRevArgs,
) -> AppResult<SaveNoteResult> {
    let session = state.session()?;
    // `VaultSession.path` is canonical by construction; resolve the target
    // once and pass both canonical paths through the lane so the commit tail
    // never re-canonicalizes them.
    let vault_root = session.path.clone();
    let abs = resolve_note_target_path_in(&args.path, state, &vault_root)?;
    if abs.is_dir() {
        return Err(AppError::Validation(
            "cannot save over a directory".to_string(),
        ));
    }
    let relative_path = relative_vault_path(&abs, &vault_root)?;
    let lock = session.note_write_lock_canonical(abs.clone());

    // Lint stays adapter-side: the post-lint bytes are what the lane
    // persists, and the lane returns the revision of those persisted bytes
    // (post-lint rev continuity for the next CAS save).
    let opts = lint_options_from_state(state);
    let written = lint_note(&args.content, &opts).into_owned();

    // The note wire is two-state (null == expected-absent); map it onto the
    // shared three-state expectation without changing the wire.
    let expected = match &args.expected_rev {
        Some(rev) => ExpectedRev::Rev(rev.clone()),
        None => ExpectedRev::Absent,
    };
    let st = WriteState::from_session(&session);
    let mut req = CommitRequest::new(
        abs.clone(),
        expected,
        args.force == Some(true),
        IndexPolicy::Note,
    )
    .recovery(super::recovery::REASON_EDITED)
    .resolved(abs.clone(), relative_path.clone());
    req.touch_timestamps = true;
    req.cache_body = true;
    let outcome = st.commit(&lock, req, |_existing| Ok(written.clone()));
    let outcome = match outcome {
        Ok(outcome) => outcome,
        Err(AppError::Conflict(_)) => {
            // Preserve the conflict cache invalidation: the cached body may
            // now disagree with disk, so drop it (and bump body revision,
            // as `invalidate_cached_note` always has on this path).
            session.invalidate_cached_note(&relative_path);
            // Keep the note-specific conflict wording; file existence after
            // the refused commit reconstructs which case fired.
            let expected_present = args.expected_rev.is_some();
            let disk_present = abs.exists();
            let reason = match (expected_present, disk_present) {
                (true, false) => {
                    format!("note was deleted on disk before save: {relative_path}")
                }
                (false, true) => format!(
                    "note already exists on disk without matching revision: {relative_path}"
                ),
                _ => format!("note changed on disk before save: {relative_path}"),
            };
            return Err(AppError::Conflict(reason));
        }
        Err(other) => return Err(other),
    };
    Ok(SaveNoteResult {
        content: outcome.content,
        rev: outcome.rev,
    })
}

/// Write unsaved editor content to a collision-safe `<stem> conflict[ N].md` sibling copy.
pub fn save_conflict_copy(
    state: &AppState,
    args: crate::commands::args::SaveNoteArgs,
) -> AppResult<SaveConflictCopyResult> {
    let src_abs = resolve_note_target_path(&args.path, state)?;
    if src_abs.is_dir() {
        return Err(AppError::Validation(
            "cannot save conflict copy of a directory".to_string(),
        ));
    }
    let vault_root = canonical_vault_path(state)?;
    let parent = src_abs
        .parent()
        .ok_or_else(|| AppError::Validation("invalid parent directory".to_string()))?;
    let file_name = src_abs
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| AppError::Validation("invalid file name".to_string()))?;

    let session = state.session()?;
    let lock = session.note_write_lock(&src_abs);
    let _guard = lock.lock();

    let (candidate_name, dst_abs) = next_sibling_copy_path(parent, file_name, "conflict", ".md")?;
    ensure_inside_vault(&dst_abs, &vault_root)?;
    // The src lock above serializes sibling-name choice; the lane takes the
    // destination's own lock for the write itself.
    let dst_lock = session.note_write_lock(&dst_abs);
    let dst_rel = commit_note_bytes(&dst_abs, &args.content, state, None, &dst_lock)?;
    let rev = compute_md5(args.content.as_bytes());
    Ok(SaveConflictCopyResult {
        path: dst_rel,
        name: candidate_name,
        rev,
    })
}

/// Overwrite an existing note (or create it at a resolved path).
pub(crate) fn write_note(path: &str, content: &str, state: &AppState) -> AppResult<String> {
    let abs = resolve_md_path(path, state)?;
    write_note_resolved(abs, content, state, Some(super::recovery::REASON_EDITED))
}

/// Restore a recovery version over the note at `path`, creating any missing
/// parent folders first. The restore itself is recorded by the caller.
pub(crate) fn write_recovery_version(
    path: &str,
    content: &str,
    state: &AppState,
) -> AppResult<String> {
    let abs = super::common::resolve_vault_path(path, state)?;
    if abs
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
        != Some("md")
    {
        return Err(AppError::Validation(
            "only markdown files can be restored".to_string(),
        ));
    }
    let vault_root = super::common::canonical_vault_path(state)?;
    super::common::ensure_inside_vault(&abs, &vault_root)?;
    write_note_resolved(abs, content, state, None)
}

fn write_note_resolved(
    abs: PathBuf,
    content: &str,
    state: &AppState,
    recovery_reason: Option<&'static str>,
) -> AppResult<String> {
    let vault_root = canonical_vault_path(state)?;
    let key = canonical_lock_key(&abs, &vault_root)?;
    let lock = state.note_write_lock(&key)?;
    write_note_locked(&key, content, state, recovery_reason, &lock)
}

fn lint_options_from_state(state: &AppState) -> LintOptions {
    // Look up the 5 booleans directly (vault tier first, then app tier)
    // instead of cloning both settings maps into an `effective_settings`
    // HashMap on every save.
    let get = |name: &str| -> bool {
        if let Some(value) = state.vault_settings.read().get(name) {
            return value.as_bool().unwrap_or(false);
        }
        state
            .config
            .read()
            .settings
            .get(name)
            .and_then(|value| value.as_bool())
            .unwrap_or(false)
    };
    LintOptions {
        trailing_whitespace: get("lintTrailingWhitespace"),
        collapse_blank_lines: get("lintCollapseBlankLines"),
        heading_spacing: get("lintHeadingSpacing"),
        list_markers: get("lintListMarkers"),
        yaml_sort: get("lintYamlSort"),
    }
}

/// Legacy blind note write (`save_note`/`write_file`, recovery restore):
/// lint adapter-side, then an explicit Blind lane commit — behavior
/// unchanged (no revision check), now through the one lane tail.
fn write_note_locked(
    abs: &Path,
    content: &str,
    state: &AppState,
    recovery_reason: Option<&'static str>,
    lock: &std::sync::Arc<parking_lot::Mutex<()>>,
) -> AppResult<String> {
    let opts = lint_options_from_state(state);
    let written = lint_note(content, &opts).into_owned();
    commit_note_bytes(abs, &written, state, recovery_reason, lock)?;
    Ok(written)
}

fn commit_note_bytes(
    abs: &Path,
    content: &str,
    state: &AppState,
    recovery_reason: Option<&'static str>,
    lock: &std::sync::Arc<parking_lot::Mutex<()>>,
) -> AppResult<String> {
    let session = state.session()?;
    let st = WriteState::from_session(&session);
    let content_owned = content.to_string();
    let mut req = CommitRequest::new(abs.to_path_buf(), ExpectedRev::Blind, false, IndexPolicy::Note);
    if let Some(reason) = recovery_reason {
        req = req.recovery(reason);
    }
    // Tree payloads carry mtime/ctime and this twin caches the body, as
    // before; the lane also registers missing parent folders itself.
    req.touch_timestamps = true;
    req.cache_body = true;
    let outcome = st.commit(&lock, req, |_existing| Ok(content_owned))?;
    Ok(outcome.relative_path)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;

    #[test]
    fn missing_restore_parents_identifies_uncreated_folders_inside_the_vault() {
        let vault = tempfile::tempdir().expect("tempdir");
        let file = vault.path().join("nested/folder/note.md");

        let missing = crate::commands::common::missing_restore_parents(&file, vault.path())
            .expect("find missing parents");

        assert_eq!(
            missing,
            vec![
                vault.path().join("nested"),
                vault.path().join("nested/folder")
            ]
        );
    }

    #[test]
    fn write_note_reads_lint_options_from_in_memory_config() {
        let (_root, state) = crate::commands::common::tests::temp_vault();

        // Default: no save-time edits at all.
        let written = write_note("a.md", "hello \nworld", &state).expect("write note");
        assert_eq!(written, "hello \nworld");

        // Explicit opt-in: 1 trailing space stripped (2+ is a hard break).
        state
            .config
            .write()
            .settings
            .insert("lintTrailingWhitespace".into(), serde_json::json!(true));

        let written = write_note("a.md", "hello \nworld", &state).expect("write note");
        assert_eq!(written, "hello\nworld");
    }

    #[test]
    fn duplicate_file_copies_any_file_with_collision_safe_names_and_updates_indexes() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/alpha.md"), "# Alpha").unwrap();
        std::fs::write(root.join("docs/board.canvas"), "{}").unwrap();
        std::fs::write(root.join("docs/docs.base"), "views:\n  - name: Grid\n    type: cards\n").unwrap();
        std::fs::write(root.join("docs/report.pdf"), b"%PDF-1.4\n\x00\xff").unwrap();
        std::fs::write(root.join("docs/arch.excalidraw.md"), "# Excalidraw").unwrap();

        {
            let session = state.session().unwrap();
            let mut vault = session.vault.write();
            vault.add_note("docs/alpha.md", "# Alpha");
            vault.add_note("docs/board.canvas", "{}");
            vault.add_note("docs/arch.excalidraw.md", "# Excalidraw");
            if let Some(info) = basalt_vault::build_asset_info(&root.join("docs/docs.base"), &root) {
                vault.upsert_asset(info);
            }
            if let Some(info) = basalt_vault::build_asset_info(&root.join("docs/report.pdf"), &root) {
                vault.upsert_asset(info);
            }
        }

        state
            .current_workspace_db()
            .unwrap()
            .patch_folder_view_state(&crate::workspace::FolderViewStatePatch {
                path: "docs".to_string(),
                sort: Some(basalt_folder_view::FolderViewSort {
                    field: basalt_folder_view::FolderViewSortField::Manual,
                    direction: basalt_folder_view::SortDirection::Asc,
                }),
                manual_order: Some(vec![
                    "docs/alpha.md".to_string(),
                    "docs/report.pdf".to_string(),
                ]),
                ..Default::default()
            })
            .unwrap();

        {
            let session = state.session().unwrap();
            let vault = session.vault.read();
            session
                .query_base_window(
                    &vault,
                    "docs/docs.base",
                    "views:\n  - name: Grid\n    type: cards\n",
                    None,
                    None,
                    0,
                    50,
                )
                .expect("seed base session");
        }

        let md1 = duplicate_file("docs/alpha.md".to_string(), &state).expect("dup md 1");
        assert_eq!(md1.path, "docs/alpha copy.md");
        assert_eq!(md1.name, "alpha copy.md");
        assert_eq!(std::fs::read_to_string(root.join(&md1.path)).unwrap(), "# Alpha");

        let md2 = duplicate_file("docs/alpha.md".to_string(), &state).expect("dup md 2");
        assert_eq!(md2.path, "docs/alpha copy 2.md");

        let canvas = duplicate_file("docs/board.canvas".to_string(), &state).expect("dup canvas");
        assert_eq!(canvas.path, "docs/board copy.canvas");

        let base = duplicate_file("docs/docs.base".to_string(), &state).expect("dup base");
        assert_eq!(base.path, "docs/docs copy.base");

        let pdf = duplicate_file("docs/report.pdf".to_string(), &state).expect("dup pdf");
        assert_eq!(pdf.path, "docs/report copy.pdf");
        assert_eq!(std::fs::read(root.join(&pdf.path)).unwrap(), b"%PDF-1.4\n\x00\xff");

        let excalidraw = duplicate_file("docs/arch.excalidraw.md".to_string(), &state).expect("dup excalidraw");
        assert_eq!(excalidraw.path, "docs/arch copy.excalidraw.md");

        let session = state.session().unwrap();
        let vault = session.vault.read();
        assert!(vault.metadata("docs/alpha copy.md").is_some());
        assert!(vault.metadata("docs/board copy.canvas").is_some());
        assert!(vault.asset_index.get("docs/docs copy.base").is_some());
        assert!(vault.asset_index.get("docs/report copy.pdf").is_some());
        drop(vault);
        let db = crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
            .expect("vault db opens");
        let stamps = db.get_all_stamps().unwrap();
        assert_eq!(
            stamps.get("docs/report copy.pdf"),
            basalt_vault::indexer::file_stamp(&root.join("docs/report copy.pdf")).as_ref(),
            "binary duplication persists the asset stamp through the write lane"
        );
        let mut reloaded = basalt_vault::Vault::new();
        db.populate_vault(&mut reloaded).expect("hydrate vault db");
        assert!(
            reloaded.asset_index.get("docs/report copy.pdf").is_some(),
            "binary duplication persists the asset row through the write lane"
        );
        assert!(
            session
                .base_sessions
                .lock()
                .dirty_paths_for_test()
                .contains(&"docs/report copy.pdf".to_string()),
            "binary duplication notifies cached Base sessions"
        );
        let assets_bytes = std::fs::read(root.join("docs/report copy.pdf")).unwrap();
        assert_eq!(assets_bytes, b"%PDF-1.4\n\x00\xff");

        let folder_state = state
            .current_workspace_db()
            .unwrap()
            .get_folder_view_state("docs")
            .unwrap()
            .unwrap();
        assert_eq!(
            folder_state.manual_order.as_slice(),
            [
                "docs/alpha.md".to_string(),
                "docs/alpha copy 2.md".to_string(),
                "docs/alpha copy.md".to_string(),
                "docs/report.pdf".to_string(),
                "docs/report copy.pdf".to_string(),
                "docs/board copy.canvas".to_string(),
                "docs/docs copy.base".to_string(),
                "docs/arch copy.excalidraw.md".to_string(),
            ]
        );
    }

    #[test]
    fn open_note_with_rev_computes_deterministic_md5_across_cache_and_stem_lookups() {
        let (_root, state) = crate::commands::common::tests::temp_vault();

        let opened = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("open_note_with_rev");
        assert_eq!(opened.content, "See [[b]] and [[b#Heading]].\n");
        assert_eq!(opened.rev, compute_md5(opened.content.as_bytes()));

        // Served from session cache on repeat read and via stem-only lookup.
        let cached = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "a".to_string(),
            },
        )
        .expect("cached open_note_with_rev");
        assert_eq!(cached.content, opened.content);
        assert_eq!(cached.rev, opened.rev);

        let virtual_tab = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "view://graph".to_string(),
            },
        )
        .expect("virtual open_note_with_rev");
        assert_eq!(virtual_tab.content, "");
        assert_eq!(virtual_tab.rev, compute_md5(b""));
    }

    #[test]
    fn open_note_with_rev_reuses_cached_rev_without_rehashing() {
        let (_root, state) = crate::commands::common::tests::temp_vault();
        let session = state.session().unwrap();
        session.body_cache.insert(
            "cached.md".to_string(),
            crate::core::session::CachedNote {
                content: Arc::from("cached body"),
                rev: [0xab; 16],
                fingerprint: (3, 0xaa, 0xbb),
            },
        );
        let opened = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "cached.md".to_string(),
            },
        )
        .expect("cached open_note_with_rev");
        assert_eq!(opened.content, "cached body");
        assert_eq!(opened.rev, md5_hex(&[0xab; 16]));
    }

    #[test]
    fn save_note_with_rev_accepts_matching_rev_and_rejects_stale_or_missing_mismatches() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let initial = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("initial open");

        let saved = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "updated locally\n".to_string(),
                expected_rev: Some(initial.rev.clone()),
                force: None,
            },
        )
        .expect("matching CAS save");
        assert_eq!(saved.content, "updated locally\n");
        assert_eq!(saved.rev, compute_md5(b"updated locally\n"));
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "updated locally\n"
        );

        // External write changes disk without updating caller's expected_rev.
        std::fs::write(root.join("a.md"), "external disk edit\n").unwrap();

        let err = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "stale writer\n".to_string(),
                expected_rev: Some(saved.rev.clone()),
                force: Some(false),
            },
        )
        .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert!(!err.to_string().starts_with("CONFLICT:"), "{err}");
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "external disk edit\n"
        );

        // Conflict invalidated stale body_cache, so open_note_with_rev reads disk.
        let reloaded = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("reload after conflict");
        assert_eq!(reloaded.content, "external disk edit\n");
        assert_eq!(reloaded.rev, compute_md5(b"external disk edit\n"));

        // Missing expected_rev on an existing file fails closed.
        let missing_rev_err = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "blind overwrite\n".to_string(),
                expected_rev: None,
                force: None,
            },
        )
        .expect_err("none expected_rev on existing note must conflict");
        assert!(matches!(missing_rev_err, AppError::Conflict(_)));

        // Deleted file while caller expected an existing rev fails closed.
        std::fs::remove_file(root.join("a.md")).unwrap();
        let deleted_err = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "recreate without force\n".to_string(),
                expected_rev: Some(reloaded.rev),
                force: None,
            },
        )
        .expect_err("deleted note must conflict when expected_rev is Some");
        assert!(matches!(deleted_err, AppError::Conflict(_)));
        assert!(!root.join("a.md").exists());

        // force: true recreates deleted file and refreshes rev + cache.
        let forced = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "forced win\n".to_string(),
                expected_rev: Some("deadbeef".to_string()),
                force: Some(true),
            },
        )
        .expect("forced save succeeds");
        assert_eq!(forced.rev, compute_md5(b"forced win\n"));
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "forced win\n"
        );
    }

    #[test]
    fn save_note_with_rev_preserves_post_lint_rev_continuity() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        state
            .config
            .write()
            .settings
            .insert("lintTrailingWhitespace".into(), serde_json::json!(true));

        let initial = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("initial open");

        let pre_lint = "hello   \nworld \n";
        let first_save = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: pre_lint.to_string(),
                expected_rev: Some(initial.rev),
                force: None,
            },
        )
        .expect("first linted save");

        assert_ne!(first_save.content, pre_lint);
        assert_eq!(first_save.rev, compute_md5(first_save.content.as_bytes()));
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            first_save.content
        );

        // Pre-lint hash must NOT match disk.
        let pre_lint_err = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "next".to_string(),
                expected_rev: Some(compute_md5(pre_lint.as_bytes())),
                force: None,
            },
        )
        .expect_err("pre-lint hash must fail CAS");
        assert!(matches!(pre_lint_err, AppError::Conflict(_)));

        // Post-lint rev returned by first_save succeeds immediately on follow-up save.
        let second_save = save_note_with_rev(
            &state,
            crate::commands::args::SaveNoteWithRevArgs {
                path: "a.md".to_string(),
                content: "second edit\n".to_string(),
                expected_rev: Some(first_save.rev),
                force: None,
            },
        )
        .expect("follow-up save with post-lint rev");
        assert_eq!(second_save.rev, compute_md5(b"second edit\n"));
    }

    #[test]
    fn per_path_write_mutex_serializes_concurrent_cas_and_legacy_writes() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let state = std::sync::Arc::new(state);
        let initial = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("initial open");

        let threads = 8usize;
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(threads));
        let mut handles = Vec::with_capacity(threads);
        for idx in 0..threads {
            let st = std::sync::Arc::clone(&state);
            let bar = std::sync::Arc::clone(&barrier);
            let rev = initial.rev.clone();
            handles.push(std::thread::spawn(move || {
                bar.wait();
                save_note_with_rev(
                    &st,
                    crate::commands::args::SaveNoteWithRevArgs {
                        path: "a.md".to_string(),
                        content: format!("writer-{idx}\n"),
                        expected_rev: Some(rev),
                        force: None,
                    },
                )
            }));
        }

        let mut winners = Vec::new();
        let mut conflicts = 0usize;
        for handle in handles {
            match handle.join().unwrap() {
                Ok(res) => winners.push(res),
                Err(AppError::Conflict(_)) => conflicts += 1,
                Err(other) => panic!("unexpected error: {other}"),
            }
        }
        assert_eq!(winners.len(), 1, "exactly one CAS writer wins");
        assert_eq!(conflicts, threads - 1, "all other CAS writers conflict");
        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            winners[0].content
        );

        // Concurrent legacy save_note calls also serialize cleanly with coherent cache.
        let legacy_barrier = std::sync::Arc::new(std::sync::Barrier::new(threads));
        let mut legacy_handles = Vec::with_capacity(threads);
        for idx in 0..threads {
            let st = std::sync::Arc::clone(&state);
            let bar = std::sync::Arc::clone(&legacy_barrier);
            legacy_handles.push(std::thread::spawn(move || {
                bar.wait();
                save_note("b.md".to_string(), format!("legacy-{idx}\n"), &st).unwrap()
            }));
        }
        for handle in legacy_handles {
            let _ = handle.join().unwrap();
        }
        let disk_b = std::fs::read_to_string(root.join("b.md")).unwrap();
        let reopened_b = open_note_with_rev(
            &state,
            crate::commands::args::PathArgs {
                path: "b.md".to_string(),
            },
        )
        .unwrap();
        assert_eq!(reopened_b.content, disk_b);
        assert_eq!(reopened_b.rev, compute_md5(disk_b.as_bytes()));
    }

    #[test]
    fn save_conflict_copy_creates_collision_safe_siblings_and_handles_compound_and_deleted_notes() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/note.md"), "disk v2").unwrap();
        std::fs::write(root.join("docs/sketch.excalidraw.md"), "sketch disk").unwrap();

        let first = save_conflict_copy(
            &state,
            crate::commands::args::SaveNoteArgs {
                path: "docs/note.md".to_string(),
                content: "my unsaved 1".to_string(),
            },
        )
        .expect("first conflict copy");
        assert_eq!(first.path, "docs/note conflict.md");
        assert_eq!(first.name, "note conflict.md");
        assert_eq!(first.rev, compute_md5(b"my unsaved 1"));
        assert_eq!(
            std::fs::read_to_string(root.join("docs/note conflict.md")).unwrap(),
            "my unsaved 1"
        );
        assert_eq!(
            std::fs::read_to_string(root.join("docs/note.md")).unwrap(),
            "disk v2"
        );

        let second = save_conflict_copy(
            &state,
            crate::commands::args::SaveNoteArgs {
                path: "docs/note.md".to_string(),
                content: "my unsaved 2".to_string(),
            },
        )
        .expect("second conflict copy");
        assert_eq!(second.path, "docs/note conflict 2.md");
        assert_eq!(second.name, "note conflict 2.md");

        let excalidraw = save_conflict_copy(
            &state,
            crate::commands::args::SaveNoteArgs {
                path: "docs/sketch.excalidraw.md".to_string(),
                content: "sketch mine".to_string(),
            },
        )
        .expect("excalidraw conflict copy");
        assert_eq!(excalidraw.path, "docs/sketch conflict.excalidraw.md");

        // Deleted source file still produces a conflict copy.
        std::fs::remove_file(root.join("docs/note.md")).unwrap();
        let third = save_conflict_copy(
            &state,
            crate::commands::args::SaveNoteArgs {
                path: "docs/note.md".to_string(),
                content: "rescued draft".to_string(),
            },
        )
        .expect("conflict copy when original deleted");
        assert_eq!(third.path, "docs/note conflict 3.md");
        assert_eq!(
            open_note_with_rev(
                &state,
                crate::commands::args::PathArgs {
                    path: third.path.clone(),
                },
            )
            .unwrap()
            .rev,
            third.rev
        );

        // Concurrent conflict copies serialize on the source lock with zero clobbering.
        let state = std::sync::Arc::new(state);
        let threads = 4usize;
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(threads));
        let mut handles = Vec::with_capacity(threads);
        for idx in 0..threads {
            let st = std::sync::Arc::clone(&state);
            let bar = std::sync::Arc::clone(&barrier);
            handles.push(std::thread::spawn(move || {
                bar.wait();
                save_conflict_copy(
                    &st,
                    crate::commands::args::SaveNoteArgs {
                        path: "docs/note.md".to_string(),
                        content: format!("race-{idx}"),
                    },
                )
                .unwrap()
            }));
        }
        let mut paths = std::collections::HashSet::new();
        for handle in handles {
            let res = handle.join().unwrap();
            assert!(paths.insert(res.path), "duplicate conflict copy path");
        }
        assert_eq!(paths.len(), threads);
    }

    #[test]
    fn open_note_bundle_returns_metadata_and_raw_utf8_body_from_disk_and_cache() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        state
            .current_workspace_db()
            .unwrap()
            .save_file_view_state("a.md", br#"{"line":7}"#)
            .unwrap();

        let (meta, body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("open_note_bundle");
        let original = "See [[b]] and [[b#Heading]].\n";
        assert_eq!(meta.rev, compute_md5(original.as_bytes()));
        assert_eq!(meta.fingerprint, saved_text_fingerprint(original));
        assert_eq!(meta.view_state.as_deref(), Some(r#"{"line":7}"#));
        assert_eq!(body.as_ref(), original.as_bytes());
        let session = state.session().unwrap();
        assert_eq!(
            session.get_cached_note_arc("a.md").as_deref(),
            Some(original)
        );

        // Cache hit serves the original bytes even after disk changes; stem
        // lookup shares the same cache key.
        std::fs::write(root.join("a.md"), "changed on disk\n").unwrap();
        let (cached_meta, cached_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "a.md".to_string(),
            },
        )
        .expect("cached open_note_bundle");
        assert_eq!(cached_meta.rev, meta.rev);
        assert_eq!(cached_meta.fingerprint, meta.fingerprint);
        assert_eq!(cached_meta.view_state, meta.view_state);
        assert_eq!(cached_body.as_ref(), original.as_bytes());
        let (stem_meta, stem_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "a".to_string(),
            },
        )
        .expect("stem open_note_bundle");
        assert_eq!(stem_meta.rev, meta.rev);
        assert_eq!(stem_meta.fingerprint, meta.fingerprint);
        assert_eq!(
            stem_meta.view_state.as_deref(),
            Some(r#"{"line":7}"#),
            "stem lookup must resolve to the persisted view-state key"
        );
        assert_eq!(stem_body.as_ref(), original.as_bytes());

        // Absolute/non-vault-relative spellings resolve to the same key too.
        let absolute_path = root.join("a.md").to_string_lossy().to_string();
        let (absolute_meta, absolute_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: absolute_path,
            },
        )
        .expect("absolute open_note_bundle");
        assert_eq!(absolute_meta.view_state, meta.view_state);
        assert_eq!(absolute_body.as_ref(), original.as_bytes());

        // Empty notes are valid raw UTF-8 bodies with the empty MD5 revision.
        std::fs::write(root.join("empty.md"), "").unwrap();
        let (empty_meta, empty_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "empty.md".to_string(),
            },
        )
        .expect("empty open_note_bundle");
        assert_eq!(empty_meta.rev, compute_md5(b""));
        assert_eq!(empty_meta.fingerprint, saved_text_fingerprint(""));
        assert!(empty_meta.view_state.is_none());
        assert!(empty_body.is_empty());

        // Non-ASCII Markdown travels as exact UTF-8 bytes, not escaped JSON.
        let unicode = "\u{feff}# Café 日本語 🚀\n\n\"quoted\" \\ slash\r\n";
        std::fs::write(root.join("unicode.md"), unicode).unwrap();
        let (unicode_meta, unicode_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "unicode.md".to_string(),
            },
        )
        .expect("unicode open_note_bundle");
        assert_eq!(unicode_meta.rev, compute_md5(unicode.as_bytes()));
        assert_eq!(unicode_meta.fingerprint, saved_text_fingerprint(unicode));
        assert_eq!(unicode_body.as_ref(), unicode.as_bytes());

        // Virtual tabs carry an empty body and empty MD5, matching open_note.
        let (virtual_meta, virtual_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "view://graph".to_string(),
            },
        )
        .expect("virtual open_note_bundle");
        assert_eq!(virtual_meta.rev, compute_md5(b""));
        assert_eq!(virtual_meta.fingerprint, saved_text_fingerprint(""));
        assert!(virtual_body.is_empty());
    }

    #[test]
    fn open_note_bundle_cache_hit_returns_stored_rev_and_fingerprint_without_rehashing() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        std::fs::write(root.join("cached.md"), "disk body\n").unwrap();
        let session = state.session().unwrap();
        session.body_cache.insert(
            "cached.md".to_string(),
            crate::core::session::CachedNote {
                content: Arc::from("cached body"),
                rev: [0xcd; 16],
                fingerprint: (3, 0xcc, 0xdd),
            },
        );

        let (meta, body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "cached.md".to_string(),
            },
        )
        .expect("cached open_note_bundle");
        assert_eq!(meta.rev, md5_hex(&[0xcd; 16]));
        assert_eq!(meta.fingerprint, format_fingerprint((3, 0xcc, 0xdd)));
        assert_eq!(body.as_ref(), b"cached body");

        // Invalidation drops the cached metadata; the next open recomputes
        // rev + fingerprint from the current disk bytes.
        session.invalidate_cached_note("cached.md");
        let (fresh_meta, fresh_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "cached.md".to_string(),
            },
        )
        .expect("fresh open_note_bundle");
        assert_eq!(fresh_meta.rev, compute_md5(b"disk body\n"));
        assert_eq!(
            fresh_meta.fingerprint,
            saved_text_fingerprint("disk body\n")
        );
        assert_eq!(fresh_body.as_ref(), b"disk body\n");
    }

    #[test]
    fn open_note_bundle_bypasses_cache_for_large_notes_and_reports_coded_errors() {
        let (root, state) = crate::commands::common::tests::temp_vault();
        let large = "a".repeat(crate::core::session::BODY_CACHE_MAX_NOTE_BYTES + 1);
        std::fs::write(root.join("large.md"), &large).unwrap();
        let (large_meta, large_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "large.md".to_string(),
            },
        )
        .expect("large open_note_bundle");
        assert_eq!(large_meta.rev, compute_md5(large.as_bytes()));
        assert_eq!(large_meta.fingerprint, saved_text_fingerprint(&large));
        assert_eq!(large_body.len(), large.len());
        assert_eq!(large_body.as_ref(), large.as_bytes());
        let session = state.session().unwrap();
        assert!(
            session.get_cached_note_arc("large.md").is_none(),
            "notes over the body cache limit must bypass the cache"
        );

        // Cache bypass means the next read observes the disk write.
        std::fs::write(root.join("large.md"), "short replacement\n").unwrap();
        let (replaced_meta, replaced_body) = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "large.md".to_string(),
            },
        )
        .expect("replaced open_note_bundle");
        assert_eq!(replaced_body.as_ref(), b"short replacement\n");
        assert_eq!(replaced_meta.rev, compute_md5(b"short replacement\n"));
        assert_eq!(
            replaced_meta.fingerprint,
            saved_text_fingerprint("short replacement\n")
        );
        assert_ne!(replaced_meta.rev, large_meta.rev);
        assert_ne!(replaced_meta.fingerprint, large_meta.fingerprint);

        // Invalid UTF-8 is a coded error, never lossy replacement.
        std::fs::write(root.join("invalid.md"), [0x66_u8, 0xff, 0xfe]).unwrap();
        let invalid = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "invalid.md".to_string(),
            },
        )
        .expect_err("invalid UTF-8 must fail");
        assert!(matches!(invalid, AppError::Io(_)), "{invalid}");
        assert_eq!(
            crate::ipc::error_code::coded_error_of(&invalid).code,
            basalt_types::ErrorCode::Io
        );

        // Missing files are coded I/O errors too.
        let missing = open_note_bundle(
            &state,
            crate::commands::args::PathArgs {
                path: "missing.md".to_string(),
            },
        )
        .expect_err("missing file must fail");
        assert!(matches!(missing, AppError::Io(_)), "{missing}");
        assert_eq!(
            crate::ipc::error_code::coded_error_of(&missing).code,
            basalt_types::ErrorCode::Io
        );
    }

    #[test]
    fn framed_route_serves_open_note_bundle_as_metadata_json_plus_raw_body() {
        use crate::ipc::frame::{
            decode_frame, encode_frame, DirectFrameKind, FrameIdentity, DIRECT_FRAME_HAS_BINARY,
            DIRECT_FRAME_HAS_JSON,
        };

        struct SessionReset(Option<Arc<crate::core::session::VaultSession>>);
        impl SessionReset {
            fn new() -> Self {
                Self(crate::get_state().session.read().clone())
            }
        }
        impl Drop for SessionReset {
            fn drop(&mut self) {
                *crate::get_state().session.write() = self.0.clone();
            }
        }

        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let (root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let epoch = crate::get_state().session_epoch();
        let id = FrameIdentity {
            request_id: 73,
            core_instance_id: epoch.core_instance_id,
            vault_epoch: epoch.vault_epoch,
        };
        let request = |path: &str| {
            let json = serde_json::to_vec(&serde_json::json!({
                "command": "open_note_bundle",
                "args": { "path": path },
            }))
            .unwrap();
            encode_frame(DirectFrameKind::Request, id, Some(&json), None)
        };

        let reply = rt.block_on(crate::commands::route_framed(&request("a.md")));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(
            decoded.flags,
            DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY
        );
        assert_eq!(decoded.identity, id);
        let metadata: serde_json::Value = serde_json::from_slice(decoded.json.unwrap()).unwrap();
        let expected = b"See [[b]] and [[b#Heading]].\n";
        assert_eq!(metadata["rev"], serde_json::json!(compute_md5(expected)));
        assert_eq!(
            metadata["fingerprint"],
            serde_json::json!(saved_text_fingerprint(
                std::str::from_utf8(expected).unwrap()
            ))
        );
        assert!(metadata.get("content").is_none());
        assert!(metadata.get("viewState").is_some());
        assert_eq!(decoded.binary, expected);

        let reply = rt.block_on(crate::commands::route_framed(&request("missing.md")));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        let error: serde_json::Value = serde_json::from_slice(decoded.json.unwrap()).unwrap();
        assert_eq!(error["code"], "io");

        // Large bodies survive the metadata+raw-body frame encode intact.
        let large: String = (0..20_000)
            .map(|i| format!("line {i}: lorem ipsum dolor sit amet\n"))
            .collect();
        assert!(large.len() > crate::core::session::BODY_CACHE_MAX_NOTE_BYTES);
        std::fs::write(root.join("large.md"), &large).unwrap();
        let reply = rt.block_on(crate::commands::route_framed(&request("large.md")));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(
            decoded.flags,
            DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY
        );
        assert_eq!(decoded.binary, large.as_bytes());
        let metadata: serde_json::Value = serde_json::from_slice(decoded.json.unwrap()).unwrap();
        assert_eq!(
            metadata["rev"],
            serde_json::json!(compute_md5(large.as_bytes()))
        );

        crate::ipc::trace::set_enabled(true);
        crate::ipc::trace::drain();
        let reply = rt.block_on(crate::commands::route_framed(&request("large.md")));
        assert_eq!(decode_frame(&reply).unwrap().kind, DirectFrameKind::Response);
        let spans = crate::ipc::trace::drain();
        crate::ipc::trace::set_enabled(false);
        let span = spans
            .iter()
            .find(|span| span.cmd == "open_note_bundle")
            .expect("open_note_bundle trace span");
        assert_eq!(span.payload_format, "binary");
        assert_eq!(span.payload_bytes, large.len());
        assert!(span.rust_total_us >= span.disk_io_us);
        assert!(span.rust_total_us >= span.serialize_us);
        assert_eq!(span.lock_wait_us, 0);
        assert_eq!(span.parse_us, 0);
    }
}
