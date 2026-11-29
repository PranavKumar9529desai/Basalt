//! Strict frontmatter bounds — the callable definition of where a note's YAML
//! block starts and ends.
//!
//! All offsets are absolute byte offsets into the original text, so callers
//! keep indexing the same string even after a byte-order mark or CRLF.

/// Absolute byte boundaries of a strict frontmatter block.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrontmatterBounds {
    /// First byte of the YAML content, just after the opening fence line.
    pub open_end: usize,
    /// First byte of the closing fence line.
    pub close_start: usize,
    /// First byte after the closing fence line's newline, where the body starts.
    pub body_start: usize,
}

/// True when `input` starts with a strict frontmatter opener, whether or not
/// the block closes. Lets callers distinguish an unterminated block from a
/// note with no frontmatter at all without restating the opener grammar.
#[must_use]
pub fn has_frontmatter_opener(input: &str) -> bool {
    let head = input.strip_prefix('\u{feff}').unwrap_or(input);
    head.starts_with("---\n") || head.starts_with("---\r\n")
}

/// Returns the strict frontmatter boundaries of `input`, or `None` when the
/// note has no well-formed frontmatter block.
#[must_use]
pub fn frontmatter_bounds(input: &str) -> Option<FrontmatterBounds> {
    if !has_frontmatter_opener(input) {
        return None;
    }
    let bom = if input.starts_with('\u{feff}') { 3 } else { 0 };
    let head = &input[bom..];
    let open_end = if head.starts_with("---\r\n") {
        bom + 5
    } else {
        bom + 4
    };

    let bytes = input.as_bytes();
    let mut search = open_end;
    while let Some(rel) = input[search..].find('\n') {
        let nl = search + rel;
        let mut line_end = nl;
        if line_end > search && bytes[line_end - 1] == b'\r' {
            line_end -= 1;
        }
        if matches!(&input[search..line_end], "---" | "...") {
            return Some(FrontmatterBounds {
                open_end,
                close_start: search,
                body_start: nl + 1,
            });
        }
        search = nl + 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::{frontmatter_bounds, has_frontmatter_opener, FrontmatterBounds};

    #[test]
    fn strict_opener_detection() {
        assert!(has_frontmatter_opener("---\nbody"));
        assert!(has_frontmatter_opener("---\r\nbody"));
        assert!(has_frontmatter_opener("\u{feff}---\nbody"));
        assert!(!has_frontmatter_opener("--- \nbody"));
        assert!(!has_frontmatter_opener(" ---\nbody"));
        assert!(!has_frontmatter_opener("----\nbody"));
        assert!(!has_frontmatter_opener("\n---\nbody"));
        assert!(!has_frontmatter_opener("---"));
    }

    /// The single table pinning the strict grammar at the public interface.
    #[test]
    fn strict_bounds_table() {
        let cases: &[(&str, Option<FrontmatterBounds>)] = &[
            (
                "---\na: b\n---\nbody\n",
                Some(FrontmatterBounds {
                    open_end: 4,
                    close_start: 9,
                    body_start: 13,
                }),
            ),
            (
                "---\r\na: b\r\n---\r\nbody\r\n",
                Some(FrontmatterBounds {
                    open_end: 5,
                    close_start: 11,
                    body_start: 16,
                }),
            ),
            (
                "\u{feff}---\na: b\n---\nbody\n",
                Some(FrontmatterBounds {
                    open_end: 7,
                    close_start: 12,
                    body_start: 16,
                }),
            ),
            (
                "---\na: b\n...\nbody\n",
                Some(FrontmatterBounds {
                    open_end: 4,
                    close_start: 9,
                    body_start: 13,
                }),
            ),
            // Rejections — strictness is as much a part of the rule as detection.
            ("--- \na: b\n---\nbody\n", None), // trailing space on opener
            ("---\na: b\n--- \nbody\n", None), // trailing space on closer
            (" ---\na: b\n---\nbody\n", None), // leading whitespace on opener
            ("----\na: b\n---\nbody\n", None), // four dashes are not a fence
            ("---\na: b\nbody\n", None),       // unclosed block
            ("---\na: b\n---", None),          // closer at end of file
            ("", None),                        // empty input
            ("just a note\nwith body\n", None), // no frontmatter
        ];

        for (input, expected) in cases {
            assert_eq!(frontmatter_bounds(input), *expected, "input: {input:?}");
        }
    }
}
