mod engine;
pub mod expr;
mod grouping;
mod output;
mod page_row;
mod query;
mod source_resolve;
mod task_query;
mod task_row;

pub use expr::{
    collect_expr_fields, current_today, eval_expr, eval_to_typed, eval_to_value, eval_with_scope,
    EvalCtx, NaiveDate, Scope, Value,
};
pub use page_row::{
    build_page_row_full, build_page_row_projected_full, project_inline_values, PageRow, PageRowError,
};
pub use task_row::{build_task_rows, build_task_rows_collecting, collect_task_rows_for_path};

pub use engine::{execute_query, DqlError};
pub use query::{QueryColumn, QueryColumnType, QueryResult};
pub use task_query::{
    collect_matching_tasks, execute_collected_tasks, execute_task_query, TaskDepIndex, TaskFilter,
    TaskPlan, TaskQuery, TaskQueryError, TaskSort,
};
