//! Native folder view evaluation.
//!
//! Evaluates the immediate contents of one vault folder (subfolders, notes,
//! and assets) for the native folder-view surface without depending on
//! `basalt-bases`: hidden segments are excluded, `.base` files are listed as
//! ordinary assets (no `<folderName>.base` auto-adoption), folder cards carry
//! an immediate `child_count` and up to three `preview_children` ordered by
//! the subfolder's saved state, and manual ordering interleaves folders and
//! files in stored order regardless of `folders_first`.

use serde::{Deserialize, Serialize};

mod evaluate;

pub use evaluate::{evaluate_folder_view, slice_folder_view_window};

#[cfg(test)]
#[path = "tests.rs"]
mod tests;

/// Card or list presentation for a folder view.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS, Default)]
#[serde(rename_all = "snake_case")]
pub enum FolderViewLayout {
    #[default]
    Cards,
    List,
}

/// Field a folder view sorts by.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS, Default)]
#[serde(rename_all = "snake_case")]
pub enum FolderViewSortField {
    #[default]
    Name,
    Modified,
    Created,
    Kind,
    Manual,
}

/// Sort direction for [`FolderViewSort`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS, Default)]
#[serde(rename_all = "snake_case")]
pub enum SortDirection {
    #[default]
    Asc,
    Desc,
}

/// Active sort for a folder view.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, ts_rs::TS)]
pub struct FolderViewSort {
    #[serde(default)]
    pub field: FolderViewSortField,
    #[serde(default)]
    pub direction: SortDirection,
}

fn default_version() -> u32 {
    1
}

fn default_folders_first() -> bool {
    true
}

/// Persisted per-folder view state (one `WorkspaceDb` row per folder).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
pub struct FolderViewState {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub layout: FolderViewLayout,
    #[serde(default)]
    pub sort: FolderViewSort,
    #[serde(default = "default_folders_first")]
    pub folders_first: bool,
    #[serde(default)]
    pub manual_order: Vec<String>,
}

impl Default for FolderViewState {
    fn default() -> Self {
        Self {
            version: default_version(),
            layout: FolderViewLayout::Cards,
            sort: FolderViewSort::default(),
            folders_first: true,
            manual_order: Vec::new(),
        }
    }
}

impl FolderViewState {
    /// Whether this state is exactly the default (nothing worth persisting).
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// Kind of a single folder-view entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum FolderViewEntryKind {
    Folder,
    Note,
    Asset,
}

/// One immediate entry inside the evaluated folder.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
pub struct FolderViewEntry {
    /// Vault-relative path (folders have no trailing slash).
    pub path: String,
    /// Display name: stem for `.md` notes, filename for assets, folder name.
    pub name: String,
    pub is_folder: bool,
    pub kind: FolderViewEntryKind,
    /// Lowercase extension without dot for files; `None` for folders.
    pub extension: Option<String>,
    /// Epoch milliseconds (the vault stores epoch seconds; scaled on read).
    pub modified_ms: Option<f64>,
    pub created_ms: Option<f64>,
    pub size_bytes: Option<f64>,
    /// Immediate children (subfolders + files); folders only.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub child_count: Option<u32>,
    /// Ordered immediate file paths for a folder card preview; folders only.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub preview_children: Option<Vec<String>>,
}

/// Result of evaluating one folder window.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
pub struct FolderViewResult {
    /// Normalized canonical folder path (`""` for vault root).
    pub folder_path: String,
    /// Last path segment, or `"Vault"` for root.
    pub display_name: String,
    pub state: FolderViewState,
    pub items: Vec<FolderViewEntry>,
    pub total_count: u32,
    pub offset: u32,
    pub has_more: bool,
}

/// Normalize a folder path: strip any `folder://` prefix, convert `\` to
/// `/`, and trim leading/trailing `/`.
pub fn normalize_folder_path(raw: &str) -> String {
    raw.strip_prefix("folder://")
        .unwrap_or(raw)
        .trim()
        .replace('\\', "/")
        .trim_matches('/')
        .trim()
        .to_string()
}
