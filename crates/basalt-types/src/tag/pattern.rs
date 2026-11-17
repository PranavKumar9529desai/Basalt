//! Parsed `tag:` operands — the three shapes the operator accepts.

use super::{TagError, TagKey, TagSegment};

/// What a `tag:` operand asks for.
///
/// `Subtree` is Obsidian's default (tag and children). `Descendants` is the
/// trailing-slash form the community kept reaching for. `Leaf` matches a last
/// segment at any depth. Exact matching is `Subtree` minus `Descendants`,
/// composed by the boolean layer rather than carried as a fourth variant.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum TagPattern {
    Subtree(TagKey),
    Descendants(TagKey),
    Leaf(TagSegment),
}

impl TagPattern {
    /// Parse an operand: optional leading `#`, optional trailing `/`, and an
    /// optional `*/` wildcard that starts a leaf pattern.
    pub fn parse(raw: &str) -> Result<Self, TagError> {
        let trimmed = raw.trim();
        let trimmed = trimmed.strip_prefix('#').unwrap_or(trimmed);
        let (body, descendants) = match trimmed.strip_suffix('/') {
            Some(body) => (body, true),
            None => (trimmed, false),
        };
        if body.is_empty() {
            return Err(TagError::Empty);
        }
        if let Some(rest) = body.strip_prefix("*/") {
            if descendants || rest.is_empty() || rest.contains('/') {
                return Err(TagError::Wildcard);
            }
            return Ok(Self::Leaf(TagSegment::parse(rest)?));
        }
        if body.contains('*') {
            return Err(TagError::Wildcard);
        }
        let key = TagKey::parse(body)?;
        Ok(if descendants {
            Self::Descendants(key)
        } else {
            Self::Subtree(key)
        })
    }

    /// Non-index consumers use this as ground truth; the grammar fixture
    /// asserts the Tantivy compiler agrees with it.
    #[must_use]
    pub fn matches(&self, key: &TagKey) -> bool {
        match self {
            Self::Subtree(prefix) => key.is_in_subtree_of(prefix),
            Self::Descendants(prefix) => key.is_descendant_of(prefix),
            Self::Leaf(leaf) => key.last_segment() == leaf.as_str(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(raw: &str) -> TagKey {
        TagKey::parse(raw).expect("valid key")
    }

    #[test]
    fn parses_the_three_shapes() {
        assert_eq!(
            TagPattern::parse("a/b").unwrap(),
            TagPattern::Subtree(key("a/b"))
        );
        assert_eq!(
            TagPattern::parse("#a/b").unwrap(),
            TagPattern::Subtree(key("a/b"))
        );
        assert_eq!(
            TagPattern::parse("a/b/").unwrap(),
            TagPattern::Descendants(key("a/b"))
        );
        assert_eq!(
            TagPattern::parse("*/leaf").unwrap(),
            TagPattern::Leaf(TagSegment::parse("leaf").unwrap())
        );
        assert_eq!(
            TagPattern::parse(" MainFrame/Test ").unwrap(),
            TagPattern::Subtree(key("mainframe/test"))
        );
    }

    #[test]
    fn rejects_wildcards_outside_a_leaf() {
        for operand in ["*", "*/", "*/a/", "*/a/b", "a/*/b", "a/*"] {
            assert_eq!(
                TagPattern::parse(operand),
                Err(TagError::Wildcard),
                "{operand} should be rejected"
            );
        }
    }

    #[test]
    fn rejects_operands_that_cannot_name_a_tag() {
        assert_eq!(TagPattern::parse("   "), Err(TagError::Empty));
        assert_eq!(TagPattern::parse("#"), Err(TagError::Empty));
        assert_eq!(TagPattern::parse("1984"), Err(TagError::AllDigits));
        assert_eq!(TagPattern::parse("fff"), Err(TagError::HexColor));
        assert_eq!(TagPattern::parse("a//b"), Err(TagError::EmptySegment));
    }

    #[test]
    fn subtree_includes_self_and_children_only_on_boundaries() {
        let subtree = TagPattern::parse("a/b").unwrap();
        assert!(subtree.matches(&key("a/b")));
        assert!(subtree.matches(&key("a/b/c")));
        assert!(!subtree.matches(&key("a/bc")));
        assert!(!subtree.matches(&key("a")));
        assert!(!subtree.matches(&key("a/bc/d")));
    }

    #[test]
    fn descendants_exclude_the_named_tag() {
        let descendants = TagPattern::parse("a/b/").unwrap();
        assert!(!descendants.matches(&key("a/b")));
        assert!(descendants.matches(&key("a/b/c")));
        assert!(descendants.matches(&key("a/b/c/d")));
        assert!(!descendants.matches(&key("a/bc")));
    }

    #[test]
    fn leaf_matches_the_last_segment_at_any_depth() {
        let leaf = TagPattern::parse("*/b").unwrap();
        assert!(leaf.matches(&key("b")));
        assert!(leaf.matches(&key("a/b")));
        assert!(leaf.matches(&key("x/y/b")));
        assert!(!leaf.matches(&key("b/c")));
    }
}
