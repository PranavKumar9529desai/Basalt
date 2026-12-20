//! Canonical wikilink target extraction — the single implementation for the
//! whole workspace. Lives in `basalt-types` (the leaf crate) because both
//! `basalt-parser` (metadata scanner, frontmatter walker) and this crate's
//! YAML→TypedValue converter need it.

/// Extract the target from the content inside `[[...]]`.
///
/// Splits at the first `|` (alias) or `#` (anchor) and trims whitespace.
/// For `[[Note|Alias]]` returns `"Note"`. For `[[folder/Note#Section|Alias]]`
/// returns `"folder/Note"`.
#[inline]
pub fn wikilink_target(content: &str) -> &str {
    content.split(['|', '#']).next().unwrap_or("").trim()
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
