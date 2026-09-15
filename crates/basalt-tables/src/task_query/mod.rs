//! Task query execution over vault metadata (ADR-048 §4, roadmap §3).
//!
//! Migrated from `basalt-tables/src/output.rs` + `urgency.rs` with bug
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
//!
//! `basalt-tables` re-exports these types and the entry point so the DQL
//! `TASK` branch and the `get_tasks` IPC wire shape are untouched.

mod exec;
mod filter;
mod rows;
mod sort;
mod types;

pub use exec::{
    collect_matching_tasks, collect_tasks, execute_collected_tasks,
    execute_collected_tasks_filtered, execute_task_query,
};
pub use types::{TaskFilter, TaskQuery, TaskQueryError, TaskSort};

#[cfg(test)]
mod tests;
