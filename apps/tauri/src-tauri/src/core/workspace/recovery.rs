use redb::TableDefinition;
use serde::{Deserialize, Serialize};

pub const FILE_RECOVERY_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("file_recovery");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileRecoverySnapshot {
    pub path: String,
    pub timestamp: u64,
    pub content: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileRecoveryMeta {
    pub path: String,
    pub timestamp: u64,
    pub size_bytes: usize,
    pub reason: String,
}
