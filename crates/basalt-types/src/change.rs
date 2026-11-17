//! Wire contract for vault change notifications (ADR-107 successor).
//!
//! One batch is published after a vault mutation commits. The batch carries
//! identity and relevance flags, never derived data: consumers own their copy
//! and pull the value from the authoritative index.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Who initiated the change. `App` writes are already known to the editor and
/// stay out of external disk reconciliation; `External` changes come
/// from the OS watcher and flow to every reconciling surface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub enum VaultChangeOrigin {
    App,
    External,
}

/// The kind of mutation. `Metadata` covers timestamps only, so the tree can
/// patch a node instead of re-deriving the whole projection on every save.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub enum VaultChangeKind {
    Created,
    Modified,
    Metadata,
    Removed,
}

/// One changed path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct VaultChange {
    pub path: String,
    /// Previous path for a rename/move; `None` for every other mutation.
    pub old_path: Option<String>,
    pub kind: VaultChangeKind,
    /// Present for `Metadata` changes.
    #[ts(type = "number | null")]
    pub mtime: Option<u64>,
    /// A tag/alias/frontmatter-tag list changed.
    pub tags_changed: bool,
    /// A link or embed changed.
    pub links_changed: bool,
    /// An attachment row was added, removed, or re-resolved.
    pub assets_changed: bool,
    /// The path set, leaf kind, or folder structure changed. `Modified`
    /// content edits are not structural.
    pub structural: bool,
}

/// One coalesced notification. `changes` is capped; when `truncated` is set,
/// consumers re-derive instead of patching.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct VaultChangeBatch {
    #[ts(type = "number")]
    pub generation: u64,
    #[ts(type = "number")]
    pub revision: u64,
    pub origin: VaultChangeOrigin,
    pub changes: Vec<VaultChange>,
    pub truncated: bool,
    pub needs_tree_refresh: bool,
    pub needs_link_refresh: bool,
    pub needs_assets_refresh: bool,
}
