//! Corpus parity harness: the two task grammars must agree.
//!
//! `basalt-task` (`parse_task_line` → `parse_signifiers`) and
//! `basalt-parser`'s fused scanner (`scan_signifiers` inside
//! `extract_metadata`) each recognize the signifier grammar. They used to
//! drift on the status map, first-wins policy, tag boundary, and
//! recurrence's "when done" flag. The shared decisions now live in
//! `basalt-types` (`TaskStatus::from_checkbox_char`,
//! `tag::tag_name_after_hash`) and this test is the regression fence: any future
//! divergence between the two scanners fails here.

use basalt_parser::extract_metadata;
use basalt_task::parse_task_line;
use basalt_types::TaskStatus;

struct Case {
    status_char: char,
    body: &'static str,
    compare_description: bool,
}

/// A body with no signifier tokens.
const fn prose(status_char: char, body: &'static str) -> Case {
    Case {
        status_char,
        body,
        compare_description: true,
    }
}

/// A body carrying signifiers. `line.rs` truncates the description at the
/// first signifier token (signifiers are leaf suffixes in the canonical
/// layout) while the fused scanner keeps trailing prose, so the description
/// is not compared here — only the signifier fields, which is what the two
/// grammars must agree on.
const fn with_signifiers(status_char: char, body: &'static str) -> Case {
    Case {
        status_char,
        body,
        compare_description: true,
    }
}

fn corpus() -> Vec<Case> {
    vec![
        prose(' ', "plain task"),
        prose('x', "done task"),
        prose('/', "in progress"),
        prose('?', "on hold"),
        prose('-', "cancelled"),
        // priorities — first wins
        with_signifiers(' ', "🔺 task"),
        with_signifiers(' ', "🔺 task ⏫ task"),
        with_signifiers(' ', "🔼 mid"),
        with_signifiers(' ', "🔽 low ⏬ lower"),
        // dates — glued and separated forms, first per kind
        with_signifiers(' ', "due 📅2024-01-07"),
        with_signifiers(' ', "due 📅 2024-01-07"),
        with_signifiers(
            ' ',
            "🛫2024-01-01 ⏳2024-01-02 ➕2024-01-03 ✅2024-01-04 ❌2024-01-05",
        ),
        with_signifiers(' ', "📅2024-01-01 📅2024-02-02"),
        // id / on-completion — first wins
        with_signifiers(' ', "🆔 deploy-1 ⛔ build-3 ⛔ review-2"),
        with_signifiers(' ', "🆔 deploy-1 🆔 deploy-2"),
        with_signifiers(' ', "🏁 delete 🏁 keep"),
        // tags — boundary rule: `#tag.` yields `tag`, nested `/` kept
        with_signifiers(' ', "#tag one #a/b #hex."),
        with_signifiers(' ', "text #a/b/c more"),
        // recurrence — glued, separated, and the "when done" suffix
        with_signifiers(' ', "🔁 every week"),
        with_signifiers(' ', "🔁 every week on Monday #tag"),
        with_signifiers(' ', "🔁 every day when done"),
        with_signifiers(' ', "🔁 every week 🔁 every month"),
        with_signifiers(' ', "🔺v2 task"),
        with_signifiers(' ', "📅2024-13-45 bad month"),
        with_signifiers(' ', "📅2024-01-07x tail"),
        with_signifiers(' ', "due 📅\t2024-01-07"),
        // signifiers interleaved with prose
        with_signifiers(' ', "Ship 🔺 v2 📅2024-03-01 #release 🆔 rel-1"),
        with_signifiers(' ', "word 🔁 every other day ⛔ a ⛔ b word"),
    ]
}

#[test]
fn fused_scanner_and_line_parser_agree() {
    for case in corpus() {
        let line = format!("- [{}] {}\n", case.status_char, case.body);

        // Grammar A: basalt-parser's fused scanner over a synthetic file.
        let fused = extract_metadata(&line)
            .tasks
            .into_iter()
            .next()
            .unwrap_or_else(|| panic!("fused scanner produced no task for {line:?}"));

        // Grammar B: basalt-task's line parser over the same line.
        let parsed = parse_task_line(&line)
            .unwrap_or_else(|| panic!("line parser rejected {line:?}"))
            .clone();

        // Status — the shared basalt-types authority.
        assert_eq!(fused.status, parsed.status, "status diverged for {line:?}");
        assert_eq!(
            fused.status,
            TaskStatus::from_checkbox_char(case.status_char),
            "status wrong for {line:?}"
        );

        if case.compare_description {
            assert_eq!(
                fused.description, parsed.description,
                "description diverged for {line:?}"
            );
        }

        // Priority — first wins.
        assert_eq!(
            fused.priority,
            parsed
                .signifiers
                .priority
                .unwrap_or(basalt_types::TaskPriority::None),
            "priority diverged for {line:?}"
        );

        // Dates — normalize to NaiveDate, first per kind.
        for (got, raw, kind) in [
            (&fused.created, parsed.signifiers.created, "created"),
            (&fused.scheduled, parsed.signifiers.scheduled, "scheduled"),
            (&fused.start, parsed.signifiers.start, "start"),
            (&fused.due, parsed.signifiers.due, "due"),
            (&fused.done, parsed.signifiers.done, "done"),
            (&fused.cancelled, parsed.signifiers.cancelled, "cancelled"),
        ] {
            let expected = raw.and_then(|s| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
            assert_eq!(*got, expected, "{kind} diverged for {line:?}");
        }

        // id / on_completion — first-wins policy.
        assert_eq!(
            fused.id.as_deref(),
            parsed.signifiers.id,
            "id (first-wins) diverged for {line:?}"
        );
        assert_eq!(
            fused.on_completion.as_deref(),
            parsed.signifiers.on_completion,
            "on_completion (first-wins) diverged for {line:?}"
        );
        let deps: Vec<String> = parsed
            .signifiers
            .depends_on
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(fused.depends_on, deps, "depends_on diverged for {line:?}");

        // Tags — same boundary rule (`tag.` → `tag`, nested `/` kept).
        let tags: Vec<String> = parsed
            .signifiers
            .tags
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(fused.tags, tags, "tags diverged for {line:?}");

        // Recurrence — rule text plus the "when done" flag.
        assert_eq!(
            fused.recurrence.as_deref(),
            parsed.signifiers.recurrence.as_deref(),
            "recurrence diverged for {line:?}"
        );
        assert_eq!(
            fused.recurrence_when_done, parsed.signifiers.recurrence_when_done,
            "recurrence_when_done diverged for {line:?}"
        );
    }
}

#[test]
fn tag_boundary_authority_is_shared() {
    for (input, expected) in [
        (&b"tag"[..], &b"tag"[..]),
        (&b"tag.rest"[..], &b"tag"[..]),
        (&b"a/b/c!"[..], &b"a/b/c"[..]),
        (&b""[..], &b""[..]),
        (&b"#nope"[..], &b""[..]),
    ] {
        assert_eq!(
            basalt_types::tag::tag_name_after_hash(input),
            expected,
            "boundary diverged for {input:?}"
        );
    }
}
