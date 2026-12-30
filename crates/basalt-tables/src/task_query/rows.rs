use chrono::NaiveDate;

use basalt_types::{TaskData, TypedValue};

use crate::query::{QueryColumn, QueryColumnType};

use basalt_task::calculate_urgency;

// ---------------------------------------------------------------------------
// Output columns
// ---------------------------------------------------------------------------

/// Columns for task query results.
///
/// Appending (NOT inserting) is a wire-contract rule: the frontend
/// `renderTaskQueryResult` addresses rows by stable positional indices
/// (0..=9), so new anchor columns — Start, Created, Recurrence — land at
/// 10..=12. Absent values ship as `TypedValue::Null` (three-state cells:
/// present date / rule, `Null`).
pub(crate) fn task_columns() -> Vec<QueryColumn> {
    vec![
        QueryColumn {
            name: "File".to_string(),
            type_: QueryColumnType::Link,
        },
        QueryColumn {
            name: "Description".to_string(),
            type_: QueryColumnType::Text,
        },
        QueryColumn {
            name: "Status".to_string(),
            type_: QueryColumnType::Text,
        },
        QueryColumn {
            name: "Priority".to_string(),
            type_: QueryColumnType::Text,
        },
        QueryColumn {
            name: "Due".to_string(),
            type_: QueryColumnType::Date,
        },
        QueryColumn {
            name: "Scheduled".to_string(),
            type_: QueryColumnType::Date,
        },
        QueryColumn {
            name: "Tags".to_string(),
            type_: QueryColumnType::List,
        },
        QueryColumn {
            name: "Urgency".to_string(),
            type_: QueryColumnType::Number,
        },
        QueryColumn {
            name: "Path".to_string(),
            type_: QueryColumnType::Text,
        },
        QueryColumn {
            name: "Line".to_string(),
            type_: QueryColumnType::Number,
        },
        QueryColumn {
            name: "Start".to_string(),
            type_: QueryColumnType::Date,
        },
        QueryColumn {
            name: "Created".to_string(),
            type_: QueryColumnType::Date,
        },
        QueryColumn {
            name: "Recurrence".to_string(),
            type_: QueryColumnType::Text,
        },
    ]
}

/// Serialize a `TaskData` into a row of `TypedValue`s.
pub(crate) fn task_to_row(task: &TaskData, path: &str, today: NaiveDate) -> Vec<TypedValue> {
    vec![
        TypedValue::Link {
            name: Box::new(
                path.rsplit('/')
                    .next()
                    .unwrap_or(path)
                    .trim_end_matches(".md")
                    .to_string(),
            ),
            path: Box::new(path.to_string()),
        },
        TypedValue::Text {
            value: task.description.clone().into(),
        },
        TypedValue::Text {
            value: task.status.name().to_string().into(),
        },
        TypedValue::Text {
            value: task.priority.name().to_string().into(),
        },
        task.due()
            .map(|d| TypedValue::Date {
                value: d.to_string().into(),
            })
            .unwrap_or(TypedValue::Null),
        task.scheduled()
            .map(|d| TypedValue::Date {
                value: d.to_string().into(),
            })
            .unwrap_or(TypedValue::Null),
        TypedValue::List {
            items: task
                .tags
                .iter()
                .map(|t| TypedValue::Text {
                    value: t.to_string().into(),
                })
                .collect(),
        },
        TypedValue::Number {
            value: calculate_urgency(task, today) as f64,
        },
        TypedValue::Text {
            value: path.to_string().into(),
        },
        TypedValue::Number {
            value: task.line as f64,
        },
        // Anchor fields (Phase 2): every task carries a start/created date
        // and a recurrence rule as either the value or Null — the frontend
        // gates display on `hideStart`/`hideCreated`/`hideRecurrence`.
        task.start()
            .map(|d| TypedValue::Date {
                value: d.to_string().into(),
            })
            .unwrap_or(TypedValue::Null),
        task.created()
            .map(|d| TypedValue::Date {
                value: d.to_string().into(),
            })
            .unwrap_or(TypedValue::Null),
        match task.recurrence() {
            Some(rule) if !rule.is_empty() => TypedValue::Text {
                value: rule.to_string().into(),
            },
            _ => TypedValue::Null,
        },
    ]
}
