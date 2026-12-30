//! DAG dependency index for task queries (ADR-040).
//!
//! Resolves whether a task `is_blocked` by an incomplete dependency,
//! or `is_blocking` another incomplete task.

use basalt_types::TaskData;
use std::collections::HashSet;

/// Index of task dependency relationships over a set of tasks.
#[derive(Debug, Default)]
pub struct TaskDepIndex {
    /// Task IDs that are currently incomplete (not done, not cancelled).
    incomplete_ids: HashSet<String>,
    /// Task IDs that are depended upon by an incomplete task.
    blocking_ids: HashSet<String>,
}

impl TaskDepIndex {
    #[must_use]
    pub fn build(tasks: &[(String, TaskData)]) -> Self {
        Self::from_tasks(tasks.iter().map(|(_, task)| task))
    }

    pub(crate) fn build_refs(tasks: &[(&str, &TaskData)]) -> Self {
        Self::from_tasks(tasks.iter().map(|(_, task)| *task))
    }

    fn from_tasks<'a>(tasks: impl IntoIterator<Item = &'a TaskData>) -> Self {
        let mut incomplete_ids = HashSet::new();
        let mut blocking_ids = HashSet::new();

        for task in tasks {
            if !task.is_done() {
                if let Some(id) = task.id() {
                    incomplete_ids.insert(id.to_string());
                }
                for dep in task.depends_on() {
                    blocking_ids.insert(dep.clone());
                }
            }
        }

        Self {
            incomplete_ids,
            blocking_ids,
        }
    }

    /// A task is blocked if it is incomplete and has at least one dependency
    /// that is also incomplete.
    #[must_use]
    pub fn is_blocked(&self, task: &TaskData) -> bool {
        if task.is_done() {
            return false;
        }
        task.depends_on()
            .iter()
            .any(|dep| self.incomplete_ids.contains(dep))
    }

    /// A task is blocking if it is incomplete and its ID is depended on by
    /// another incomplete task.
    #[must_use]
    pub fn is_blocking(&self, task: &TaskData) -> bool {
        if task.is_done() {
            return false;
        }
        task.id()
            .is_some_and(|id| self.blocking_ids.contains(id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::TaskStatus;

    fn make_task(id: Option<&str>, deps: &[&str], done: bool) -> TaskData {
        let mut task = TaskData {
            status: if done {
                TaskStatus::Done
            } else {
                TaskStatus::Todo
            },
            ..Default::default()
        };
        if let Some(id) = id {
            task.set_id(id);
        }
        for dep in deps {
            task.push_dependency(*dep);
        }
        task
    }

    #[test]
    fn test_dag_blocked_and_blocking() {
        let t1 = ("note.md".to_string(), make_task(Some("t1"), &[], false));
        let t2 = ("note.md".to_string(), make_task(Some("t2"), &["t1"], false));
        let t3 = ("note.md".to_string(), make_task(None, &[], true));

        let tasks = vec![t1, t2, t3];
        let index = TaskDepIndex::build(&tasks);

        assert!(!index.is_blocked(&tasks[0].1));
        assert!(index.is_blocking(&tasks[0].1));

        assert!(index.is_blocked(&tasks[1].1));
        assert!(!index.is_blocking(&tasks[1].1));

        assert!(!index.is_blocked(&tasks[2].1));
        assert!(!index.is_blocking(&tasks[2].1));
    }

    #[test]
    fn test_unblocked_when_dependency_done() {
        let t1 = ("note.md".to_string(), make_task(Some("t1"), &[], true)); // Done
        let t2 = ("note.md".to_string(), make_task(Some("t2"), &["t1"], false));

        let tasks = vec![t1, t2];
        let index = TaskDepIndex::build(&tasks);

        assert!(!index.is_blocked(&tasks[1].1));
        assert!(!index.is_blocking(&tasks[0].1));
    }
}
