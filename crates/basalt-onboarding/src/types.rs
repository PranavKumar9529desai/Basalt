use serde::{Deserialize, Serialize};
use serde_json::Value;

// Compile the canonical Rust schema module from `basalt-types` directly into
// this crate: `basalt-onboarding` has no manifest dependency on `basalt-types`,
// and this keeps onboarding parity with the single schema source without a
// duplicate map.
#[path = "../../basalt-types/src/settings.rs"]
mod settings;

pub use settings::{
    SettingScope, SettingsMigrationConflict, SettingsMigrationReport, SettingsSchema,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum EntryStatus {
    Ready,
    Conflict,
    Skipped,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
pub struct PlanEntry {
    pub source: String,
    pub key: String,
    #[ts(type = "unknown")]
    pub value: Option<Value>,
    pub scope: SettingScope,
    pub status: EntryStatus,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, ts_rs::TS)]
pub struct PlanCounts {
    pub app_settings: usize,
    pub vault_settings: usize,
    pub conflicts: usize,
    pub skipped: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, ts_rs::TS)]
pub struct Plan {
    pub entries: Vec<PlanEntry>,
    pub counts: PlanCounts,
}

impl Plan {
    pub fn ready_entries(&self) -> impl Iterator<Item = &PlanEntry> {
        self.entries
            .iter()
            .filter(|entry| entry.status == EntryStatus::Ready)
    }

    #[must_use]
    pub fn ready_count(&self) -> usize {
        self.counts.app_settings + self.counts.vault_settings
    }
}

#[derive(Debug, Clone, Default)]
pub struct ObsidianFiles {
    pub files: std::collections::HashMap<String, Vec<u8>>,
    pub unreadable: Vec<String>,
}
