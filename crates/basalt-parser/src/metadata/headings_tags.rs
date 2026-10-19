//! Heading and tag scanning (`# H1`, `#tag`).

use basalt_types::{CompactString, FileMetadata};

/// Scan a `#` token at `i`.
///
/// A line-start `#` run followed by a space is an ATX heading. Headings are
/// not metadata, but the heading line is still consumed whole so `#tags`
/// inside heading text are not picked up by the tag scan — the pre-existing
/// behavior.
///
/// Otherwise a `#tag` whose name is non-empty and is neither all-digits nor a
/// hex color is pushed to `meta.tags`.
#[inline]
pub(crate) fn scan_heading_or_tag(
    input: &str,
    bytes: &[u8],
    i: usize,
    meta: &mut FileMetadata,
) -> Option<usize> {
    let is_line_start = i == 0 || bytes[i - 1] == b'\n' || bytes[i - 1] == b'\r';
    if is_line_start {
        let mut temp_i = i + 1;
        while temp_i < bytes.len() && bytes[temp_i] == b'#' {
            temp_i += 1;
        }
        if temp_i < bytes.len() && bytes[temp_i] == b' ' {
            let end_heading = match memchr::memchr(b'\n', &bytes[temp_i..]) {
                Some(rel) => temp_i + rel,
                None => bytes.len(),
            };
            return Some(end_heading);
        }
    }

    let valid_tag_start = i == 0 || bytes[i - 1].is_ascii_whitespace();
    if valid_tag_start {
        let start = i + 1;
        let mut end = start;

        while end < bytes.len()
            && (bytes[end].is_ascii_alphanumeric()
                || bytes[end] == b'_'
                || bytes[end] == b'-'
                || bytes[end] > 127)
        {
            end += 1;
        }

        if end > start {
            let tag = input.get(start..end).unwrap_or("");
            let is_all_numbers = tag.bytes().all(|b| b.is_ascii_digit());
            let is_hex_color =
                (tag.len() == 3 || tag.len() == 4 || tag.len() == 6 || tag.len() == 8)
                    && tag.bytes().all(|b| b.is_ascii_hexdigit());

            if !is_all_numbers && !is_hex_color {
                meta.tags.push(CompactString::from(tag));
            }
            return Some(end);
        }
    }

    None
}
