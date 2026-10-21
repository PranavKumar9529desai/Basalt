use serde::{Deserialize, Serialize};

use crate::frontmatter::FrontmatterBlob;
use crate::leaf_kind::DocumentKind;
use crate::task::TaskData;
use crate::{InlineFields, StringList, ThinVec};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct FileMetadata {
    /// Compact encoded frontmatter; strings are owned by the vault pool.
    #[serde(default)]
    pub frontmatter: Option<FrontmatterBlob>,
    pub tags: StringList,
    pub links: StringList,
    /// Embed targets (`![[image.png]]`). Separate from `links` (`[[Note]]`)
    /// so consumers can distinguish a note reference from a media embed.
    pub embeds: StringList,
    /// Property names declared as `aliases:` in frontmatter.
    pub aliases: StringList,
    #[serde(default)]
    pub inline_fields: InlineFields,
    /// Tasks extracted from markdown checkbox lines during the same scan pass.
    #[serde(default)]
    pub tasks: ThinVec<TaskData>,
    /// Leaf kind materialized at index time by `basalt-vault`.
    #[serde(default)]
    pub leaf_kind: Option<DocumentKind>,
}

impl FileMetadata {
    pub fn new() -> Self {
        Self::default()
    }
}

#[cfg(test)]
mod layout_tests {
    use super::FileMetadata;

    #[test]
    fn file_metadata_does_not_grow_past_80_bytes() {
        assert!(std::mem::size_of::<FileMetadata>() <= 80);
    }
}
