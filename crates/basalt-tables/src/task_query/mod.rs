//! Task query execution over vault metadata (ADR-040 §4, roadmap §3).
//!
//! Home of the task query engine — moved here from `basalt-task` (which keeps
//! the pure task *grammar*: checkbox/status parsing, signifier
//! serialization, urgency scoring). Query execution reads the vault and
//! builds `QueryResult` wire rows, so it belongs in the query-execution
//! crate alongside the DQL engine. This is the typed `get_tasks` panel API;
//! DQL `TASK` queries do not use it — they materialize task rows in
//! [`crate::task_row`] and run the shared expression pipeline.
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

mod deps;
mod exec;
mod from_wire;
mod plan;
mod predicate;
mod rows;
mod sort;
mod types;

pub use deps::TaskDepIndex;
pub use exec::{collect_matching_tasks, execute_collected_tasks, execute_task_query};
pub use plan::TaskPlan;
pub use types::{TaskFilter, TaskQuery, TaskQueryError, TaskSort};

#[cfg(test)]
mod tests;
