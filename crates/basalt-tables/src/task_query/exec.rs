use super::{
    deps::TaskDepIndex,
    plan::TaskPlan,
    rows::{task_columns, task_to_row},
    sort::sort_tasks,
    types::{TaskQuery, TaskQueryError},
};
use crate::query::QueryResult;
use basalt_parser::query::{QueryPlan, SourceFilter};
use basalt_types::{FileMetadata, TaskData, TypedValue};
use basalt_vault::Vault;

pub fn collect_matching_tasks(vault: &Vault, plan: &TaskPlan) -> Vec<(String, TaskData)> {
    if plan.predicate.needs_deps() {
        let mut tasks = collect_without_predicate(vault, plan.source.as_ref());
        let dep_index = TaskDepIndex::build(&tasks);
        tasks.retain(|(path, t)| plan.predicate.matches(path, t, Some(&dep_index)));
        return tasks;
    }
    let mut tasks = Vec::new();
    for (_id, path, meta) in vault.notes() {
        if !source_matches(path, meta, plan.source.as_ref()) {
            continue;
        }
        for task in &meta.tasks {
            if plan.predicate.matches(path, task, None) {
                tasks.push((path.to_string(), task.clone()));
            }
        }
    }
    tasks
}
fn collect_without_predicate(
    vault: &Vault,
    source: Option<&SourceFilter>,
) -> Vec<(String, TaskData)> {
    let mut tasks = Vec::new();
    for (_id, path, meta) in vault.notes() {
        if source_matches(path, meta, source) {
            for task in &meta.tasks {
                tasks.push((path.to_string(), task.clone()));
            }
        }
    }
    tasks
}
fn source_matches(path: &str, meta: &FileMetadata, source: Option<&SourceFilter>) -> bool {
    match source {
        None => true,
        Some(src) => crate::page_row::matches_source_raw(
            path.rfind('/').map(|i| &path[..i]).unwrap_or(""),
            &meta.tags,
            &meta.links,
            src,
        ),
    }
}

pub fn execute_task_query(
    vault: &Vault,
    query: Option<&TaskQuery>,
) -> Result<QueryResult, TaskQueryError> {
    execute_plan(vault, &TaskPlan::from_query(query)?)
}
pub fn execute_dql_task_query(
    vault: &Vault,
    plan: &QueryPlan,
) -> Result<QueryResult, TaskQueryError> {
    execute_plan(vault, &TaskPlan::from_dql(plan)?)
}
fn execute_plan(vault: &Vault, plan: &TaskPlan) -> Result<QueryResult, TaskQueryError> {
    execute_collected_tasks(collect_matching_tasks(vault, plan), plan)
}

pub fn execute_collected_tasks(
    tasks: Vec<(String, TaskData)>,
    plan: &TaskPlan,
) -> Result<QueryResult, TaskQueryError> {
    let columns = task_columns();
    let mut tasks = tasks;
    let total = tasks.len();
    let today = chrono::Local::now().date_naive();
    sort_tasks(&mut tasks, &plan.sorts, plan.limit, today);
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
