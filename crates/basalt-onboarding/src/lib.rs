//! Pure import planning for supported Obsidian vault settings.

pub mod files;
pub mod plan;
pub mod types;
pub mod validate;
mod sources;

pub use plan::plan_import;
pub use types::{EntryStatus, ObsidianFiles, Plan, PlanCounts, PlanEntry, SettingScope};
pub use validate::{scope_of, validate_target, IMPORT_KEYS};
