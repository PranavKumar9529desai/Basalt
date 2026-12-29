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
}

const fn prose(status_char: char, body: &'static str) -> Case {
    Case { status_char, body }
}

fn corpus() -> Vec<Case> {
    vec![
        prose(' ', "plain task"),
        prose('x', "done task"),
        prose('/', "in progress"),
        prose('?', "on hold"),
        prose('-', "cancelled"),
        // priorities — first wins
        prose(' ', "🔺 task"),
        prose(' ', "🔺 task ⏫ task"),
        prose(' ', "🔼 mid"),
        prose(' ', "🔽 low ⏬ lower"),
        // dates — glued and separated forms, first per kind
        prose(' ', "due 📅2024-01-07"),
        prose(' ', "due 📅 2024-01-07"),
        prose(
            ' ',
            "🛫2024-01-01 ⏳2024-01-02 ➕2024-01-03 ✅2024-01-04 ❌2024-01-05",
        ),
        prose(' ', "📅2024-01-01 📅2024-02-02"),
        // id / on-completion — first wins
        prose(' ', "🆔 deploy-1 ⛔ build-3 ⛔ review-2"),
        prose(' ', "🆔 deploy-1 🆔 deploy-2"),
        prose(' ', "🏁 delete 🏁 keep"),
        // tags — boundary rule: `#tag.` yields `tag`, nested `/` kept
        prose(' ', "#tag one #a/b #hex."),
        prose(' ', "text #a/b/c more"),
        // recurrence — glued, separated, and the "when done" suffix
        prose(' ', "🔁 every week"),
        prose(' ', "🔁 every week on Monday #tag"),
        prose(' ', "🔁 every day when done"),
        prose(' ', "🔁 every week 🔁 every month"),
        prose(' ', "🔺v2 task"),
        prose(' ', "📅2024-13-45 bad month"),
        prose(' ', "📅2024-01-07x tail"),
        prose(' ', "due 📅\t2024-01-07"),
        // signifiers interleaved with prose
        prose(' ', "Ship 🔺 v2 📅2024-03-01 #release 🆔 rel-1"),
        prose(' ', "word 🔁 every other day ⛔ a ⛔ b word"),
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

        assert_eq!(
            fused.description, parsed.description,
            "description diverged for {line:?}"
        );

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
            (fused.created(), parsed.signifiers.created, "created"),
            (fused.scheduled(), parsed.signifiers.scheduled, "scheduled"),
            (fused.start(), parsed.signifiers.start, "start"),
            (fused.due(), parsed.signifiers.due, "due"),
            (fused.done(), parsed.signifiers.done, "done"),
            (fused.cancelled(), parsed.signifiers.cancelled, "cancelled"),
        ] {
            let expected = raw.and_then(|s| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
            assert_eq!(got, expected, "{kind} diverged for {line:?}");
        }

        // id / on_completion — first-wins policy.
        assert_eq!(
            fused.id(),
            parsed.signifiers.id,
            "id (first-wins) diverged for {line:?}"
        );
        assert_eq!(
            fused.on_completion(),
            parsed
                .signifiers
                .on_completion
                .map(|raw| basalt_types::TaskOnCompletion::parse(raw).unwrap()),
            "on_completion (first-wins) diverged for {line:?}"
        );
        let deps: Vec<String> = parsed
            .signifiers
            .depends_on
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(fused.depends_on(), deps.as_slice(), "depends_on diverged for {line:?}");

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
            fused.recurrence(),
            parsed.signifiers.recurrence.as_deref(),
            "recurrence diverged for {line:?}"
        );
        assert_eq!(
            fused.recurrence_when_done(), parsed.signifiers.recurrence_when_done,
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

use proptest::prelude::*;

/// A plain prose word: lowercase letters only, so it can never be read as
/// a signifier token by either grammar.
fn word() -> impl Strategy<Value = String> {
    (97u8..123, prop::collection::vec(97u8..123, 0..8usize)).prop_map(|(first, rest)| {
        std::iter::once(first)
            .chain(rest)
            .map(char::from)
            .collect()
    })
}

fn valid_date() -> impl Strategy<Value = String> {
    (2000u32..2031, 1u32..13, 1u32..29).prop_map(|(y, m, d)| format!("{y:04}-{m:02}-{d:02}"))
}

/// One generated line fragment: prose, a standalone priority, a date in
/// glued or separated form, a tag, or an id-like signifier. Fragments stay
/// inside the grammar both parsers claim to accept (valid ISO dates,
/// standalone priorities, clean tags), so parity must hold for every
/// composition and order.
fn fragment() -> impl Strategy<Value = String> {
    prop_oneof![
        word(),
        prop_oneof![
            Just("\u{1f53a}".to_string()),
            Just("\u{23eb}".to_string()),
            Just("\u{1f53c}".to_string()),
            Just("\u{1f53d}".to_string()),
            Just("\u{23ec}".to_string()),
        ],
        (
            prop_oneof![
                Just("\u{1f4c5}".to_string()),
                Just("\u{23f3}".to_string()),
                Just("\u{1f6eb}".to_string()),
                Just("\u{2795}".to_string()),
                Just("\u{2705}".to_string()),
                Just("\u{274c}".to_string()),
            ],
            valid_date(),
            any::<bool>(),
        )
            .prop_map(|(emoji, date, separated)| {
                if separated {
                    format!("{emoji} {date}")
                } else {
                    format!("{emoji}{date}")
                }
            }),
        word().prop_map(|w| format!("#{w}")),
        (word(), word()).prop_map(|(a, b)| format!("#{a}/{b}")),
        (
            prop_oneof![
                Just("\u{1f194}".to_string()),
                Just("\u{26d4}".to_string()),
                Just("\u{1f3c1}".to_string()),
            ],
            word(),
            any::<bool>(),
        )
            .prop_map(|(emoji, value, separated)| {
                if separated {
                    format!("{emoji} {value}")
                } else {
                    format!("{emoji}{value}")
                }
            }),
    ]
}

/// At most one recurrence fragment per line: the line parser is
/// first-wins for recurrence while the fused scanner overwrites, so a
/// second recurrence is outside the shared contract.
fn recurrence_fragment() -> impl Strategy<Value = Option<String>> {
    prop_oneof![
        Just(None),
        (
            prop_oneof![
                Just("every day"),
                Just("every week"),
                Just("every 2 weeks"),
                Just("every Monday"),
                Just("every other month"),
            ],
            prop_oneof![Just(""), Just(" when done")],
            any::<bool>(),
        )
            .prop_map(|(rule, suffix, glued)| {
                if glued {
                    Some(format!("\u{1f501}{rule}{suffix}"))
                } else {
                    Some(format!("\u{1f501} {rule}{suffix}"))
                }
            }),
    ]
}

fn generated_line() -> impl Strategy<Value = String> {
    (
        prop_oneof![
            Just(' '),
            Just('x'),
            Just('X'),
            Just('/'),
            Just('?'),
            Just('-'),
            Just('z'),
        ],
        prop_oneof![
            Just("-".to_string()),
            Just("*".to_string()),
            Just("1.".to_string()),
            Just("12.".to_string()),
        ],
        prop_oneof![
            Just("".to_string()),
            Just(" ".to_string()),
            Just("  ".to_string()),
            Just("> ".to_string()),
        ],
        prop::collection::vec(fragment(), 1..10usize),
        recurrence_fragment(),
        0usize..10,
    )
        .prop_map(|(status, marker, indent, mut fragments, recurrence, pos)| {
            if let Some(recurrence) = recurrence {
                fragments.insert(pos.min(fragments.len()), recurrence);
            }
            format!("{indent}{marker} [{status}] {}\n", fragments.join(" "))
        })
}

proptest! {
    #[test]
    fn generated_lines_agree_between_grammars(line in generated_line()) {
        let fused = extract_metadata(&line)
            .tasks
            .into_iter()
            .next()
            .expect("fused scanner produced no task");
        let parsed = parse_task_line(&line).expect("line parser rejected line");

        prop_assert_eq!(fused.status, parsed.status);
        prop_assert_eq!(&fused.description, &parsed.description);
        prop_assert_eq!(
            fused.priority,
            parsed.signifiers.priority.unwrap_or(basalt_types::TaskPriority::None)
        );
        for (got, raw) in [
            (fused.created(), parsed.signifiers.created),
            (fused.scheduled(), parsed.signifiers.scheduled),
            (fused.start(), parsed.signifiers.start),
            (fused.due(), parsed.signifiers.due),
            (fused.done(), parsed.signifiers.done),
            (fused.cancelled(), parsed.signifiers.cancelled),
        ] {
            let expected = raw.and_then(|s| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
            prop_assert_eq!(got, expected);
        }
        prop_assert_eq!(fused.id(), parsed.signifiers.id);
        prop_assert_eq!(
            fused.on_completion(),
            parsed
                .signifiers
                .on_completion
                .map(|raw| basalt_types::TaskOnCompletion::parse(raw).unwrap())
        );
        let deps: Vec<String> = parsed.signifiers.depends_on.iter().map(|s| s.to_string()).collect();
        prop_assert_eq!(fused.depends_on(), deps.as_slice());
        let tags: Vec<String> = parsed.signifiers.tags.iter().map(|s| s.to_string()).collect();
        prop_assert_eq!(&fused.tags, &tags);
        prop_assert_eq!(fused.recurrence(), parsed.signifiers.recurrence.as_deref());
        prop_assert_eq!(fused.recurrence_when_done(), parsed.signifiers.recurrence_when_done);
    }

    #[test]
    fn generated_lines_preserve_signifiers_through_serialization(line in generated_line()) {
        let parsed = parse_task_line(&line).expect("line parser rejected line");
        let rebuilt = basalt_task::build_task_line(&basalt_task::TaskLineParts::from_parsed(
            &parsed,
            basalt_task::TaskOverrides::default(),
        ));
        let reparsed = parse_task_line(&rebuilt).expect("rebuilt line rejected");

        prop_assert_eq!(reparsed.indent, parsed.indent);
        prop_assert_eq!(reparsed.status, parsed.status);
        prop_assert_eq!(&reparsed.description, &parsed.description);
        prop_assert_eq!(reparsed.signifiers.priority, parsed.signifiers.priority);
        prop_assert_eq!(reparsed.signifiers.created, parsed.signifiers.created);
        prop_assert_eq!(reparsed.signifiers.due, parsed.signifiers.due);
        prop_assert_eq!(reparsed.signifiers.scheduled, parsed.signifiers.scheduled);
        prop_assert_eq!(reparsed.signifiers.start, parsed.signifiers.start);
        prop_assert_eq!(reparsed.signifiers.done, parsed.signifiers.done);
        prop_assert_eq!(reparsed.signifiers.cancelled, parsed.signifiers.cancelled);
        // The serializer carries the recurrence rule text; the
        // "when done" flag is not part of TaskLineParts, so flag parity
        // is asserted against the fused scanner above, not here.
        prop_assert_eq!(reparsed.signifiers.recurrence, parsed.signifiers.recurrence);
        prop_assert_eq!(reparsed.signifiers.id, parsed.signifiers.id);
        prop_assert_eq!(reparsed.signifiers.depends_on, parsed.signifiers.depends_on);
        prop_assert_eq!(
            reparsed.signifiers.on_completion,
            parsed.signifiers.on_completion
        );
        prop_assert_eq!(reparsed.signifiers.tags, parsed.signifiers.tags);
    }
}
