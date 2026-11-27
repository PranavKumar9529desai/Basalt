use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// The document surface a file opens as (ADR-044). A closed set: a file either
/// has one of these surfaces or has none (`Option<DocumentKind>::None`).
///
/// This type names a **document surface**, never a view type and never a file
/// class. Which view owns an extension is the frontend view registry's concern.
///
/// Classification is owned by `basalt-vault::classify_document`: extension order
/// for non-markdown files, frontmatter/content markers for `.md` files.
///
/// Serde is hand-written as a plain lowercase string so the wire shape stays
/// `"markdown"` / `"kanban"` / ... and works with bincode (no `deserialize_any`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, ts_rs::TS)]
#[ts(rename_all = "lowercase")]
pub enum DocumentKind {
    Markdown,
    Drawing,
    Canvas,
    Kanban,
    Calendar,
}

impl DocumentKind {
    pub const ALL: [DocumentKind; 5] = [
        Self::Markdown,
        Self::Drawing,
        Self::Canvas,
        Self::Kanban,
        Self::Calendar,
    ];

    /// Wire string, matching the frontend `DocumentKind` union.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Markdown => "markdown",
            Self::Drawing => "drawing",
            Self::Canvas => "canvas",
            Self::Kanban => "kanban",
            Self::Calendar => "calendar",
        }
    }

    /// Inverse of [`DocumentKind::as_str`]. Unknown strings are `None`.
    pub fn from_wire(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.as_str() == s)
    }
}

impl Serialize for DocumentKind {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for DocumentKind {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let s = String::deserialize(deserializer)?;
        Self::from_wire(&s)
            .ok_or_else(|| serde::de::Error::custom(format!("unknown document kind: {s}")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wire_roundtrips_for_every_kind() {
        for kind in DocumentKind::ALL {
            let s = kind.as_str();
            assert_eq!(DocumentKind::from_wire(s), Some(kind));
            assert_eq!(serde_json::to_string(&kind).unwrap(), format!("\"{s}\""));
            assert_eq!(
                serde_json::from_str::<DocumentKind>(&format!("\"{s}\"")).unwrap(),
                kind
            );
        }
    }

    #[test]
    fn unknown_and_empty_wire_strings_are_rejected() {
        assert_eq!(DocumentKind::from_wire("tldraw"), None);
        assert_eq!(DocumentKind::from_wire(""), None);
        assert!(serde_json::from_str::<DocumentKind>("\"tldraw\"").is_err());
    }

    #[test]
    fn bincode_roundtrips_every_kind() {
        for kind in DocumentKind::ALL {
            let bytes = bincode::serialize(&kind).unwrap();
            assert_eq!(bincode::deserialize::<DocumentKind>(&bytes).unwrap(), kind);
        }
    }
}
