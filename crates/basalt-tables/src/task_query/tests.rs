fn matches_filter(path: &str, task: &TaskData, filter: &TaskFilter) -> bool {
    super::from_wire::from_filters(std::slice::from_ref(filter))
        .expect("test filter must parse")
        .matches(path, task, None)
}
use super::sort::sort_tasks;
use super::*;
use basalt_types::{TaskData, TaskPriority, TaskStatus};
use chrono::NaiveDate;

fn task(status: TaskStatus, priority: TaskPriority) -> TaskData {
    TaskData {
        line: 1,
        description: "test task".to_string(),
        status,
        priority,
        created: None,
        scheduled: None,
        start: None,
        due: None,
        done: None,
        cancelled: None,
        recurrence: None,
        recurrence_when_done: false,
        tags: Default::default(),
        id: None,
        depends_on: vec![],
        on_completion: None,
        ..TaskData::default()
    }
}

#[test]
fn status_matches_use_snake_case_wire_names() {
    // The old Debug-derived matching made these never match.
    let in_progress = task(TaskStatus::InProgress, TaskPriority::None);
    let on_hold = task(TaskStatus::OnHold, TaskPriority::None);

    let f = |op: &str, value: &str| TaskFilter {
        field: "status".into(),
        op: op.into(),
        value: value.into(),
    };
    assert!(matches_filter(
        "n.md",
        &in_progress,
        &f("equals", "in_progress")
    ));
    assert!(matches_filter(
        "n.md",
        &in_progress,
        &f("equals", "in progress")
    ));
    assert!(matches_filter("n.md", &on_hold, &f("equals", "on_hold")));
    assert!(matches_filter("n.md", &on_hold, &f("equals", "on hold")));
    assert!(!matches_filter(
        "n.md",
        &in_progress,
        &f("equals", "on_hold")
    ));
}

#[test]
fn not_done_excludes_cancelled_and_done() {
    let done = task(TaskStatus::Done, TaskPriority::None);
    let cancelled = task(TaskStatus::Cancelled, TaskPriority::None);
    let todo = task(TaskStatus::Todo, TaskPriority::None);
    let in_progress = task(TaskStatus::InProgress, TaskPriority::None);

    let not_done = TaskFilter {
        field: "status".into(),
        op: "not_done".into(),
        value: String::new(),
    };
    let done_filter = TaskFilter {
        field: "status".into(),
        op: "done".into(),
        value: String::new(),
    };
    assert!(matches_filter("n.md", &todo, &not_done));
    assert!(matches_filter("n.md", &in_progress, &not_done));
    assert!(!matches_filter("n.md", &done, &not_done));
    assert!(!matches_filter("n.md", &cancelled, &not_done));
    assert!(matches_filter("n.md", &done, &done_filter));
    assert!(matches_filter("n.md", &cancelled, &done_filter));
}

#[test]
fn priority_above_below_compare_numeric_rank() {
    let high = task(TaskStatus::Todo, TaskPriority::High);
    let low = task(TaskStatus::Todo, TaskPriority::Low);
    let f = |op: &str, value: &str| TaskFilter {
        field: "priority".into(),
        op: op.into(),
        value: value.into(),
    };
    assert!(matches_filter("n.md", &high, &f("above", "medium")));
    assert!(!matches_filter("n.md", &low, &f("above", "medium")));
    assert!(matches_filter("n.md", &low, &f("below", "medium")));
    assert!(matches_filter("n.md", &high, &f("equals", "high")));
}

#[test]
fn happens_sort_keeps_undated_last_in_both_directions() {
    let mut dated = task(TaskStatus::Todo, TaskPriority::None);
    dated.due = NaiveDate::from_ymd_opt(2024, 1, 7);
    let undated = task(TaskStatus::Todo, TaskPriority::None);

    let mut tasks = vec![
        ("undated.md".to_string(), undated),
        ("dated.md".to_string(), dated),
    ];
    let sort = |reverse: bool| {
        vec![TaskSort {
            field: "happens".into(),
            reverse,
        }]
    };
    sort_tasks(
        &mut tasks,
        &sort(false),
        None,
        NaiveDate::from_ymd_opt(2024, 1, 15).unwrap(),
    );
    assert_eq!(tasks[0].0, "dated.md");
    assert_eq!(tasks[1].0, "undated.md");
    sort_tasks(
        &mut tasks,
        &sort(true),
        None,
        NaiveDate::from_ymd_opt(2024, 1, 15).unwrap(),
    );
    assert_eq!(tasks[0].0, "dated.md");
    assert_eq!(tasks[1].0, "undated.md");
}

#[test]
fn status_sort_uses_wire_names() {
    let mut tasks = vec![
        (
            "on_hold.md".to_string(),
            task(TaskStatus::OnHold, TaskPriority::None),
        ),
        (
            "todo.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::None),
        ),
        (
            "in_progress.md".to_string(),
            task(TaskStatus::InProgress, TaskPriority::None),
        ),
    ];
    sort_tasks(
        &mut tasks,
        &[TaskSort {
            field: "status".into(),
            reverse: false,
        }],
        None,
        NaiveDate::from_ymd_opt(2024, 1, 15).unwrap(),
    );
    let names: Vec<&str> = tasks.iter().map(|(p, _)| p.as_str()).collect();
    assert_eq!(names, vec!["in_progress.md", "on_hold.md", "todo.md"]);
}

#[test]
fn top_k_matches_full_sort_then_truncate() {
    // Build 8 tasks with distinct urgency (highest priority + overdue = high urgency,
    // lowest priority + no date = low urgency). sort_tasks with limit=3 must return
    // the same top 3 as a full sort followed by truncate(3).
    let overdue = NaiveDate::from_ymd_opt(2024, 1, 10).unwrap();
    let soon = NaiveDate::from_ymd_opt(2024, 1, 18).unwrap();

    let mut tasks = vec![
        (
            "c.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::Low),
        ),
        (
            "a.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::Highest),
        ),
        (
            "f.md".to_string(),
            task(TaskStatus::Done, TaskPriority::None),
        ),
        (
            "d.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::Medium),
        ),
        (
            "b.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::High),
        ),
        (
            "g.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::Lowest),
        ),
        (
            "e.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::None),
        ),
        (
            "h.md".to_string(),
            task(TaskStatus::Todo, TaskPriority::None),
        ),
    ];
    // Assign dates that create a spread of urgency scores.
    tasks[0].1.due = Some(overdue);
    tasks[1].1.due = Some(overdue);
    tasks[2].1.due = Some(overdue);
    tasks[4].1.due = Some(soon);

    // Full sort + truncate(3) for reference.
    let mut expected = tasks.clone();
    sort_tasks(
        &mut expected,
        &[],
        None,
        NaiveDate::from_ymd_opt(2024, 1, 15).unwrap(),
    );
    expected.truncate(3);
    let expected_paths: Vec<&str> = expected.iter().map(|(p, _)| p.as_str()).collect();

    // Top-K selection.
    sort_tasks(
        &mut tasks,
        &[],
        Some(3),
        NaiveDate::from_ymd_opt(2024, 1, 15).unwrap(),
    );
    let topk_paths: Vec<&str> = tasks.iter().map(|(p, _)| p.as_str()).collect();

    assert_eq!(
        topk_paths, expected_paths,
        "top-k must match full sort + truncate"
    );
}

#[test]
fn tags_filter_matches_with_or_without_hash() {
    let mut t = task(TaskStatus::Todo, TaskPriority::None);
    t.tags = vec!["work".into(), "project/alpha".into()].into();
    let f = |value: &str| TaskFilter {
        field: "tags".into(),
        op: "includes".into(),
        value: value.into(),
    };
    assert!(matches_filter("n.md", &t, &f("work")));
    assert!(matches_filter("n.md", &t, &f("#work")));
    assert!(matches_filter("n.md", &t, &f("project"))); // nested
    assert!(!matches_filter("n.md", &t, &f("urgent")));
}

#[test]
fn tags_filter_uses_canonical_tag_identity() {
    let mut t = task(TaskStatus::Todo, TaskPriority::None);
    t.tags = vec!["a/bc".into(), "Café".into()].into();
    let f = |value: &str| TaskFilter {
        field: "tags".into(),
        op: "includes".into(),
        value: value.into(),
    };

    // Whole segments only: `a/b` must not reach into `a/bc`.
    assert!(!matches_filter("n.md", &t, &f("a/b")));
    assert!(matches_filter("n.md", &t, &f("*/bc")));

    // The same NFC identity the index and tag records use.
    assert!(matches_filter("n.md", &t, &f("cafe\u{301}")));
    assert!(matches_filter("n.md", &t, &f("CAFÉ")));

    // A hex-colour token cannot name a tag, so the operand is rejected at
    // the query seam instead of silently matching nothing.
    let invalid = f("fff");
    assert!(super::from_wire::from_filters(std::slice::from_ref(&invalid)).is_err());
}
