use serde::{Deserialize, Serialize};

/// The document surface a file opens as — the single wire type for leaf-kind
/// classification (ADR-052).
///
/// Classification is owned by `basalt-vault::classify_leaf`: extension order
/// for non-markdown files, frontmatter/content markers for `.md` files. The
/// frontend consumes this value (from `FileMetadata`, tree, or graph snapshot)
/// and never derives it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum LeafKind {
    #[default]
    Markdown,
    Drawing,
    Canvas,
    Kanban,
}

impl LeafKind {
    /// Serialize to the serde-lowercase string matching the frontend `leafType`
    /// union (`"markdown" | "drawing" | "canvas" | "kanban"`).
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Markdown => "markdown",
            Self::Drawing => "drawing",
            Self::Canvas => "canvas",
            Self::Kanban => "kanban",
        }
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
        ] {
            assert_eq!(kind.as_str(), s);
            // serde roundtrip
            assert_eq!(serde_json::to_string(&kind).unwrap(), format!("\"{s}\""));
            assert_eq!(serde_json::from_str::<LeafKind>(&format!("\"{s}\"")).unwrap(), kind);
        }
    }
}