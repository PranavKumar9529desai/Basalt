use std::collections::HashMap;

use basalt_tables::{PageRow, PageRowError};
use basalt_types::{DecodedFrontmatterProperty, TaskData, TaskStatus, TypedValue};
use basalt_vault::Vault;

use super::source::CollectedRow;
use super::BaseRowError;

fn task_row_id(row: &PageRow) -> String {
    match row
        .frontmatter
        .iter()
        .find(|property| property.key == "line")
    {
        Some(property) => match &property.value {
            TypedValue::Number { value } => format!("{}#{}", row.path, *value as u64),
            _ => row.path.clone(),
        },
        None => row.path.clone(),
    }
}

pub(crate) fn collect_task_rows(
    vault: &Vault,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let (rows, page_errors) =
        basalt_tables::build_task_rows_collecting(vault, None, None, None, true, true, None);
    finish_task_rows(vault, rows, page_errors, backlinks)
}

/// Task rows for one note path only, without decoding the rest of the vault.
pub(crate) fn collect_task_rows_for_path(
    vault: &Vault,
    path: &str,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let (rows, page_errors) =
        match basalt_tables::collect_task_rows_for_path(vault, path, None, None, true, true) {
            Ok(rows) => (rows, Vec::new()),
            Err(error) => (Vec::new(), vec![error]),
        };
    finish_task_rows(vault, rows, page_errors, backlinks)
}

/// Shared page-error mapping and candidate decoration for full-vault and
/// per-path task collection.
fn finish_task_rows(
    vault: &Vault,
    rows: Vec<PageRow>,
    page_errors: Vec<PageRowError>,
    backlinks: Option<&HashMap<String, Vec<String>>>,
) -> (Vec<CollectedRow>, Vec<BaseRowError>) {
    let mut collected = Vec::new();
    let errors = page_errors
        .into_iter()
        .map(|error| BaseRowError {
            path: error.path.clone(),
            message: error.to_string(),
        })
        .collect();
    for mut row in rows {
        if let Some(backlinks) = backlinks {
            if let Some(sources) = backlinks.get(&row.path) {
                row.backlinks = sources.clone();
            }
        }
        let leaf_kind = vault.metadata(&row.path).and_then(|meta| meta.leaf_kind());
        collected.push(CollectedRow {
            row_id: task_row_id(&row),
            // Per-note revision (ADR-0140 §15): every task row of a note
            // shares the note's revision, so any edit to the note marks
            // exactly its rows dirty.
            revision: vault.note_revision(&row.path).unwrap_or(0),
            row,
            leaf_kind,
        });
    }
    (collected, errors)
}

/// Derived per-file task aggregates (`tasks.total|done|open`, #336 story 8),
/// materialized at candidate-building time. Real frontmatter always wins on
/// collision, so an author-defined key of the same name is kept verbatim.
pub(crate) fn insert_task_aggregates(row: &mut PageRow, tasks: &[TaskData]) {
    let total = tasks.len();
    let done = tasks
        .iter()
        .filter(|task| task.status == TaskStatus::Done)
        .count();
    let open = total - done;
    for (key, value) in [
        ("tasks.total", total),
        ("tasks.done", done),
        ("tasks.open", open),
    ] {
        if !row.frontmatter.iter().any(|property| property.key == key) {
            row.frontmatter.push(DecodedFrontmatterProperty {
                key_id: None,
                key: key.to_string(),
                value: TypedValue::Number {
                    value: value as f64,
                },
            });
        }
    }
}
