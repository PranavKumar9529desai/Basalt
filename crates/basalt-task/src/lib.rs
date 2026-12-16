//! Task grammar domain layer (ADR-040, roadmap §3).
//!
//! Holds the task *grammar* — checkbox-char ↔ status, priority emoji ↔
//! level, the status cycle, signifier parsing, lossless line
//! serialization, and urgency scoring. Pure compute: depends on
//! `basalt-types` and on `basalt-parser` for the canonical task-checkbox
//! recognizer (ADR-0140 decision 38) shared with the fused scanner and
//! search extraction. Query execution over vault metadata lives in
//! `basalt-tables` (`task_query`), which depends on this crate for the
//! grammar. The ADR-012 fused scanner stays in `basalt-parser` (it scans
//! whole files during indexing).
//!
//! Dependency chain: `basalt-tables → basalt-task → basalt-parser →
//! basalt-types`. No cycles.

pub mod line;
pub mod recurrence;
pub mod serializer;
pub mod signifiers;
pub mod urgency;

pub use line::{parse_task_line, TaskLineRef};
pub use recurrence::{
    calculate_next_occurrence, next_recurrence_due, parse_recurrence_rule, today, RecurrenceRule,
    RecurrenceUnit,
};
pub use serializer::{build_task_line, TaskLineParts, TaskOverrides};
pub use signifiers::{
    is_signifier_token, next_in_cycle, parse_signifiers, priority_emoji, priority_from_emoji,
    priority_from_name, status_from_name, status_from_symbol, status_symbol, OwnedSignifiers,
    Signifiers, DEFAULT_STATUS_CYCLE,
};
pub use urgency::calculate_urgency;
