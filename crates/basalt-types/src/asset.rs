//! Asset domain model: a non-document file in the vault and its classification.
//!
//! Pure data — classification (`infer_file_type`), attachment placement policy,
//! and content hashing stay in `basalt-vault`, because they encode the engine's
//! rules rather than the shape of the data (§12.9).

use serde::{Deserialize, Serialize};

/// Classification of non-markdown file types by extension.
///
/// Serializes as `snake_case` (`"image"`, `"video"`, …) — that derive is the
/// single source of the wire spelling, so there is no hand-written `as_str`.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, Hash, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum FileType {
    Image,
    Video,
    Audio,
    Document,
    Other,
}

/// Metadata for a single non-markdown file in the vault.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, ts_rs::TS)]
pub struct AssetInfo {
    /// Canonical vault-relative path, e.g. `"assets/image.png"`.
    pub path: String,
    /// Filename component, e.g. `"image.png"`.
    pub file_name: String,
    /// Classification by extension.
    pub file_type: FileType,
    /// MIME type derived from extension.
    pub mime_type: String,
    /// File size in bytes.
    #[ts(type = "number")]
    pub size_bytes: u64,
    /// MD5 content hash for duplicate detection.
    pub content_hash: String,
    /// Image/video width in pixels (None until lazily computed).
    pub width: Option<u32>,
    /// Image/video height in pixels (None until lazily computed).
    pub height: Option<u32>,
    /// Vault-relative paths of notes that `![[...]]` this asset.
    pub embeds_by: Vec<String>,
    /// Vault-relative paths of notes that `[[...]]` this asset (via wikilink, not embed).
    pub linked_by: Vec<String>,
}
