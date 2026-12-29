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

const KIND_MASK: u8 = 0b11;
const TAGS_CHANGED: u8 = 1 << 2;
const LINKS_CHANGED: u8 = 1 << 3;
const STRUCTURAL: u8 = 1 << 4;

/// One changed path.
///
/// `kind` and the three boolean flags are packed into one byte; serde and the
/// generated TypeScript keep the original field-for-field wire shape.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VaultChange {
    pub path: String,
    /// Previous path for a rename/move; `None` for every other mutation.
    pub old_path: Option<String>,
    /// Present for `Metadata` changes.
    pub mtime: Option<u64>,
    flags: u8,
}

impl VaultChange {
    #[must_use]
    pub fn new(path: impl Into<String>, kind: VaultChangeKind) -> Self {
        Self {
            path: path.into(),
            old_path: None,
            mtime: None,
            flags: kind_bits(kind),
        }
    }

    #[must_use]
    pub fn with_old_path(mut self, old_path: Option<String>) -> Self {
        self.old_path = old_path;
        self
    }

    #[must_use]
    pub fn with_mtime(mut self, mtime: Option<u64>) -> Self {
        self.mtime = mtime;
        self
    }

    #[must_use]
    pub fn with_flags(mut self, tags_changed: bool, links_changed: bool, structural: bool) -> Self {
        if tags_changed {
            self.flags |= TAGS_CHANGED;
        }
        if links_changed {
            self.flags |= LINKS_CHANGED;
        }
        if structural {
            self.flags |= STRUCTURAL;
        }
        self
    }

    #[must_use]
    pub fn kind(&self) -> VaultChangeKind {
        match self.flags & KIND_MASK {
            0 => VaultChangeKind::Created,
            1 => VaultChangeKind::Modified,
            2 => VaultChangeKind::Metadata,
            _ => VaultChangeKind::Removed,
        }
    }

    /// A tag/alias/frontmatter-tag list changed.
    #[must_use]
    pub fn tags_changed(&self) -> bool {
        self.flags & TAGS_CHANGED != 0
    }

    /// A link or embed changed.
    #[must_use]
    pub fn links_changed(&self) -> bool {
        self.flags & LINKS_CHANGED != 0
    }

    /// The path set, leaf kind, or folder structure changed. `Modified`
    /// content edits are not structural.
    #[must_use]
    pub fn structural(&self) -> bool {
        self.flags & STRUCTURAL != 0
    }
}

const fn kind_bits(kind: VaultChangeKind) -> u8 {
    match kind {
        VaultChangeKind::Created => 0,
        VaultChangeKind::Modified => 1,
        VaultChangeKind::Metadata => 2,
        VaultChangeKind::Removed => 3,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VaultChangeRef<'a> {
    path: &'a str,
    old_path: &'a Option<String>,
    kind: VaultChangeKind,
    mtime: Option<u64>,
    tags_changed: bool,
    links_changed: bool,
    structural: bool,
}

impl Serialize for VaultChange {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        VaultChangeRef {
            path: &self.path,
            old_path: &self.old_path,
            kind: self.kind(),
            mtime: self.mtime,
            tags_changed: self.tags_changed(),
            links_changed: self.links_changed(),
            structural: self.structural(),
        }
        .serialize(serializer)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VaultChangeOwned {
    path: String,
    old_path: Option<String>,
    kind: VaultChangeKind,
    mtime: Option<u64>,
    tags_changed: bool,
    links_changed: bool,
    structural: bool,
}

impl<'de> Deserialize<'de> for VaultChange {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let wire = VaultChangeOwned::deserialize(deserializer)?;
        Ok(Self {
            path: wire.path,
            old_path: wire.old_path,
            mtime: wire.mtime,
            flags: kind_bits(wire.kind)
                | if wire.tags_changed { TAGS_CHANGED } else { 0 }
                | if wire.links_changed { LINKS_CHANGED } else { 0 }
                | if wire.structural { STRUCTURAL } else { 0 },
        })
    }
}

// TypeScript-shape twin of `VaultChange` so ts-rs output stays byte-identical.
/// One changed path.
#[allow(dead_code)]
#[derive(TS)]
#[ts(rename_all = "camelCase")]
struct VaultChangeTs {
    path: String,
    /// Previous path for a rename/move; `None` for every other mutation.
    old_path: Option<String>,
    kind: VaultChangeKind,
    /// Present for `Metadata` changes.
    #[ts(type = "number | null")]
    mtime: Option<u64>,
    /// A tag/alias/frontmatter-tag list changed.
    tags_changed: bool,
    /// A link or embed changed.
    links_changed: bool,
    /// The path set, leaf kind, or folder structure changed. `Modified`
    /// content edits are not structural.
    structural: bool,
}

impl TS for VaultChange {
    type WithoutGenerics = Self;

    const DOCS: Option<&'static str> = <VaultChangeTs as TS>::DOCS;

    fn ident() -> String {
        "VaultChange".to_owned()
    }

    fn name() -> String {
        "VaultChange".to_owned()
    }

    fn decl() -> String {
        format!("type {} = {};", Self::name(), Self::inline())
    }

    fn decl_concrete() -> String {
        Self::decl()
    }

    fn inline() -> String {
        <VaultChangeTs as TS>::inline()
    }

    fn inline_flattened() -> String {
        <VaultChangeTs as TS>::inline_flattened()
    }

    fn output_path() -> Option<&'static std::path::Path> {
        Some(std::path::Path::new(
            "../../../packages/platform/src/generated/types/VaultChange.ts",
        ))
    }

    fn visit_dependencies(v: &mut impl ts_rs::TypeVisitor)
    where
        Self: 'static,
    {
        <VaultChangeTs as TS>::visit_dependencies(v);
    }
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn change_flags_round_trip_wire_shape() {
        let change = VaultChange::new("b.md", VaultChangeKind::Removed)
            .with_old_path(Some("a.md".to_string()))
            .with_mtime(Some(42))
            .with_flags(true, false, true);
        let json = serde_json::to_string(&change).unwrap();
        assert_eq!(
            json,
            r#"{"path":"b.md","oldPath":"a.md","kind":"removed","mtime":42,"tagsChanged":true,"linksChanged":false,"structural":true}"#
        );
        let decoded: VaultChange = serde_json::from_str(&json).unwrap();
        assert_eq!(decoded, change);
        assert_eq!(decoded.kind(), VaultChangeKind::Removed);
        assert!(decoded.tags_changed());
        assert!(!decoded.links_changed());
        assert!(decoded.structural());

        let bytes = bincode::serialize(&change).unwrap();
        let decoded: VaultChange = bincode::deserialize(&bytes).unwrap();
        assert_eq!(decoded, change);
    }
}
