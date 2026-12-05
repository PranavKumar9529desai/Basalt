use std::time::{SystemTime, UNIX_EPOCH};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::resolve_vault_path;
use diff::build_diff;
pub use diff::RecoveryDiff;

mod diff;
mod restore;
#[cfg(test)]
mod tests;

pub use crate::core::workspace::{
    is_recovery_text_leaf, RECOVERY_DIFF_LIMIT, RECOVERY_INTERVAL_MS,
};
/// How long versions are kept before the purge reclaims them.
pub const RECOVERY_KEEP_SECS: u64 = 7 * 24 * 60 * 60;

pub const REASON_EDITED: &str = crate::core::workspace::REASON_EDITED;
pub const REASON_RESTORED: &str = crate::core::workspace::REASON_RESTORED;

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn workspace_db(state: &AppState) -> AppResult<crate::core::workspace::WorkspaceDb> {
    state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("no workspace database installed".to_string()))
}

pub fn list_recovery_files(state: &AppState) -> AppResult<Vec<String>> {
    let db = workspace_db(state)?;
    db.list_recovery_files()
        .map_err(|error| AppError::Other(error.to_string()))
}

pub fn list_recovery_versions(
    path: String,
    state: &AppState,
) -> AppResult<Vec<crate::core::workspace::RecoveryVersion>> {
    let db = workspace_db(state)?;
    db.list_recovery_versions(&path)
        .map_err(|error| AppError::Other(error.to_string()))
}

pub fn get_recovery_version(
    path: String,
    timestamp: u64,
    state: &AppState,
) -> AppResult<Option<String>> {
    let db = workspace_db(state)?;
    db.get_recovery_version(&path, timestamp)
        .map_err(|error| AppError::Other(error.to_string()))
}

pub fn purge_expired_versions(state: &AppState) -> AppResult<usize> {
    let db = workspace_db(state)?;
    db.purge_expired_versions(RECOVERY_KEEP_SECS)
        .map_err(|error| AppError::Other(error.to_string()))
}

/// Store a version inside the throttle window, or queue the leaf for the next
/// window. Identical content never creates a new row. The whole decision
/// (index read, identical check, row write) happens in one transaction.
pub fn capture_recovery_version(
    state: &AppState,
    path: &str,
    content: &str,
    reason: &str,
) -> AppResult<Option<u64>> {
    if !is_recovery_text_leaf(path) {
        return Ok(None);
    }
    let Some(db) = state.current_workspace_db() else {
        return Ok(None);
    };
    db.capture_version(path, content, reason, now_ms(), false)
        .map_err(|error| AppError::Other(error.to_string()))
}

/// Variant of [`capture_recovery_version`] for `spawn_blocking` writers holding
/// a `WriteState` workspace-db handle.
pub(crate) fn capture_recovery_version_on(
    workspace_db: &parking_lot::RwLock<Option<crate::core::workspace::WorkspaceDb>>,
    path: &str,
    content: &str,
    reason: &str,
) -> AppResult<Option<u64>> {
    if !is_recovery_text_leaf(path) {
        return Ok(None);
    }
    let Some(db) = workspace_db.read().clone() else {
        return Ok(None);
    };
    db.capture_version(path, content, reason, now_ms(), false)
        .map_err(|error| AppError::Other(error.to_string()))
}

/// Record whatever the leaves edited inside the throttle window look like now.
/// Marks stay until their capture commits: a leaf whose file cannot be read
/// this time is retried on the next open instead of losing its snapshot.
pub fn flush_recovery_snapshots(state: &AppState) -> AppResult<usize> {
    let Some(db) = state.current_workspace_db() else {
        return Ok(0);
    };
    let pending = db
        .pending_paths()
        .map_err(|error| AppError::Other(error.to_string()))?;
    let mut written = 0;
    for path in pending {
        if !is_recovery_text_leaf(&path) {
            continue;
        }
        let Ok(abs) = resolve_vault_path(&path, state) else {
            continue;
        };
        let Ok(content) = std::fs::read_to_string(&abs) else {
            continue;
        };
        if capture_recovery_version(state, &path, &content, REASON_EDITED)?.is_some() {
            written += 1;
        }
    }
    Ok(written)
}

pub fn restore_recovery_version(path: String, timestamp: u64, state: &AppState) -> AppResult<()> {
    if !is_recovery_text_leaf(&path) {
        return Err(AppError::Validation(
            "only .md, .canvas, .excalidraw, and .base files can be restored".to_string(),
        ));
    }
    let db = workspace_db(state)?;
    let content = db
        .get_recovery_version(&path, timestamp)
        .map_err(|error| AppError::Other(error.to_string()))?
        .ok_or_else(|| AppError::Validation("recovery version not found".to_string()))?;
    // Restoring the content the leaf already holds would bump mtime and reload
    // the surface for nothing; the timeline row would be deduped anyway.
    let abs = resolve_vault_path(&path, state)?;
    let current = std::fs::read_to_string(&abs).ok();
    if current.as_deref() == Some(content.as_str()) {
        return Ok(());
    }
    // An edit saved inside the throttle window exists only on disk (its mark
    // is pending, no row). Overwriting it would destroy the only copy, so it
    // becomes a version first; a failed capture aborts the restore untouched.
    if let Some(current) = current.as_deref() {
        db.capture_version(&path, current, REASON_EDITED, now_ms(), true)
            .map_err(|error| AppError::Other(error.to_string()))?;
    }
    let is_md = abs
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"));
    if is_md {
        super::files::write_recovery_version(&path, &content, state)?;
    } else {
        restore::write_non_md_recovery_version(&path, &content, state)?;
    }
    // The write is the restore. A failed history row costs one timeline entry
    // (the next save captures the content again); it must not tell the user
    // the restore failed after the file is already back.
    if let Err(error) = db.capture_version(&path, &content, REASON_RESTORED, now_ms(), true) {
        eprintln!("[recovery] failed to record restore of {path}: {error}");
    }
    Ok(())
}

/// Unified diff between two stored versions of one note. An absent older
/// timestamp compares against an empty file, so the oldest snapshot still
/// diffs (its content reads as additions).
pub fn diff_recovery_versions(
    state: &AppState,
    args: crate::commands::args::DiffRecoveryArgs,
) -> AppResult<RecoveryDiff> {
    let db = workspace_db(state)?;
    let older = match args.older_timestamp {
        Some(timestamp) => db
            .get_recovery_version(&args.path, timestamp.0)
            .map_err(|error| AppError::Other(error.to_string()))?
            .ok_or_else(|| AppError::Validation("older recovery version not found".to_string()))?,
        None => String::new(),
    };
    let newer = db
        .get_recovery_version(&args.path, args.newer_timestamp.0)
        .map_err(|error| AppError::Other(error.to_string()))?
        .ok_or_else(|| AppError::Validation("newer recovery version not found".to_string()))?;
    Ok(build_diff(&older, &newer))
}
