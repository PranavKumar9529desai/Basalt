//! Task query execution over vault metadata (ADR-040 §4, roadmap §3).
//!
//! Home of the task query engine — moved here from `basalt-task` (which keeps
//! the pure task *grammar*: checkbox/status parsing, signifier
//! serialization, urgency scoring). Query execution reads the vault and
//! builds `QueryResult` wire rows, so it belongs in the query-execution
//! crate alongside the DQL engine. `basalt-tables` re-exports the entry
//! points so the DQL `TASK` branch and the `get_tasks` IPC wire shape are
//! untouched.
//!
//! Relocated from `basalt-tables/src/output.rs` + `urgency.rs` with bug
//! fixes applied in the same move (roadmap §2.2):
//!
//! - **Status matching by enum name.** `TaskStatus::name()` returns the
//!   serde `snake_case` wire names (`in_progress`, `on_hold`, `non_task`),
//!   fixing the old `Debug`-derived `"inprogress"`/`"onhold"` that never
//!   matched filters or the Status column.
//! - **`not done` excludes cancelled.** The parser now emits dedicated
//!   `done` / `not_done` ops backed by `TaskData::is_done()` /
//!   `is_todo()` instead of a `not_equals done` name comparison.
//! - **`sort by happens` keeps undated tasks last** in both directions
//!   (`date_field_cmp`), consistent with the other date sorts.

pub mod deps;
mod dql;
mod exec;
mod filter;
mod rows;
mod sort;
mod types;

pub use deps::TaskDepIndex;
pub use dql::plan_to_task_query;
pub use exec::{
    collect_matching_tasks, collect_tasks, execute_collected_tasks,
    execute_collected_tasks_filtered, execute_task_query,
};
pub use types::{TaskFilter, TaskQuery, TaskQueryError, TaskSort};

#[cfg(test)]
mod tests;
