//! Integration tests for the task query engine (ADR-040).

use basalt_tables::execute_query;
use basalt_tables::QueryResult;
use basalt_tables::{execute_task_query, TaskFilter, TaskQuery, TaskQueryError, TaskSort};
use basalt_types::TypedValue;
use basalt_vault::Vault;

/// Build a vault whose due dates are anchored to *today* so urgency scores
/// are deterministic regardless of when the suite runs.
fn vault_with_tasks(today: chrono::NaiveDate) -> Vault {
    let tomorrow = today + chrono::Duration::days(1);
    let due_today = today.format("%Y-%m-%d").to_string();
    let due_tomorrow = tomorrow.format("%Y-%m-%d").to_string();

    let mut vault = Vault::new();
    vault.add_note(
        "notes/alpha.md",
        &format!(
            "# Alpha\n\n- [ ] Buy groceries 🔼 📅 {due_today}\n- [x] Ship report 🔺\n- [ ] Water plants 🔽\n"
        ),
    );
    vault.add_note(
        "notes/beta.md",
        &format!(
            "# Beta\n\n- [ ] Call dentist 📅 {due_tomorrow}\n- [ ] Plan trip ⏫ 🔁 every week\n"
        ),
    );
    vault
}

fn assert_total(result: &QueryResult, expected: usize) {
    assert_eq!(
        result.total, expected,
        "total mismatch; rows: {:?}",
        result.rows
    );
}

fn first_row_path(row: &[TypedValue]) -> String {
    match &row[0] {
        TypedValue::Link { path, .. } => path.as_ref().clone(),
        _ => String::new(),
    }
}

fn first_row_desc(row: &[TypedValue]) -> String {
    match &row[1] {
        TypedValue::Text { value } => value.to_string(),
        _ => String::new(),
    }
}

fn first_row_status(row: &[TypedValue]) -> String {
    match &row[2] {
        TypedValue::Text { value } => value.to_string(),
        _ => String::new(),
    }
}

fn today() -> chrono::NaiveDate {
    chrono::Local::now().date_naive()
}

#[test]
fn task_query_returns_all_tasks_across_documents() {
    let vault = vault_with_tasks(today());
    let result = execute_task_query(&vault, None).unwrap();
    assert_total(&result, 5);
    // Columns: File, Description, Status, Priority, Due, Scheduled, Tags,
    // Urgency, Path, Line, Start, Created, Recurrence.
    assert_eq!(result.columns.len(), 13);
    let paths: Vec<String> = result.rows.iter().map(|r| first_row_path(r)).collect();
    assert_eq!(
        paths
            .iter()
            .filter(|p| p.as_str() == "notes/alpha.md")
            .count(),
        3
    );
    assert_eq!(
        paths
            .iter()
            .filter(|p| p.as_str() == "notes/beta.md")
            .count(),
        2
    );
}

#[test]
fn task_query_default_sort_is_urgency_desc() {
    let vault = vault_with_tasks(today());
    let result = execute_task_query(&vault, None).unwrap();
    // "Buy groceries" 🔼 + due today → urgency 30, the highest in the set
    assert_eq!(first_row_desc(&result.rows[0]), "Buy groceries");
}

#[test]
fn task_query_filters_by_status() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![TaskFilter {
            field: "status".into(),
            op: "equals".into(),
            value: "done".into(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_total(&result, 1);
    assert_eq!(first_row_status(&result.rows[0]), "done");
    assert_eq!(first_row_desc(&result.rows[0]), "Ship report");
}

#[test]
fn task_query_filters_by_description_contains() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![TaskFilter {
            field: "description".into(),
            op: "includes".into(),
            value: "plant".into(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_total(&result, 1);
    assert_eq!(first_row_desc(&result.rows[0]), "Water plants");
}

#[test]
fn task_query_filters_by_priority() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![TaskFilter {
            field: "priority".into(),
            op: "equals".into(),
            value: "highest".into(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_total(&result, 1);
    assert_eq!(first_row_desc(&result.rows[0]), "Ship report");
}

#[test]
fn task_query_filters_by_due_date_before() {
    let vault = vault_with_tasks(today());
    let tomorrow = (today() + chrono::Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    let query = TaskQuery {
        filters: vec![TaskFilter {
            field: "due".into(),
            op: "before".into(),
            value: tomorrow,
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    // Only "Buy groceries" has due < tomorrow
    assert_total(&result, 1);
    assert_eq!(first_row_desc(&result.rows[0]), "Buy groceries");
}

#[test]
fn task_query_filters_by_recurrence_exists() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![TaskFilter {
            field: "recurrence".into(),
            op: "exists".into(),
            value: String::new(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_total(&result, 1);
    assert_eq!(first_row_desc(&result.rows[0]), "Plan trip");
}

#[test]
fn task_query_sorts_by_due_date_ascending() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![],
        sorts: vec![TaskSort {
            field: "due".into(),
            reverse: false,
        }],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_eq!(first_row_desc(&result.rows[0]), "Buy groceries"); // due today
    assert_eq!(first_row_desc(&result.rows[1]), "Call dentist"); // due tomorrow
}

#[test]
fn task_query_sorts_by_due_date_descending() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![],
        sorts: vec![TaskSort {
            field: "due".into(),
            reverse: true,
        }],
        groups: vec![],
        limit: None,
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_eq!(first_row_desc(&result.rows[0]), "Call dentist");
}

#[test]
fn task_query_applies_limit() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![],
        sorts: vec![],
        groups: vec![],
        limit: Some(2),
    };
    let result = execute_task_query(&vault, Some(&query)).unwrap();
    assert_eq!(result.rows.len(), 2);
    assert_total(&result, 5); // total counts before limit
}

#[test]
fn task_query_no_tasks_returns_empty() {
    let mut vault = Vault::new();
    vault.add_note("notes/empty.md", "# Empty\n\nNo tasks here.\n");
    let result = execute_task_query(&vault, None).unwrap();
    assert_total(&result, 0);
    assert!(result.rows.is_empty());
}

#[test]
fn dql_task_query_uses_task_rows() {
    let vault = vault_with_tasks(today());
    let result = execute_query(&vault, "TASK FROM \"/\"").unwrap();
    assert_total(&result, 5);
    // DQL TASK renders a task list: File + Task.
    assert_eq!(result.columns.len(), 2);
    assert_eq!(result.columns[0].name, "File");
    assert_eq!(result.columns[1].name, "Task");
}

#[test]
fn dql_task_query_filters_and_limits() {
    let vault = vault_with_tasks(today());
    // Filter by status = "done"
    let result_done = execute_query(&vault, "TASK WHERE status = \"done\"").unwrap();
    assert_total(&result_done, 1);
    assert_eq!(first_row_desc(&result_done.rows[0]), "Ship report");

    // Filter by priority and limit
    let result_limit = execute_query(&vault, "TASK SORT due ASC LIMIT 2").unwrap();
    assert_eq!(result_limit.rows.len(), 2);
    assert_total(&result_limit, 5);
}

#[test]
fn dql_task_or_returns_union() {
    let vault = vault_with_tasks(today());
    let result = execute_query(
        &vault,
        r#"TASK WHERE priority = "high" OR priority = "low""#,
    )
    .unwrap();
    assert_total(&result, 2);
    let descriptions: std::collections::HashSet<_> =
        result.rows.iter().map(|row| first_row_desc(row)).collect();
    assert_eq!(
        descriptions,
        std::collections::HashSet::from(["Plan trip".to_string(), "Water plants".to_string()])
    );
}

#[test]
fn dql_task_not_wraps_comparison() {
    let vault = vault_with_tasks(today());
    let result = execute_query(&vault, r#"TASK WHERE NOT (priority = "high")"#).unwrap();
    assert_total(&result, 4);
}

#[test]
fn dql_task_in_list() {
    let vault = vault_with_tasks(today());
    let result = execute_query(&vault, r#"TASK WHERE priority IN ["high", "low"]"#).unwrap();
    assert_total(&result, 2);
}

#[test]
fn dql_task_from_uses_note_tags() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "---\ntags: [work]\n---\n- [ ] Alpha\n");
    vault.add_note("b.md", "- [ ] Beta\n");
    let result = execute_query(&vault, "TASK FROM #work").unwrap();
    assert_total(&result, 1);
    assert_eq!(first_row_desc(&result.rows[0]), "Alpha");
}

#[test]
fn dql_task_from_or_matches_either_tag() {
    let mut vault = Vault::new();
    vault.add_note("a.md", "---\ntags: [work]\n---\n- [ ] Alpha\n");
    vault.add_note("b.md", "- [ ] Beta\n");
    vault.add_note("c.md", "---\ntags: [personal]\n---\n- [ ] Gamma\n");
    let result = execute_query(&vault, "TASK FROM #work OR #personal").unwrap();
    assert_total(&result, 2);
    let descriptions: std::collections::HashSet<_> =
        result.rows.iter().map(|row| first_row_desc(row)).collect();
    assert_eq!(
        descriptions,
        std::collections::HashSet::from(["Alpha".to_string(), "Gamma".to_string()])
    );
}

#[test]
fn dql_task_group_by_uses_the_shared_pipeline() {
    let vault = vault_with_tasks(today());
    let result = execute_query(&vault, r#"TASK FROM "/" GROUP BY status"#).unwrap();
    assert!(result.total > 0);
    // Grouped task results carry File, Task, Group.
    assert_eq!(result.columns.len(), 3);
    assert_eq!(result.columns[2].name, "Group");
}

#[test]
fn task_filter_unknown_op_is_rejected() {
    let vault = vault_with_tasks(today());
    let query = TaskQuery {
        filters: vec![TaskFilter {
            field: "due".into(),
            op: "bogus".into(),
            value: "2026-01-01".into(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    assert!(matches!(
        execute_task_query(&vault, Some(&query)),
        Err(TaskQueryError::Unsupported(_))
    ));
}
#[test]
fn dql_task_text_not_equals_negates_equality() {
    let vault = vault_with_tasks(today());
    let result = execute_query(&vault, r#"TASK WHERE description != "Buy groceries""#).unwrap();
    assert_total(&result, 4);
    assert!(!result
        .rows
        .iter()
        .any(|row| first_row_desc(row) == "Buy groceries"));
}

#[test]
fn task_query_filters_by_blocked_and_blocking() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/dag.md",
        r#"# Tasks DAG
- [ ] Task 1 🆔 t1
- [ ] Task 2 ⛔ t1 🆔 t2
- [x] Task 3 🆔 t3
- [ ] Task 4 ⛔ t3
"#,
    );

    // Filter blocked tasks (t2 is blocked because t1 is incomplete; t4 is NOT blocked because t3 is done)
    let query_blocked = TaskQuery {
        filters: vec![TaskFilter {
            field: "is_blocked".into(),
            op: "equals".into(),
            value: "true".into(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result_blocked = execute_task_query(&vault, Some(&query_blocked)).unwrap();
    assert_eq!(result_blocked.rows.len(), 1);
    assert_eq!(first_row_desc(&result_blocked.rows[0]), "Task 2");

    // Filter blocking tasks (t1 is blocking because t2 depends on it and t1 is incomplete)
    let query_blocking = TaskQuery {
        filters: vec![TaskFilter {
            field: "is_blocking".into(),
            op: "equals".into(),
            value: "true".into(),
        }],
        sorts: vec![],
        groups: vec![],
        limit: None,
    };
    let result_blocking = execute_task_query(&vault, Some(&query_blocking)).unwrap();
    assert_eq!(result_blocking.rows.len(), 1);
    assert_eq!(first_row_desc(&result_blocking.rows[0]), "Task 1");
}

#[test]
fn task_inline_field_beats_page_frontmatter_and_signifiers() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/mixed.md",
        "---\np: page\n---\n\n- [ ] Pay invoice 📅 2024-01-01 [due:: 2024-12-25] [p:: task]\n",
    );

    let page_value = execute_query(&vault, r#"TASK WHERE p = "page""#).unwrap();
    assert_eq!(page_value.total, 0);
    let task_value = execute_query(&vault, r#"TASK WHERE p = "task""#).unwrap();
    assert_eq!(task_value.total, 1);
    let inline = execute_query(&vault, "TASK WHERE due = date(2024-12-25)").unwrap();
    assert_eq!(inline.total, 1);
    let signifier = execute_query(&vault, "TASK WHERE due = date(2024-01-01)").unwrap();
    assert_eq!(signifier.total, 0);
}

#[test]
fn task_fields_expose_section_and_completion_date() {
    let mut vault = Vault::new();
    vault.add_note(
        "notes/sections.md",
        "## Errands\n\n- [x] Buy milk ✅ 2024-01-07 [p:: 1] [annotation:: done]\n",
    );
    let by_section =
        execute_query(&vault, r#"TASK WHERE meta(section).subpath = "Errands""#).unwrap();
    assert_eq!(by_section.total, 1);
    let annotated = execute_query(&vault, "TASK WHERE annotated").unwrap();
    assert_eq!(annotated.total, 1);
    let completed = execute_query(&vault, "TASK WHERE completion = date(2024-01-07)").unwrap();
    assert_eq!(completed.total, 1);
}
