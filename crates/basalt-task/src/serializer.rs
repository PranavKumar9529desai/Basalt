//! Lossless task line serialization (ADR-040 §2.1).
//!
//! One builder. Unifies the old `build_task_line` / `build_task_line_from_parts`
//! into a single canonical layout: `marker, description, priority, created,
//! due, scheduled, start, done, cancelled, recurrence, tags`. Signifier
//! order is the serializer's own — the parser is order-agnostic, so
//! round-trips stay lossless.

use basalt_types::task::{
    DATE_CANCELLED, DATE_CREATED, DATE_DONE, DATE_DUE, DATE_SCHEDULED, DATE_START, DEPENDS_ON,
    ON_COMPLETION, RECURRENCE, TASK_ID,
};
use basalt_types::{TaskPriority, TaskStatus};

use crate::line::TaskLineRef;
use crate::signifiers::{priority_emoji, status_symbol};

/// Parts of a task line — assembled by [`build_task_line`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskLineParts<'a> {
    pub indent: &'a str,
    pub status: TaskStatus,
    pub description: &'a str,
    pub priority: Option<TaskPriority>,
    pub created: Option<&'a str>,
    pub due: Option<&'a str>,
    pub scheduled: Option<&'a str>,
    pub start: Option<&'a str>,
    pub done: Option<&'a str>,
    pub cancelled: Option<&'a str>,
    pub recurrence: Option<&'a str>,
    pub id: Option<&'a str>,
    pub depends_on: &'a [&'a str],
    pub on_completion: Option<&'a str>,
    /// Tags without the leading `#`. An empty slice writes no tags — the
    /// same output the old `Option` produced with `None`.
    pub tags: &'a [&'a str],
}

/// Build the canonical checkbox line for `parts`.
#[must_use]
pub fn build_task_line(parts: &TaskLineParts<'_>) -> String {
    let mut out = String::with_capacity(64);
    out.push_str(parts.indent);
    out.push_str("- [");
    out.push(status_symbol(parts.status));
    out.push_str("] ");
    out.push_str(parts.description);

    if let Some(p) = parts.priority {
        if let Some(emoji) = priority_emoji(p) {
            out.push(' ');
            out.push_str(emoji);
        }
    }
    append_signifier(&mut out, DATE_CREATED, parts.created);
    append_signifier(&mut out, DATE_DUE, parts.due);
    append_signifier(&mut out, DATE_SCHEDULED, parts.scheduled);
    append_signifier(&mut out, DATE_START, parts.start);
    append_signifier(&mut out, DATE_DONE, parts.done);
    append_signifier(&mut out, DATE_CANCELLED, parts.cancelled);
    append_signifier(&mut out, RECURRENCE, parts.recurrence);
    append_signifier(&mut out, TASK_ID, parts.id);
    for dep in parts.depends_on {
        append_signifier(&mut out, DEPENDS_ON, Some(dep));
    }
    append_signifier(&mut out, ON_COMPLETION, parts.on_completion);
    for tag in parts.tags {
        // Tags are stored without '#'; the serializer adds it.
        out.push_str(" #");
        out.push_str(tag.trim_start_matches('#'));
    }
    out
}

/// Overrides for [`TaskLineParts::from_parsed`]. Every field defaults to
/// "keep what the parsed line had", so preservation is the default and a
/// caller states only what it changes.
///
/// Fields the UI can *clear* use `Option<Option<&str>>`:
/// `None` keeps the parsed value, `Some(None)` clears it, `Some(Some(v))`
/// replaces it — the same tri-state the command layer's `clearable`
/// already computes from its input.
#[derive(Debug, Clone, Copy, Default)]
pub struct TaskOverrides<'a> {
    pub status: Option<TaskStatus>,
    pub description: Option<&'a str>,
    pub priority: Option<TaskPriority>,
    pub due: Option<Option<&'a str>>,
    pub scheduled: Option<Option<&'a str>>,
    pub start: Option<Option<&'a str>>,
    pub done: Option<Option<&'a str>>,
    pub cancelled: Option<Option<&'a str>>,
    pub recurrence: Option<Option<&'a str>>,
    /// Replace the parsed tags. `None` keeps them (the round-trip fix:
    /// a toggle used to pass no tags and silently drop every `#tag`).
    pub tags: Option<&'a [&'a str]>,
}

impl TaskLineParts<'_> {
    /// Round-trip constructor: start from what the parsed line carried, then
    /// apply the overrides. Every signifier not named in `overrides` is
    /// preserved verbatim, so callers cannot forget one.
    #[must_use]
    pub fn from_parsed<'a>(
        parsed: &'a TaskLineRef<'a>,
        overrides: TaskOverrides<'a>,
    ) -> TaskLineParts<'a> {
        /// `None` keeps the parsed value; `Some(inner)` uses it (clearing
        /// when the inner is `None`).
        fn keep<T: Copy>(o: Option<T>, existing: T) -> T {
            o.unwrap_or(existing)
        }
        let clearable =
            |o: Option<Option<&'a str>>, existing: Option<&'a str>| o.unwrap_or(existing);

        TaskLineParts {
            indent: parsed.indent,
            status: keep(overrides.status, parsed.status),
            description: keep(overrides.description, &parsed.description),
            priority: overrides.priority.or(parsed.signifiers.priority),
            created: parsed.signifiers.created,
            due: clearable(overrides.due, parsed.signifiers.due),
            scheduled: clearable(overrides.scheduled, parsed.signifiers.scheduled),
            start: clearable(overrides.start, parsed.signifiers.start),
            done: clearable(overrides.done, parsed.signifiers.done),
            cancelled: clearable(overrides.cancelled, parsed.signifiers.cancelled),
            recurrence: clearable(
                overrides.recurrence,
                parsed.signifiers.recurrence.as_deref(),
            ),
            id: parsed.signifiers.id,
            depends_on: &parsed.signifiers.depends_on,
            on_completion: parsed.signifiers.on_completion,
            tags: overrides.tags.unwrap_or(&parsed.signifiers.tags),
        }
    }
}

/// Append ` <emoji><value>` when `value` is present.
fn append_signifier(out: &mut String, emoji: &str, value: Option<&str>) {
    if let Some(v) = value {
        out.push(' ');
        out.push_str(emoji);
        out.push_str(v);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::line::parse_task_line;
    use basalt_types::TaskStatus;

    fn parts<'a>(tags: &'a [&'a str]) -> TaskLineParts<'a> {
        TaskLineParts {
            indent: "",
            status: TaskStatus::Todo,
            description: "Ship release",
            priority: Some(TaskPriority::High),
            created: None,
            due: Some("2024-02-01"),
            scheduled: Some("2024-01-25"),
            start: Some("2024-01-20"),
            done: None,
            cancelled: None,
            recurrence: Some("every 2 weeks"),
            id: None,
            depends_on: &[],
            on_completion: None,
            tags,
        }
    }

    #[test]
    fn serializes_canonical_layout() {
        let tags = ["release", "#ops"];
        let line = build_task_line(&parts(&tags));
        assert_eq!(
            line,
            "- [ ] Ship release ⏫ 📅2024-02-01 ⏳2024-01-25 🛫2024-01-20 🔁every 2 weeks #release #ops"
        );
    }

    #[test]
    fn from_parsed_preserves_every_signifier_by_default() {
        // The toggle round-trip used to pass tags: None, which silently
        // dropped every #tag from the rewritten line.
        let src = "- [ ] Ship 🔺 v2 📅2024-02-01 🔁every week #release #ops ⛔a-1 🆔ship-1 🏁delete";
        let parsed = parse_task_line(src).unwrap();
        let line = build_task_line(&TaskLineParts::from_parsed(
            &parsed,
            TaskOverrides {
                status: Some(TaskStatus::Done),
                ..Default::default()
            },
        ));
        assert_eq!(
            line,
            "- [x] Ship v2 🔺 📅2024-02-01 🔁every week 🆔ship-1 ⛔a-1 🏁delete #release #ops"
        );
        // Re-parsing the result yields the same signifiers.
        let reparsed = parse_task_line(&line).unwrap();
        assert_eq!(reparsed.status, TaskStatus::Done);
        assert_eq!(reparsed.signifiers.tags, parsed.signifiers.tags);
        assert_eq!(
            reparsed.signifiers.depends_on,
            parsed.signifiers.depends_on
        );
        assert_eq!(reparsed.signifiers.id, parsed.signifiers.id);
        assert_eq!(
            reparsed.signifiers.priority,
            Some(TaskPriority::Highest)
        );
    }

    #[test]
    fn from_parsed_keeps_prose_after_signifiers() {
        // Prose trailing a signifier is part of the description; a
        // round-trip that truncated at the first signifier dropped it.
        let src = "- [ ] Ship 🔺 v2 now";
        let parsed = parse_task_line(src).unwrap();
        assert_eq!(parsed.description, "Ship v2 now");
        let line = build_task_line(&TaskLineParts::from_parsed(
            &parsed,
            TaskOverrides::default(),
        ));
        assert_eq!(line, "- [ ] Ship v2 now 🔺");
    }

    #[test]
    fn from_parsed_overrides_can_clear_and_replace() {
        let src = "- [ ] Task 📅2024-02-01 #keep";
        let parsed = parse_task_line(src).unwrap();
        let replaced = build_task_line(&TaskLineParts::from_parsed(
            &parsed,
            TaskOverrides {
                due: Some(Some("2025-03-03")),
                tags: Some(&["other"]),
                ..Default::default()
            },
        ));
        assert_eq!(replaced, "- [ ] Task 📅2025-03-03 #other");
        let cleared = build_task_line(&TaskLineParts::from_parsed(
            &parsed,
            TaskOverrides {
                due: Some(None),
                ..Default::default()
            },
        ));
        assert_eq!(cleared, "- [ ] Task #keep");
    }

    #[test]
    fn round_trip_is_lossless() {
        let tags = ["release", "#ops"];
        let p = parts(&tags);
        let line = build_task_line(&p);
        let parsed = parse_task_line(&line).unwrap();
        assert_eq!(parsed.status, TaskStatus::Todo);
        assert_eq!(parsed.description, "Ship release");
        assert_eq!(parsed.signifiers.priority, p.priority);
        assert_eq!(parsed.signifiers.due, p.due);
        assert_eq!(parsed.signifiers.scheduled, p.scheduled);
        assert_eq!(parsed.signifiers.start, p.start);
        assert_eq!(parsed.signifiers.recurrence.as_deref(), p.recurrence);
        assert_eq!(parsed.signifiers.tags, vec!["release", "ops"]);
    }

    #[test]
    fn preserves_indent_and_status() {
        let line = build_task_line(&TaskLineParts {
            indent: "  ",
            status: TaskStatus::InProgress,
            description: "WIP",
            priority: Some(TaskPriority::Lowest),
            created: None,
            due: None,
            scheduled: None,
            start: None,
            done: None,
            cancelled: None,
            recurrence: None,
            id: None,
            depends_on: &[],
            on_completion: None,
            tags: &[],
        });
        assert_eq!(line, "  - [/] WIP ⏬");
    }

    #[test]
    fn round_trips_every_signifier_kind() {
        let line = build_task_line(&TaskLineParts {
            indent: "",
            status: TaskStatus::Done,
            description: "Deploy",
            priority: None,
            created: Some("2024-01-01"),
            due: None,
            scheduled: None,
            start: None,
            done: Some("2024-01-07"),
            cancelled: None,
            recurrence: Some("every week"),
            id: Some("deploy-1"),
            depends_on: &["build-3"],
            on_completion: Some("keep"),
            tags: &[],
        });
        let parsed = parse_task_line(&line).unwrap();
        assert_eq!(parsed.status, TaskStatus::Done);
        assert_eq!(parsed.signifiers.created, Some("2024-01-01"));
        assert_eq!(parsed.signifiers.done, Some("2024-01-07"));
        assert_eq!(parsed.signifiers.recurrence.as_deref(), Some("every week"));
        assert_eq!(parsed.signifiers.id, Some("deploy-1"));
        assert_eq!(parsed.signifiers.depends_on, vec!["build-3"]);
        assert_eq!(parsed.signifiers.on_completion, Some("keep"));
    }

    #[test]
    fn empty_description_serializes_cleanly() {
        let line = build_task_line(&TaskLineParts {
            indent: "",
            status: TaskStatus::Todo,
            description: "",
            priority: None,
            created: None,
            due: None,
            scheduled: None,
            start: None,
            done: None,
            cancelled: None,
            recurrence: None,
            id: None,
            depends_on: &[],
            on_completion: None,
            tags: &[],
        });
        assert_eq!(line, "- [ ] ");
    }
}
