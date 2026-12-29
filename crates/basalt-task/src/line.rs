//! Strict task checkbox-line parsing (ADR-040 §2.1).
//!
//! One parser, shared by every authoring path (toggle, create, edit,
//! read-back). Unifies the old loose `parse_checkbox_line` (which matched
//! `foo [x] bar`) and the old `parse_task_line_parts` into a single
//! definition. Checkbox recognition itself is delegated to the canonical
//! recognizer in `basalt-parser` (`recognize_task_line`, ADR-0140 decision
//! 38) — the same core the fused metadata scanner and search's scoped
//! `task:` extraction use — so a line is a task everywhere or nowhere.

use basalt_types::TaskStatus;

use crate::signifiers::{parse_signifiers, Signifiers};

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
/// Recognition is the canonical `basalt-parser` core (indent may contain
/// whitespace and `>` quote prefixes, exactly as the fused scanner allows).
#[must_use]
pub fn parse_task_line(line: &str) -> Option<TaskLineRef<'_>> {
    let checkbox = basalt_parser::recognize_task_line(line)?;
    let indent = &line[checkbox.indent];
    let raw_desc = line[checkbox.content_start..].trim_start();

    let mut signifiers = parse_signifiers(raw_desc);

    // Description = every non-signifier word, in order: prose may follow
    // signifiers as well as precede them, and truncating at the first
    // signifier dropped that tail on every round-trip (the task write
    // commands re-serialize through this value). The parser loop consumes
    // signifier values itself, so they never land here. Move the string out
    // of the signifiers projection instead of cloning it.
    let description = std::mem::take(&mut signifiers.description);

    Some(TaskLineRef {
        indent,
        status: checkbox.status,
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
    fn canonical_recognizer_cases() {
        // The recognizer is basalt-parser's canonical core: `N)` is not a
        // marker, nested blockquotes are, and an unknown status char is a
        // todo — the same answers the fused scanner gives.
        assert!(parse_task_line("1) [ ] paren").is_none());
        assert!(parse_task_line("-  [ ] two spaces").is_none());
        let quoted = parse_task_line(">> - [z] nested").unwrap();
        assert_eq!(quoted.indent, ">> ");
        assert_eq!(quoted.status, TaskStatus::Todo);
        assert_eq!(quoted.description, "nested");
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
