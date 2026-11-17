//! One `/`-delimited component of a tag key.

use unicode_normalization::UnicodeNormalization;

use super::{is_tag_name_char, TagError};
use crate::CompactString;

/// A single tag segment (`test` in `mainframe/test`). Leaf operands
/// (`tag:*/test`) use this, so a segment cannot carry a separator.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct TagSegment(CompactString);

impl TagSegment {
    pub fn parse(raw: &str) -> Result<Self, TagError> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(TagError::Empty);
        }
        if trimmed.chars().any(char::is_whitespace) {
            return Err(TagError::Whitespace);
        }
        if let Some(c) = trimmed.chars().find(|&c| c == '/' || !is_tag_name_char(c)) {
            return Err(TagError::InvalidChar(c));
        }
        let canonical = trimmed.to_lowercase().nfc().collect::<String>();
        Ok(Self(CompactString::from(canonical)))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        self.0.as_str()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonicalizes_like_the_key() {
        let segment = TagSegment::parse("MainFrame").expect("valid segment");
        assert_eq!(segment.as_str(), "mainframe");
        assert_eq!(
            TagSegment::parse("cafe\u{301}").expect("valid").as_str(),
            "café"
        );
    }

    #[test]
    fn rejects_separators_and_illegal_characters() {
        assert_eq!(TagSegment::parse("a/b"), Err(TagError::InvalidChar('/')));
        assert_eq!(TagSegment::parse("a b"), Err(TagError::Whitespace));
        assert_eq!(TagSegment::parse("  "), Err(TagError::Empty));
        assert_eq!(TagSegment::parse("a.b"), Err(TagError::InvalidChar('.')));
    }
}
