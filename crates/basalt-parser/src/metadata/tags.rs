//! Tag scanning (`#tag`).

use basalt_types::task::is_tag_name_byte;
use basalt_types::{CompactString, FileMetadata};

/// Scan a `#` token at `i`. A whitespace-preceded `#tag` whose name is
/// non-empty and is neither all-digits nor a hex color is pushed to
/// `meta.tags`.
///
/// ATX headings need no case of their own: the byte after a `#` run is a
/// space, which is not a tag-name byte, so `# H1` yields no tag and the loop
/// simply resumes on the heading text — so `# See [[Note]]` still contributes
/// its link and its tags like any other line.
#[inline]
pub(crate) fn scan_tag(
    input: &str,
    bytes: &[u8],
    i: usize,
    meta: &mut FileMetadata,
) -> Option<usize> {
    if i > 0 && !bytes[i - 1].is_ascii_whitespace() {
        return None;
    }

    let start = i + 1;
    let mut end = start;
    // Shared with `basalt-task`'s line parser (ADR-040 §2.3) so the two
    // scanners cannot drift on what a tag name may contain.
    while end < bytes.len() && is_tag_name_byte(bytes[end]) {
        end += 1;
    }
    if end == start {
        return None;
    }

    let tag = input.get(start..end).unwrap_or("");
    let is_all_numbers = tag.bytes().all(|b| b.is_ascii_digit());
    let is_hex_color = (tag.len() == 3 || tag.len() == 4 || tag.len() == 6 || tag.len() == 8)
        && tag.bytes().all(|b| b.is_ascii_hexdigit());

    if !is_all_numbers && !is_hex_color {
        meta.tags.push(CompactString::from(tag));
    }
    Some(end)
}
