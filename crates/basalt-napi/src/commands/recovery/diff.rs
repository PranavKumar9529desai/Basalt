//! Line/word diff between two stored versions of one note.

use serde::Serialize;
use similar::{ChangeTag, TextDiff};

use crate::core::workspace::RECOVERY_DIFF_LIMIT;

/// Diff rows returned to the renderer; longer diffs are cut, not streamed.
const DIFF_LINE_LIMIT: usize = 4_000;

#[derive(Debug, PartialEq, Serialize, ts_rs::TS)]
pub struct RecoveryDiff {
    pub lines: Vec<DiffLine>,
    pub truncated: bool,
}

#[derive(Debug, PartialEq, Serialize, ts_rs::TS)]
pub struct DiffLine {
    #[ts(type = "\"equal\" | \"insert\" | \"delete\"")]
    pub kind: &'static str,
    pub text: String,
    /// Word-level runs for a delete/insert pair, absent elsewhere.
    pub segments: Option<Vec<DiffSegment>>,
}

#[derive(Debug, PartialEq, Serialize, ts_rs::TS)]
pub struct DiffSegment {
    #[ts(type = "\"equal\" | \"insert\" | \"delete\"")]
    pub kind: &'static str,
    pub text: String,
}

fn line_text(value: &str) -> String {
    value
        .trim_end_matches('\n')
        .trim_end_matches('\r')
        .to_string()
}

fn word_segments(deleted: &str, inserted: &str) -> (Vec<DiffSegment>, Vec<DiffSegment>) {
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
pub(super) fn build_diff(older: &str, newer: &str) -> RecoveryDiff {
    if older.len() > RECOVERY_DIFF_LIMIT || newer.len() > RECOVERY_DIFF_LIMIT {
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
        match change.tag() {
            ChangeTag::Equal => lines.push(DiffLine {
                kind: "equal",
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
                        text: line_text(change.value()),
                        segments: Some(old_segments),
                    });
                    lines.push(DiffLine {
                        kind: "insert",
                        text: line_text(insert.value()),
                        segments: Some(new_segments),
                    });
                    index += 2;
                    continue;
                }
                lines.push(DiffLine {
                    kind: "delete",
                    text: line_text(change.value()),
                    segments: None,
                });
            }
            ChangeTag::Insert => lines.push(DiffLine {
                kind: "insert",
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
