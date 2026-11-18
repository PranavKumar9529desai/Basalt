use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use similar::{ChangeTag, TextDiff};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::common::resolve_vault_path;

/// Minimum gap between two versions of the same note.
pub const RECOVERY_INTERVAL_MS: u64 = 5 * 60 * 1000;
/// How long versions are kept before the purge reclaims them.
pub const RECOVERY_KEEP_SECS: u64 = 7 * 24 * 60 * 60;
/// Diff rows returned to the renderer; longer diffs are cut, not streamed.
const DIFF_LINE_LIMIT: usize = 4_000;

pub const REASON_EDITED: &str = crate::core::workspace::REASON_EDITED;
pub const REASON_RESTORED: &str = crate::core::workspace::REASON_RESTORED;

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn workspace_db(
    state: &AppState,
) -> AppResult<crate::core::workspace::WorkspaceDb> {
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

/// Store a version inside the throttle window, or queue the note for the next
/// window. Identical content never creates a new row. The whole decision
/// (index read, identical check, row write) happens in one transaction.
pub fn capture_recovery_version(
    state: &AppState,
    path: &str,
    content: &str,
    reason: &str,
) -> AppResult<Option<u64>> {
    let Some(db) = state.current_workspace_db() else {
        return Ok(None);
    };
    db.capture_version(path, content, reason, now_ms(), false)
        .map_err(|error| AppError::Other(error.to_string()))
}

/// Record whatever the notes edited inside the throttle window look like now.
/// Marks stay until their capture commits: a note whose file cannot be read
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

pub fn restore_recovery_version(
    path: String,
    timestamp: u64,
    state: &AppState,
) -> AppResult<()> {
    let db = workspace_db(state)?;
    let content = db
        .get_recovery_version(&path, timestamp)
        .map_err(|error| AppError::Other(error.to_string()))?
        .ok_or_else(|| AppError::Validation("recovery version not found".to_string()))?;
    // Restoring the content the note already holds would bump mtime and reload
    // the editor for nothing; the timeline row would be deduped anyway.
    let abs = resolve_vault_path(&path, state)?;
    if std::fs::read_to_string(&abs).is_ok_and(|current| current == content) {
        return Ok(());
    }
    super::files::write_recovery_version(&path, &content, state)?;
    // The write is the restore. A failed history row costs one timeline entry
    // (the next save captures the content again); it must not tell the user
    // the restore failed after the file is already back.
    if let Err(error) = db.capture_version(&path, &content, REASON_RESTORED, now_ms(), true) {
        eprintln!("[recovery] failed to record restore of {path}: {error}");
    }
    Ok(())
}

#[derive(Debug, PartialEq, Serialize)]
pub struct RecoveryDiff {
    pub lines: Vec<DiffLine>,
    pub truncated: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct DiffLine {
    /// `equal` | `insert` | `delete`.
    pub kind: &'static str,
    pub old_line: Option<u32>,
    pub new_line: Option<u32>,
    pub text: String,
    /// Word-level runs for a delete/insert pair, absent elsewhere.
    pub segments: Option<Vec<DiffSegment>>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct DiffSegment {
    /// `equal` | `insert` | `delete`.
    pub kind: &'static str,
    pub text: String,
}

fn line_text(value: &str) -> String {
    value.trim_end_matches('\n').trim_end_matches('\r').to_string()
}

fn word_segments(
    deleted: &str,
    inserted: &str,
) -> (Vec<DiffSegment>, Vec<DiffSegment>) {
    let diff = TextDiff::from_words(deleted, inserted);
    let mut old_segments = Vec::new();
    let mut new_segments = Vec::new();
    for change in diff.iter_all_changes() {
        let text = change.value().to_string();
        if text.is_empty() {
            continue;
        }
        match change.tag() {
            ChangeTag::Equal => {
                old_segments.push(DiffSegment {
                    kind: "equal",
                    text: text.clone(),
                });
                new_segments.push(DiffSegment {
                    kind: "equal",
                    text,
                });
            }
            ChangeTag::Delete => old_segments.push(DiffSegment {
                kind: "delete",
                text,
            }),
            ChangeTag::Insert => new_segments.push(DiffSegment {
                kind: "insert",
                text,
            }),
        }
    }
    (old_segments, new_segments)
}

/// Above this size a line diff can take longer than a click should wait; the
/// renderer gets an empty (truncated) result instead of a frozen dialog.
const DIFF_INPUT_LIMIT: usize = 256 * 1024;

fn build_diff(older: &str, newer: &str) -> RecoveryDiff {
    if older.len() > DIFF_INPUT_LIMIT || newer.len() > DIFF_INPUT_LIMIT {
        return RecoveryDiff {
            lines: Vec::new(),
            truncated: true,
        };
    }
    let diff = TextDiff::from_lines(older, newer);
    let changes: Vec<_> = diff.iter_all_changes().collect();
    let mut lines = Vec::new();
    let mut index = 0;
    while index < changes.len() {
        let change = changes[index];
        let old_line = change.old_index().map(|line| line as u32 + 1);
        let new_line = change.new_index().map(|line| line as u32 + 1);
        match change.tag() {
            ChangeTag::Equal => lines.push(DiffLine {
                kind: "equal",
                old_line,
                new_line,
                text: line_text(change.value()),
                segments: None,
            }),
            ChangeTag::Delete => {
                let paired = changes
                    .get(index + 1)
                    .filter(|next| next.tag() == ChangeTag::Insert);
                if let Some(insert) = paired {
                    let (old_segments, new_segments) =
                        word_segments(change.value(), insert.value());
                    lines.push(DiffLine {
                        kind: "delete",
                        old_line,
                        new_line: None,
                        text: line_text(change.value()),
                        segments: Some(old_segments),
                    });
                    lines.push(DiffLine {
                        kind: "insert",
                        old_line: None,
                        new_line: insert.new_index().map(|line| line as u32 + 1),
                        text: line_text(insert.value()),
                        segments: Some(new_segments),
                    });
                    index += 2;
                    continue;
                }
                lines.push(DiffLine {
                    kind: "delete",
                    old_line,
                    new_line: None,
                    text: line_text(change.value()),
                    segments: None,
                });
            }
            ChangeTag::Insert => lines.push(DiffLine {
                kind: "insert",
                old_line: None,
                new_line,
                text: line_text(change.value()),
                segments: None,
            }),
        }
        index += 1;
    }
    let truncated = lines.len() > DIFF_LINE_LIMIT;
    lines.truncate(DIFF_LINE_LIMIT);
    RecoveryDiff { lines, truncated }
}

/// Unified diff between two stored versions of one note.
pub fn diff_recovery_versions(
    path: String,
    older_timestamp: u64,
    newer_timestamp: u64,
    state: &AppState,
) -> AppResult<RecoveryDiff> {
    let db = workspace_db(state)?;
    let older = db
        .get_recovery_version(&path, older_timestamp)
        .map_err(|error| AppError::Other(error.to_string()))?
        .ok_or_else(|| AppError::Validation("older recovery version not found".to_string()))?;
    let newer = db
        .get_recovery_version(&path, newer_timestamp)
        .map_err(|error| AppError::Other(error.to_string()))?
        .ok_or_else(|| AppError::Validation("newer recovery version not found".to_string()))?;
    Ok(build_diff(&older, &newer))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;
    use crate::core::workspace::{RECOVERY_DIFF_LIMIT, RECOVERY_INTERVAL_MS};

    fn state_with_db() -> (std::path::PathBuf, AppState) {
        let (root, state) = temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        (root, state)
    }

    #[test]
    fn flush_writes_a_version_after_the_window_elapsed() {
        let (root, state) = state_with_db();
        let db = state.current_workspace_db().unwrap();
        let old = now_ms().saturating_sub(RECOVERY_INTERVAL_MS + 1_000);
        db.capture_version("a.md", "old", REASON_EDITED, old, false)
            .unwrap()
            .expect("first version");
        // A save inside the window queues the note instead of recording.
        db.capture_version("a.md", "queued draft", REASON_EDITED, old + 60_000, false)
            .unwrap();
        std::fs::write(root.join("a.md"), "fresh content\n").unwrap();
        // The flush runs after the window elapsed relative to the last
        // recorded version, so what is on disk now becomes a version.
        assert_eq!(flush_recovery_snapshots(&state).unwrap(), 1);
        let versions = db.list_recovery_versions("a.md").unwrap();
        assert_eq!(versions.len(), 2);
        assert_eq!(
            db.get_recovery_version("a.md", versions[0].timestamp)
                .unwrap()
                .unwrap(),
            "fresh content\n"
        );
    }

    #[test]
    fn restore_overwrites_the_note_and_appends_a_restored_version() {
        let (root, state) = state_with_db();
        let db = state.current_workspace_db().unwrap();
        let version = db
            .capture_version("a.md", "restored from history\n", REASON_EDITED, now_ms(), false)
            .unwrap()
            .unwrap();
        db.capture_version("a.md", "current draft\n", REASON_EDITED, now_ms(), true)
            .unwrap()
            .expect("intermediate save");

        restore_recovery_version("a.md".to_string(), version, &state).unwrap();

        assert_eq!(
            std::fs::read_to_string(root.join("a.md")).unwrap(),
            "restored from history\n"
        );
        let versions = db.list_recovery_versions("a.md").unwrap();
        assert_eq!(versions[0].reason, REASON_RESTORED);
        assert_eq!(versions[0].size_bytes, "restored from history\n".len());
        // The restore is appended even though its content matches an older
        // version: it differs from the note's current latest.
        assert_eq!(versions.len(), 3);
    }

    #[test]
    fn restore_recreates_a_missing_parent_folder() {
        let (root, state) = state_with_db();
        let db = state.current_workspace_db().unwrap();
        let version = db
            .capture_version(
                "nested/deep/note.md",
                "body\n",
                REASON_EDITED,
                now_ms(),
                false,
            )
            .unwrap()
            .unwrap();

        restore_recovery_version("nested/deep/note.md".to_string(), version, &state).unwrap();

        assert_eq!(
            std::fs::read_to_string(root.join("nested/deep/note.md")).unwrap(),
            "body\n"
        );
    }

    #[test]
    fn diff_reads_both_versions_from_the_store() {
        let (_root, state) = state_with_db();
        let db = state.current_workspace_db().unwrap();
        let older = db
            .capture_version("a.md", "one\ntwo\n", REASON_EDITED, 1_000, false)
            .unwrap()
            .unwrap();
        let newer = db
            .capture_version("a.md", "one\nthree\n", REASON_EDITED, 1_000 + RECOVERY_INTERVAL_MS, false)
            .unwrap()
            .unwrap();

        let diff = diff_recovery_versions("a.md".to_string(), older, newer, &state).unwrap();
        assert_eq!(
            diff.lines.iter().map(|line| line.kind).collect::<Vec<_>>(),
            vec!["equal", "delete", "insert"]
        );
    }

    #[test]
    fn diff_marks_inserted_deleted_and_changed_lines() {
        let diff = build_diff(
            "# Title\nold line\nshared\n",
            "# Title\nnew line\nshared\nextra\n",
        );
        let kinds: Vec<&str> = diff.lines.iter().map(|line| line.kind).collect();
        assert_eq!(kinds, vec!["equal", "delete", "insert", "equal", "insert"]);
        let changed = diff
            .lines
            .iter()
            .find(|line| line.kind == "delete" && line.text == "old line")
            .expect("deleted line");
        assert!(changed.segments.is_some());
        assert_eq!(diff.lines.last().expect("last").text, "extra");
        assert!(!diff.truncated);
    }

    #[test]
    fn diff_keeps_crlf_lines_and_a_missing_final_newline() {
        let diff = build_diff("one\r\ntwo", "one\r\nthree");
        let texts: Vec<&str> = diff.lines.iter().map(|line| line.text.as_str()).collect();
        assert_eq!(texts, ["one", "two", "three"]);
        assert!(diff.lines.iter().all(|line| !line.text.contains('\r')));
        assert!(!diff.truncated);
    }

    #[test]
    fn restoring_the_current_content_leaves_the_file_untouched() {
        let (root, state) = state_with_db();
        let db = state.current_workspace_db().unwrap();
        let version = db
            .capture_version("a.md", "same\n", REASON_EDITED, now_ms(), false)
            .unwrap()
            .unwrap();
        std::fs::write(root.join("a.md"), "same\n").unwrap();
        let before = std::fs::metadata(root.join("a.md"))
            .unwrap()
            .modified()
            .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));

        restore_recovery_version("a.md".to_string(), version, &state).unwrap();

        let after = std::fs::metadata(root.join("a.md"))
            .unwrap()
            .modified()
            .unwrap();
        assert_eq!(before, after);
    }

    #[test]
    fn flush_keeps_the_mark_when_the_note_cannot_be_read() {
        let (root, state) = state_with_db();
        let db = state.current_workspace_db().unwrap();
        let old = now_ms().saturating_sub(RECOVERY_INTERVAL_MS + 1_000);
        db.capture_version("gone.md", "old", REASON_EDITED, old, false)
            .unwrap()
            .unwrap();
        db.capture_version("gone.md", "draft", REASON_EDITED, old + 60_000, false)
            .unwrap();

        assert_eq!(flush_recovery_snapshots(&state).unwrap(), 0);
        assert_eq!(db.pending_paths().unwrap(), vec!["gone.md".to_string()]);

        std::fs::write(root.join("gone.md"), "fresh\n").unwrap();
        assert_eq!(flush_recovery_snapshots(&state).unwrap(), 1);
        assert!(db.pending_paths().unwrap().is_empty());
    }

    #[test]
    fn diff_returns_no_segments_for_unpaired_changes() {
        let diff = build_diff("a\nb\n", "a\n");
        let deleted = diff
            .lines
            .iter()
            .find(|line| line.kind == "delete")
            .expect("deletion");
        assert_eq!(deleted.text, "b");
        assert_eq!(deleted.segments, None);
    }

    #[test]
    fn diff_refuses_oversized_inputs_instead_of_freezing() {
        let huge = "x\n".repeat(RECOVERY_DIFF_LIMIT);
        let diff = build_diff(&huge, &huge);
        assert!(diff.truncated);
        assert!(diff.lines.is_empty());
    }
}
