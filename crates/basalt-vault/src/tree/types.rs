use basalt_types::DocumentKind;
use serde::{Deserialize, Serialize};

/// Discriminates between a file and a directory in the vault tree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    File,
    Folder,
}

/// A single row in the pre-order DFS flat tree that Rust builds and the
/// frontend renders directly.  The frontend never needs to construct or sort
/// the tree — it only tracks which folders the user has opened.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct FlatTreeNode {
    /// Display name (the last path segment, e.g. `"api.md"` or `"docs"`).
    pub name: String,

    /// Canonical vault-relative path using forward slashes; the stable item ID.
    pub path: String,

    /// Whether this node is a file or a directory.
    pub kind: NodeKind,

    /// Indentation level (0 = immediate child of vault root).
    pub depth: u32,

    /// Number of immediate children. Always 0 for files.
    pub child_count: u32,

    /// Leaf kind: indexed content classification or deterministic non-`.md`
    /// extension classification. `None` for `.md` files pending indexing and
    /// for files with no document surface (images, PDFs, binaries).
    #[ts(optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf_kind: Option<DocumentKind>,

    /// Seconds since UNIX epoch of last modification time, if available.
    #[ts(optional, type = "number")]
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mtime: Option<u64>,

    /// Seconds since UNIX epoch of creation time, if available.
    #[ts(optional, type = "number")]
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ctime: Option<u64>,
}
