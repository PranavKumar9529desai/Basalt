use serde::{Deserialize, Serialize};

pub use basalt_types::AssetInfo;

/// Result of a vault asset consistency audit.
#[derive(Serialize, Deserialize, Debug, Clone, ts_rs::TS)]
pub struct AssetAuditReport {
    /// Assets with zero embeds and zero backlinks.
    pub orphan_count: usize,
    /// Asset groups sharing the same content_hash (each group contributes group_size - 1 duplicates).
    pub duplicate_count: usize,
    /// Full asset list for the frontend to display.
    pub assets: Vec<AssetInfo>,
}
