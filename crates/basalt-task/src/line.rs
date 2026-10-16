//! Strict task checkbox-line parsing (ADR-040 §2.1).
//!
//! One parser, shared by every authoring path (toggle, create, edit,
//! read-back). Unifies the old loose `parse_checkbox_line` (which matched
//! `foo [x] bar`) and the old `parse_task_line_parts` into a single
//! definition that mirrors `basalt-parser::task_scan::is_task_checkbox`:
//! the list marker must start the line (indentation and `>` quote prefixes
//! allowed).

use basalt_types::{task::is_valid_task_marker, TaskStatus};

use crate::signifiers::{parse_signifiers, status_from_symbol, Signifiers};

/// A parsed task checkbox line (strict authoring shape).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskLineRef<'a> {
    /// Leading whitespace / blockquote prefix before the list marker.
    pub indent: &'a str,
    pub status: TaskStatus,
    /// Description with signifiers stripped, whitespace-collapsed.
    pub description: String,
    pub signifiers: Signifiers<'a>,
}

/// Strictly parse a checkbox task line: optional indent + `- [` / `* [` /
/// `N. [` marker, a single status character, then content. Inline
/// `foo - [x] bar` is NOT a task; `[x]` without a marker is not a task.
/// The indent may contain whitespace and `>` quote prefixes (same
/// permission as `basalt-parser::task_scan::is_task_checkbox`).
#[must_use]
pub fn parse_task_line(line: &str) -> Option<TaskLineRef<'_>> {
    let bytes = line.as_bytes();

    // Skip leading whitespace / blockquote prefixes; everything before the
    // marker must belong to this set.
    let mut content_start = 0;
    while content_start < bytes.len() {
        match bytes[content_start] {
            b' ' | b'\t' | b'>' => content_start += 1,
            _ => break,
        }
    }
    let indent = &line[..content_start];

    let bracket = line[content_start..].find('[').map(|p| p + content_start)?;
    if bracket < content_start + 2 || bytes.get(bracket - 1) != Some(&b' ') {
        return None;
    }

    // Marker: `-`, `*`, or `<digits>.` immediately before the space, and
    // the marker must be the first content on the line.
    let marker = bracket - 2;
    if !is_valid_task_marker(bytes, marker, content_start) {
        return None;
    }

    // Exactly `[<status_char>]`.
    let close = line[bracket + 1..].find(']').map(|p| p + bracket + 1)?;
    if close != bracket + 2 {
        return None;
    }
    let status_char = bytes[bracket + 1] as char;

    let after = &line[close + 1..];
    let raw_desc = after.trim_start();

    let signifiers = parse_signifiers(raw_desc);

    // Description = every non-signifier word, in order: prose may follow
    // signifiers as well as precede them, and truncating at the first
    // signifier dropped that tail on every round-trip (the task write
    // commands re-serialize through this value). The parser loop consumes
    // signifier values itself, so they never land here.
    let description = signifiers.description.clone();

    Some(TaskLineRef {
        indent,
        status: status_from_symbol(status_char),
        description,
        signifiers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_basic_task() {
        let line = "- [ ] hello world";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.status, TaskStatus::Todo);
        assert_eq!(parsed.description, "hello world");
    }

    #[test]
    fn parses_done_task() {
        let line = "- [x] done";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.status, TaskStatus::Done);
    }

    #[test]
    fn parses_in_progress() {
        let line = "- [/] in progress";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.status, TaskStatus::InProgress);
    }

    #[test]
    fn parses_on_hold() {
        let line = "- [?] on hold";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.status, TaskStatus::OnHold);
    }

    #[test]
    fn parses_cancelled() {
        let line = "- [-] cancelled";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.status, TaskStatus::Cancelled);
    }

    #[test]
    fn parses_numbered_list() {
        let line = "1. [ ] numbered";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.status, TaskStatus::Todo);
        assert_eq!(parsed.description, "numbered");
    }

    #[test]
    fn parses_indented() {
        let line = "  - [ ] indented";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.indent, "  ");
        assert_eq!(parsed.description, "indented");
    }

    #[test]
    fn parses_blockquote() {
        let line = "> - [ ] quoted";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.indent, "> ");
        assert_eq!(parsed.description, "quoted");
    }

    #[test]
    fn rejects_inline_dash() {
        assert!(parse_task_line("foo - [x] bar").is_none());
    }

    #[test]
    fn rejects_no_marker() {
        assert!(parse_task_line("[x] no marker").is_none());
    }

    #[test]
    fn rejects_plus_marker() {
        assert!(parse_task_line("+ [ ] plus").is_none());
    }

    #[test]
    fn parses_with_signifiers() {
        let line = "- [ ] task 🔺 #tag 📅2024-01-01";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(
            parsed.signifiers.priority,
            Some(basalt_types::TaskPriority::Highest)
        );
        assert_eq!(parsed.signifiers.tags, vec!["tag"]);
        assert_eq!(parsed.signifiers.due, Some("2024-01-01"));
    }

    #[test]
    fn description_includes_prose_after_signifiers() {
        // Regression: description used to truncate at first signifier.
        let line = "- [ ] Ship 🔺 v2 now";
        let parsed = parse_task_line(line).unwrap();
        assert_eq!(parsed.description, "Ship v2 now");
    }
}
