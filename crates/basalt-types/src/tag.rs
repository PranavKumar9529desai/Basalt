//! Tag identity: one charset, one normalization, one key type.
//!
//! Text in a note becomes a tag only when something treats it as one — a
//! search operand, a rename target, a tag record. Every such consumer parses
//! through [`TagKey`], so casing and Unicode form cannot fork one tag into
//! two (rationale: ADR-108).

use std::fmt;

use unicode_normalization::UnicodeNormalization;

use crate::CompactString;

mod pattern;
mod segment;

pub use pattern::TagPattern;
pub use segment::TagSegment;

/// Whether a byte can be part of a tag name. Nested tags (`#a/b`) keep the
/// slash, and every non-ASCII byte passes so emoji and non-Latin tags
/// survive. Whether a token *is* a tag rather than a hex color or a bare
/// number is [`TagKey::parse`]'s call.
#[must_use]
pub const fn is_tag_name_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-' || b == b'/' || b > 127
}

/// Tag name from the slice starting right after `#`. Empty when nothing
/// follows the `#` that can start a name.
#[must_use]
pub fn tag_name_after_hash(bytes: &[u8]) -> &[u8] {
    let mut end = 0;
    while end < bytes.len() && is_tag_name_byte(bytes[end]) {
        end += 1;
    }
    &bytes[..end]
}

/// Tokens that clear the charset but never become tags: a bare number or a
/// hex color (`#fff`, `#1984`). The note scanner and [`TagKey::parse`] share
/// this so a token skipped at index time cannot be a valid rename target.
///
/// The hex arm costs real words of 3/4/6/8 hex chars (`#cafe`, `#facade`).
/// It predates the identity layer and survives step 1 unchanged; narrowing it
/// is a separate decision because it changes what an existing vault indexes
/// (ADR-108).
#[must_use]
pub fn is_pseudo_tag(name: &str) -> bool {
    if name.is_empty() {
        return false;
    }
    let all_digits = name.bytes().all(|b| b.is_ascii_digit());
    let hex_len = matches!(name.len(), 3 | 4 | 6 | 8);
    let hex_color = hex_len && name.bytes().all(|b| b.is_ascii_hexdigit());
    all_digits || hex_color
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum TagError {
    #[error("tag is empty")]
    Empty,
    #[error("tag contains whitespace")]
    Whitespace,
    #[error("tag contains {0:?}, which is outside the tag charset")]
    InvalidChar(char),
    #[error("tag contains an empty segment")]
    EmptySegment,
    #[error("tag is a bare number")]
    AllDigits,
    #[error("tag looks like a hex color")]
    HexColor,
    #[error("tag wildcard is only allowed as the first segment of a leaf")]
    Wildcard,
}

/// Canonical tag identity: NFC-normalized, lowercase, `/`-separated.
///
/// Indexes, records, and comparisons use this form; the spelling a note
/// contains is display data and never identity.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct TagKey(CompactString);

impl TagKey {
    /// Parse and canonicalize. Surrounding whitespace is trimmed because the
    /// value usually comes from an input field; anything inside it is part of
    /// the tag and therefore rejected if illegal.
    pub fn parse(raw: &str) -> Result<Self, TagError> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(TagError::Empty);
        }
        if trimmed.is_ascii() {
            for &b in trimmed.as_bytes() {
                if !is_tag_name_byte(b) {
                    if b.is_ascii_whitespace() {
                        return Err(TagError::Whitespace);
                    }
                    return Err(TagError::InvalidChar(b as char));
                }
            }
        } else {
            if trimmed.chars().any(char::is_whitespace) {
                return Err(TagError::Whitespace);
            }
            if let Some(c) = trimmed.chars().find(|&c| !is_tag_name_char(c)) {
                return Err(TagError::InvalidChar(c));
            }
        }
        // ASCII lowercase is a byte-wise operation with no Unicode iteration /
        // NFC allocation; only non-ASCII tags pay the general canonical path.
        let canonical_owned;
        let canonical: &str = if trimmed.is_ascii() {
            if trimmed.bytes().any(|b| b.is_ascii_uppercase()) {
                canonical_owned = trimmed.to_ascii_lowercase();
                &canonical_owned
            } else {
                trimmed
            }
        } else {
            canonical_owned = trimmed.to_lowercase().nfc().collect::<String>();
            &canonical_owned
        };
        if canonical.split('/').any(str::is_empty) {
            return Err(TagError::EmptySegment);
        }
        if canonical.bytes().all(|b| b.is_ascii_digit()) {
            return Err(TagError::AllDigits);
        }
        if is_pseudo_tag(canonical) {
            return Err(TagError::HexColor);
        }
        Ok(Self(CompactString::from(canonical)))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        self.0.as_str()
    }

    pub fn segments(&self) -> impl Iterator<Item = &str> {
        self.0.split('/')
    }

    /// Proper ancestors, shallowest first: `a/b/c` yields `a`, then `a/b`.
    /// Prefixes of the canonical string, so this allocates nothing — the
    /// index build calls it once per tag per note.
    pub fn ancestors(&self) -> impl Iterator<Item = &str> {
        self.0
            .match_indices('/')
            .map(move |(idx, _)| &self.0[..idx])
    }

    #[must_use]
    pub fn depth(&self) -> usize {
        self.0.matches('/').count() + 1
    }

    #[must_use]
    pub fn last_segment(&self) -> &str {
        self.0.rsplit('/').next().unwrap_or(self.0.as_str())
    }

    /// Strictly below `ancestor`; `a/bc` is not below `a/b`.
    #[must_use]
    pub fn is_descendant_of(&self, ancestor: &TagKey) -> bool {
        let key = self.0.as_bytes();
        let parent = ancestor.0.as_bytes();
        key.len() > parent.len() && key.starts_with(parent) && key[parent.len()] == b'/'
    }

    /// `self` is `ancestor` or sits below it — the subtree operand.
    #[must_use]
    pub fn is_in_subtree_of(&self, ancestor: &TagKey) -> bool {
        self == ancestor || self.is_descendant_of(ancestor)
    }
}

impl fmt::Display for TagKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

pub(crate) fn is_tag_name_char(c: char) -> bool {
    if c.is_ascii() {
        is_tag_name_byte(c as u8)
    } else {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(raw: &str) -> TagKey {
        TagKey::parse(raw).expect("valid tag key")
    }

    #[test]
    fn charset_keeps_nesting_and_unicode() {
        for name in ["a/b", "deep-work", "snake_case", "café", "日本語", "🌐/dir"] {
            assert!(
                name.as_bytes().iter().all(|&b| is_tag_name_byte(b)),
                "{name} rejected by the charset"
            );
        }
        for name in ["a.b", "a#b", "a,b", "a b", "(a)"] {
            assert!(
                !name.as_bytes().iter().all(|&b| is_tag_name_byte(b)),
                "{name} accepted by the charset"
            );
        }
    }

    #[test]
    fn pseudo_tags_are_classified_not_tagged() {
        for name in [
            "fff", "FFF", "1984", "12345678", "feed", "cafe", "facade", "ace",
        ] {
            assert!(is_pseudo_tag(name), "{name} should be pseudo");
        }
        for name in ["", "fadein", "green", "1984/12", "a/fff"] {
            assert!(!is_pseudo_tag(name), "{name} should be a tag");
        }
    }

    #[test]
    fn parse_canonicalizes_case_and_unicode_form() {
        assert_eq!(key(" MainFrame/Test ").as_str(), "mainframe/test");
        assert_eq!(key("cafe\u{301}").as_str(), "café");
        assert_eq!(key("café"), key("cafe\u{301}"));
    }

    #[test]
    fn parse_rejects_tokens_that_cannot_be_tags() {
        assert_eq!(TagKey::parse("   "), Err(TagError::Empty));
        assert_eq!(TagKey::parse("a b"), Err(TagError::Whitespace));
        assert_eq!(TagKey::parse("a#b"), Err(TagError::InvalidChar('#')));
        assert_eq!(TagKey::parse("a.b"), Err(TagError::InvalidChar('.')));
        assert_eq!(TagKey::parse("a//b"), Err(TagError::EmptySegment));
        assert_eq!(TagKey::parse("/a"), Err(TagError::EmptySegment));
        assert_eq!(TagKey::parse("a/"), Err(TagError::EmptySegment));
        assert_eq!(TagKey::parse("1984"), Err(TagError::AllDigits));
        assert_eq!(TagKey::parse("fff"), Err(TagError::HexColor));
    }

    #[test]
    fn path_helpers_walk_the_canonical_string() {
        let k = key("mainframe/test/ascii");
        assert_eq!(
            k.ancestors().collect::<Vec<_>>(),
            vec!["mainframe", "mainframe/test"]
        );
        assert_eq!(k.depth(), 3);
        assert_eq!(k.last_segment(), "ascii");
        assert_eq!(
            k.segments().collect::<Vec<_>>(),
            vec!["mainframe", "test", "ascii"]
        );
    }

    #[test]
    fn descendant_check_respects_segment_boundaries() {
        let parent = key("a/b");
        assert!(key("a/b/c").is_descendant_of(&parent));
        assert!(key("a/b/c").is_in_subtree_of(&parent));
        assert!(key("a/b").is_in_subtree_of(&parent));
        assert!(!key("a/b").is_descendant_of(&parent));
        assert!(!key("a/bc").is_descendant_of(&parent));
        assert!(!key("a").is_in_subtree_of(&parent));
    }
}
