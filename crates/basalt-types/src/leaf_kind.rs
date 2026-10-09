use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// The document surface a file opens as — the single wire type for leaf-kind
/// classification (ADR-044, ADR-049).
///
/// Classification is owned by `basalt-vault::classify_leaf`: extension order
/// for non-markdown files, frontmatter/content markers for `.md` files, or plugin-registered
/// dynamic kinds. The frontend consumes this value (from `FileMetadata`, tree, or graph snapshot)
/// and never derives it.
///
/// Serde is hand-written: a bare `Custom(String)` + `untagged` forces
/// `deserialize_any`, which bincode rejects — every `VaultCache::load` then
/// failed and each boot took the cold-reindex path. Plain-string wire keeps
/// the JSON shape (`"markdown"` / `"tldraw"`) and works with bincode.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Default)]
pub enum LeafKind {
    #[default]
    Markdown,
    Drawing,
    Canvas,
    Kanban,
    Calendar,
    Custom(String),
}

impl Serialize for LeafKind {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}
impl<'de> Deserialize<'de> for LeafKind {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let s = String::deserialize(deserializer)?;
        Ok(match s.as_str() {
            "markdown" => LeafKind::Markdown,
            "drawing" => LeafKind::Drawing,
            "canvas" => LeafKind::Canvas,
            "kanban" => LeafKind::Kanban,
            "calendar" => LeafKind::Calendar,
            _ => LeafKind::Custom(s),
        })
    }
}

impl LeafKind {
    /// Serialize to the serde-lowercase string matching the frontend `leafType`
    /// union (`"markdown" | "drawing" | "canvas" | "kanban" | "calendar"` or
    /// custom string).
    pub fn as_str(&self) -> &str {
        match self {
            Self::Markdown => "markdown",
            Self::Drawing => "drawing",
            Self::Canvas => "canvas",
            Self::Kanban => "kanban",
            Self::Calendar => "calendar",
            Self::Custom(s) => s.as_str(),
        }
    }

    /// Inverse of [`LeafKind::as_str`] — the wire form is a plain string
    /// (see the bincode note above), so anything reading a stored or
    /// indexed kind parses it here. An unrecognised tag is a `Custom` kind:
    /// a plugin leaf type is data, not an error.
    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Self {
        Self::from(s)
    }
}

impl From<&str> for LeafKind {
    fn from(s: &str) -> Self {
        match s {
            "markdown" => Self::Markdown,
            "drawing" => Self::Drawing,
            "canvas" => Self::Canvas,
            "kanban" => Self::Kanban,
            "calendar" => Self::Calendar,
            other => Self::Custom(other.to_string()),
        }
    }
}

impl std::str::FromStr for LeafKind {
    type Err = std::convert::Infallible;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Ok(Self::from(s))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn as_str_roundtrips() {
        for (kind, s) in [
            (LeafKind::Markdown, "markdown"),
            (LeafKind::Drawing, "drawing"),
            (LeafKind::Canvas, "canvas"),
            (LeafKind::Kanban, "kanban"),
            (LeafKind::Calendar, "calendar"),
            (LeafKind::Custom("tldraw".into()), "tldraw"),
            (LeafKind::Custom("threejs-viewer".into()), "threejs-viewer"),
        ] {
            assert_eq!(kind.as_str(), s);
            // serde roundtrip
            assert_eq!(serde_json::to_string(&kind).unwrap(), format!("\"{s}\""));
            assert_eq!(
                serde_json::from_str::<LeafKind>(&format!("\"{s}\"")).unwrap(),
                kind
            );
        }
    }

    #[test]
    fn bincode_roundtrips_without_deserialize_any() {
        for kind in [
            LeafKind::Markdown,
            LeafKind::Drawing,
            LeafKind::Canvas,
            LeafKind::Kanban,
            LeafKind::Calendar,
            LeafKind::Custom("tldraw".into()),
        ] {
            let bytes = bincode::serialize(&kind).unwrap();
            assert_eq!(bincode::deserialize::<LeafKind>(&bytes).unwrap(), kind);
        }
    }
}
