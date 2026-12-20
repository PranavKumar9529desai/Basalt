//! Canonical wikilink target extraction — the single implementation for the
//! whole workspace. Lives in `basalt-types` (the leaf crate) because both
//! `basalt-parser` (metadata scanner, frontmatter walker) and this crate's
//! YAML→TypedValue converter need it.

/// Extract the target from the content inside `[[...]]`.
///
/// The one split rule for every consumer: drop the `|alias` first, strip the
/// trailing `\` an escaped pipe leaves behind (`[[Note\|Alias]]`), then drop
/// the `#anchor`, and trim. For `[[Note|Alias]]` returns `"Note"`; for
/// `[[folder/Note#Section|Alias]]`, `"folder/Note"`.
#[inline]
pub fn wikilink_target(content: &str) -> &str {
    let before_alias = content.split('|').next().unwrap_or("").trim();
    let unescaped = before_alias.strip_suffix('\\').unwrap_or(before_alias);
    unescaped.split('#').next().unwrap_or("").trim()
}

/// The content between the first `[[` and its closing `]]`.
#[inline]
fn wikilink_inner(content: &str) -> Option<&str> {
    let open = content.find("[[")?;
    let rest = &content[open + 2..];
    let close = rest.find("]]")?;
    Some(&rest[..close])
}

/// Extract the first `[[Target]]` target as an owned string, or `None` when
/// the string has no wikilink or its target is empty. Position-finding only —
/// target splitting is delegated to [`wikilink_target`].
#[inline]
pub fn wikilink_target_owned(content: &str) -> Option<String> {
    let target = wikilink_target(wikilink_inner(content)?);
    if target.is_empty() {
        None
    } else {
        Some(target.to_string())
    }
}

/// Extract `(alias/display, target)` from the first `[[Target|Alias]]`.
///
/// `name` is the trimmed alias when present, otherwise the target; `path` is
/// the target with alias/anchor stripped. Inline fields use this so a written
/// `[[Target|Alias]]` re-parses to the same `TypedValue::Link`.
#[must_use]
#[inline]
pub fn wikilink_alias_and_target_owned(content: &str) -> Option<(String, String)> {
    let inner = wikilink_inner(content)?;
    let target = wikilink_target(inner);
    if target.is_empty() {
        return None;
    }
    let name = inner
        .split_once('|')
        .map(|(_, alias)| alias.trim())
        .filter(|alias| !alias.is_empty())
        .unwrap_or(target);
    Some((name.to_string(), target.to_string()))
}

#[cfg(test)]
mod tests {
    use super::wikilink_target;

    #[test]
    fn alias_then_anchor_split() {
        assert_eq!(wikilink_target("Note#Heading|Alias"), "Note");
        assert_eq!(wikilink_target("Note|Alias#not-an-anchor"), "Note");
        assert_eq!(wikilink_target(" folder/Note # Section "), "folder/Note");
    }

    #[test]
    fn escaped_pipe_and_trailing_backslash_are_stripped() {
        assert_eq!(wikilink_target("Note\\|Alias"), "Note");
        assert_eq!(wikilink_target("Note\\"), "Note");
        assert_eq!(wikilink_target("Note\\\\|Alias"), "Note\\");
    }
}
