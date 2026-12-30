use super::{
    deps::TaskDepIndex,
    plan::TaskPlan,
    rows::{task_columns, task_to_row},
    sort::{sort_task_refs, sort_tasks},
    types::{TaskQuery, TaskQueryError},
};
use crate::query::QueryResult;
use basalt_parser::query::SourceFilter;
use basalt_types::{TaskData, TypedValue};
use basalt_vault::{MetadataRef, Vault};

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
        for task in meta.tasks() {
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
            for task in meta.tasks() {
                tasks.push((path.to_string(), task.clone()));
            }
        }
    }
    tasks
}
fn source_matches(path: &str, meta: MetadataRef<'_>, source: Option<&SourceFilter>) -> bool {
    match source {
        None => true,
        Some(src) => {
            let tags = meta.tags();
            let links = meta.links();
            crate::page_row::matches_source_raw(
                path.rfind('/').map(|i| &path[..i]).unwrap_or(""),
                &tags,
                &links,
                src,
            )
        }
    }
}

pub fn execute_task_query(
    vault: &Vault,
    query: Option<&TaskQuery>,
) -> Result<QueryResult, TaskQueryError> {
    execute_plan(vault, &TaskPlan::from_query(query)?)
}
fn execute_plan(vault: &Vault, plan: &TaskPlan) -> Result<QueryResult, TaskQueryError> {
    let today = chrono::Local::now().date_naive();
    let mut matched: Vec<(&str, &TaskData)> = Vec::new();
    if plan.predicate.needs_deps() {
        let mut candidates: Vec<(&str, &TaskData)> = Vec::new();
        for (_id, path, meta) in vault.notes() {
            if !source_matches(path, meta, plan.source.as_ref()) {
                continue;
            }
            for task in meta.tasks() {
                candidates.push((path, task));
            }
        }
        let dep_index = TaskDepIndex::build_refs(&candidates);
        matched = candidates
            .into_iter()
            .filter(|(path, task)| plan.predicate.matches(path, task, Some(&dep_index)))
            .collect();
    } else {
        for (_id, path, meta) in vault.notes() {
            if !source_matches(path, meta, plan.source.as_ref()) {
                continue;
            }
            for task in meta.tasks() {
                if plan.predicate.matches(path, task, None) {
                    matched.push((path, task));
                }
            }
        }
    }
    let columns = task_columns();
    let total = matched.len();
    sort_task_refs(&mut matched, &plan.sorts, plan.limit, today);
    let rows: Vec<Vec<TypedValue>> = matched
        .iter()
        .map(|(path, task)| task_to_row(task, path, today))
        .collect();
    Ok(QueryResult {
        columns,
        rows,
        total,
    })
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
