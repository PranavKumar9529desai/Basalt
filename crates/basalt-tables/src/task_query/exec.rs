use basalt_types::{TaskData, TypedValue};
use basalt_vault::Vault;

use crate::query::QueryResult;

use super::deps::TaskDepIndex;
use super::filter::{matches_prepared, matches_prepared_with_deps, prepare_filter, PreparedFilter};
use super::rows::{task_columns, task_to_row};
use super::sort::sort_tasks;
use super::types::{TaskFilter, TaskQuery, TaskQueryError};
/// Collect all tasks from the vault, with their source file paths.
///
/// The **only** phase of query execution that reads the vault — callers in
/// the IPC layer scope the vault lock to exactly this call, then drop the
/// lock before running [`execute_collected_tasks`] (ADR-038: queries must
/// not hold `AppState` locks or block the WebView main thread).
pub fn collect_tasks(vault: &Vault) -> Vec<(String, TaskData)> {
    let mut tasks = Vec::new();
    for (_node_id, path, meta) in vault.notes() {
        for task in &meta.tasks {
            tasks.push((path.to_string(), task.clone()));
        }
    }
    tasks
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/// Task query: real task data from vault metadata (ADR-040).
///
/// Iterates all documents in the vault, collects tasks, applies
/// filters/sorts/limits, and returns rich task query results.
pub fn execute_task_query(
    vault: &Vault,
    query: Option<&TaskQuery>,
) -> Result<QueryResult, TaskQueryError> {
    let filters = query.map(|q| q.filters.as_slice()).unwrap_or(&[]);
    execute_collected_tasks_filtered(collect_matching_tasks(vault, filters), query)
}

/// Run the full filter → sort → limit → row pipeline against
/// already-collected tasks. Does **not** touch the vault — safe to execute
/// outside any lock (the IPC layer collects under a brief read lock, drops
/// it, then calls this off-thread). This public entry point applies filters
/// itself for callers that provide an unfiltered collection.
pub fn execute_collected_tasks(
    tasks: Vec<(String, TaskData)>,
    query: Option<&TaskQuery>,
) -> Result<QueryResult, TaskQueryError> {
    execute_collected_tasks_inner(tasks, query, true)
}

/// Execute a task query after the caller has already applied the query
/// filters while borrowing the vault metadata. This is the hot path used by
/// `get_tasks` and `execute_task_query`: filtering twice would scan and test
/// every surviving task a second time after the vault lock is released.
pub fn execute_collected_tasks_filtered(
    tasks: Vec<(String, TaskData)>,
    query: Option<&TaskQuery>,
) -> Result<QueryResult, TaskQueryError> {
    execute_collected_tasks_inner(tasks, query, false)
}

pub(crate) fn execute_collected_tasks_inner(
    tasks: Vec<(String, TaskData)>,
    query: Option<&TaskQuery>,
    apply_filters: bool,
) -> Result<QueryResult, TaskQueryError> {
    let columns = task_columns();
    let mut tasks = tasks;
    let today = chrono::Local::now().date_naive();

    // Apply filters. Values are pre-lowered once per query (ADR-023) — the
    // per-task retain loop only touches `matches_prepared` (allocation-free
    // for ASCII text; no per-task `.to_lowercase()`).
    if apply_filters {
        if let Some(q) = query {
            let prepared: Vec<PreparedFilter<'_>> = q.filters.iter().map(prepare_filter).collect();
            let dep_index = if q.filters.iter().any(|f| {
                matches!(
                    f.field.as_str(),
                    "is_blocked" | "blocked" | "is_blocking" | "blocking"
                )
            }) {
                Some(TaskDepIndex::build(&tasks))
            } else {
                None
            };
            for pf in &prepared {
                tasks.retain(|(path, t)| {
                    matches_prepared_with_deps(path, t, pf, dep_index.as_ref())
                });
            }
        }
    }

    let total = tasks.len();

    // Sort (+ top-K limit selection in a single pass). `total` stays
    // pre-limit so the "X of Y tasks" footer shows the full match count.
    if let Some(q) = query {
        sort_tasks(&mut tasks, &q.sorts, q.limit, today);
    } else {
        sort_tasks(&mut tasks, &[], None, today);
    }

    // Build rows.
    let rows: Vec<Vec<TypedValue>> = tasks
        .iter()
        .map(|(path, task)| task_to_row(task, path, today))
        .collect();

    Ok(QueryResult {
        columns,
        rows,
        total,
    })
}

/// Fused collect + filter in a single pass over vault metadata
/// (ADR-037 §1 (Predicate & Source Push-Down) predicate push-down).
///
/// The **only** vault-touching phase — the IPC layer scopes the vault lock
/// to exactly this call. Filters are evaluated against **borrowed** tasks
/// inside the iteration and `TaskData` clones + path strings are created
/// ONLY for survivors, so a query matching 500 of 30k tasks clones 500
/// structs instead of 30k + retaining away the rest.
///
/// With no filters this degenerates to [`collect_tasks`].
pub fn collect_matching_tasks(vault: &Vault, filters: &[TaskFilter]) -> Vec<(String, TaskData)> {
    if filters.is_empty() {
        return collect_tasks(vault);
    }
    let has_dep_filter = filters.iter().any(|f| {
        matches!(
            f.field.as_str(),
            "is_blocked" | "blocked" | "is_blocking" | "blocking"
        )
    });
    if has_dep_filter {
        let mut tasks = collect_tasks(vault);
        let dep_index = TaskDepIndex::build(&tasks);
        let prepared: Vec<PreparedFilter<'_>> = filters.iter().map(prepare_filter).collect();
        for pf in &prepared {
            tasks.retain(|(path, t)| matches_prepared_with_deps(path, t, pf, Some(&dep_index)));
        }
        return tasks;
    }
    let prepared: Vec<PreparedFilter<'_>> = filters.iter().map(prepare_filter).collect();
    let mut tasks = Vec::new();
    for (_node_id, path, meta) in vault.notes() {
        for task in &meta.tasks {
            if prepared.iter().all(|pf| matches_prepared(path, task, pf)) {
                tasks.push((path.to_string(), task.clone()));
            }
        }
    }
    tasks
}
