//! Wikilink and embed scanning (`[[Note]]`, `![[image.png]]`).
//!
//! Sibling `tags.rs` holds the tag token kind; the parent module runs the
//! dispatch loop.

use basalt_types::{wikilink_target, CompactString, FileMetadata};

#[inline]
pub(crate) fn find_closing_brackets(bytes: &[u8], from: usize) -> Option<usize> {
    let mut search_from = from;
    while search_from < bytes.len() {
        let rel = memchr::memchr(b']', &bytes[search_from..])?;
        let found = search_from + rel;
        if found + 1 < bytes.len() && bytes[found + 1] == b']' {
            return Some(found);
        }
        search_from = found + 1;
    }
    None
}

/// Whether the byte before `i` is an `!` that activates embed syntax.
///
/// `\![[image.png]]` is the documented way to write a literal embed, so an
/// odd number of backslashes before the `!` means it is escaped and the
/// `[[...]]` is an ordinary wikilink.
#[inline]
fn has_unescaped_bang(bytes: &[u8], i: usize) -> bool {
    if i == 0 || bytes[i - 1] != b'!' {
        return false;
    }
    let backslashes = bytes[..i - 1]
        .iter()
        .rev()
        .take_while(|&&b| b == b'\\')
        .count();
    backslashes % 2 == 0
}

/// Scan `[[...]]` / `![[...]]` at `i` (pointing at the first `[`), pushing the
/// target into `links` or `embeds`. Returns the byte index just past the
/// closing `]]`.
#[inline]
pub(crate) fn scan_wikilink_or_embed(
    input: &str,
    bytes: &[u8],
    i: usize,
    meta: &mut FileMetadata,
) -> Option<usize> {
    if i + 1 >= bytes.len() || bytes[i + 1] != b'[' {
        return None;
    }

    let is_embed = has_unescaped_bang(bytes, i);
    let content_start = i + 2;

    let close_i = find_closing_brackets(bytes, content_start)?;
    let end_byte = close_i + 2;

    let link_content = input.get(content_start..close_i).unwrap_or("");
    let target = wikilink_target(link_content);

    if !target.is_empty() {
        if is_embed {
            meta.embeds.push(CompactString::from(target));
        } else {
            meta.links.push(CompactString::from(target));
        }
    } else {
        // A same-note subpath link (`[[#Heading]]`, `[[#^block]]`) has an
        // empty path but is still an edge to the note itself; keep the
        // anchor so the resolver can see it.
        let inner = link_content.trim();
        let anchor = &inner[..inner.find('|').unwrap_or(inner.len())];
        if anchor.starts_with('#') && anchor.len() > 1 {
            if is_embed {
                meta.embeds.push(CompactString::from(anchor));
            } else {
                meta.links.push(CompactString::from(anchor));
            }
        }
    }

    Some(end_byte)
}
