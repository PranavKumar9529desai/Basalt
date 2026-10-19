use serde::{Deserialize, Serialize};

/// Errors produced while constructing or executing a task plan.
#[derive(Debug, thiserror::Error)]
pub enum TaskQueryError {
    /// The query used a construct the task engine cannot represent.
    #[error("{0}")]
    Unsupported(String),
}

/// A single filter predicate for task queries.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskFilter {
    /// Field to filter on: "status", "due", "priority", "description",
    /// "tags", "path", "folder", "filename", "recurrence", "depends_on",
    /// "scheduled", "start", "created", "happens".
    pub field: String,
    /// Comparison operator: "equals", "not_equals", "above", "below",
    /// "before", "after", "on_or_before", "on_or_after", "includes",
    /// "is_empty", "exists", plus the status semantics "done"/"not_done".
    pub op: String,
    /// Filter value (string representation; dates as YYYY-MM-DD).
    pub value: String,
}

/// Sort specification for task queries.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskSort {
    /// Field to sort by: "due", "priority", "urgency", "status",
    /// "description", "path", "scheduled", "start", "happens", "created",
    /// "line".
    pub field: String,
    /// Sort direction.
    pub reverse: bool,
}

/// Complete task query specification.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TaskQuery {
    /// AND-combined filter predicates.
    pub filters: Vec<TaskFilter>,
    /// Sort specifications (applied in order).
    pub sorts: Vec<TaskSort>,
    /// Group-by fields (produce section headings).
    pub groups: Vec<String>,
    /// Maximum number of tasks to return.
    pub limit: Option<usize>,
}
