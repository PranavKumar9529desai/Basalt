//! Inline Markdown link destinations used by note-link indexing and backlinks.

/// Byte ranges for one inline Markdown link: full link and raw destination.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MarkdownLinkSpec {
    pub link_from: usize,
    pub link_to: usize,
    pub target_from: usize,
    pub target_to: usize,
}

/// Scan `[label](destination)` at `start`. Returns byte offsets into `input`.
pub fn scan_markdown_link(input: &str, start: usize) -> Option<MarkdownLinkSpec> {
    let bytes = input.as_bytes();
    if bytes.get(start) != Some(&b'[')
        || (start > 0 && bytes[start - 1] == b'!')
        || bytes.get(start + 1) == Some(&b'[')
    {
        return None;
    }

    let mut close_label = start + 1;
    while close_label < bytes.len() {
        match bytes[close_label] {
            b'\\' => close_label += 2,
            b'[' => return None,
            b']' => break,
            b'\n' => return None,
            _ => close_label += 1,
        }
    }
    if bytes.get(close_label..close_label + 2) != Some(b"](") {
        return None;
    }

    let mut cursor = close_label + 2;
    while bytes.get(cursor).is_some_and(u8::is_ascii_whitespace) {
        cursor += 1;
    }

    let (target_from, target_to) = if bytes.get(cursor) == Some(&b'<') {
        let from = cursor + 1;
        cursor = from;
        while cursor < bytes.len() {
            match bytes[cursor] {
                b'\\' => cursor += 2,
                b'>' => break,
                b'\n' => return None,
                _ => cursor += 1,
            }
        }
        if bytes.get(cursor) != Some(&b'>') {
            return None;
        }
        let to = cursor;
        cursor += 1;
        (from, to)
    } else {
        let from = cursor;
        let mut nested = 0usize;
        while cursor < bytes.len() {
            match bytes[cursor] {
                b'\\' => cursor += 2,
                b'(' => {
                    nested += 1;
                    cursor += 1;
                }
                b')' if nested > 0 => {
                    nested -= 1;
                    cursor += 1;
                }
                b')' | b' ' | b'\t' | b'\r' | b'\n' => break,
                _ => cursor += 1,
            }
        }
        (from, cursor)
    };

    while bytes.get(cursor).is_some_and(u8::is_ascii_whitespace) {
        cursor += 1;
    }
    if bytes.get(cursor) != Some(&b')') {
        let quote = *bytes.get(cursor)?;
        if !matches!(quote, b'\'' | b'"' | b'(') {
            return None;
        }
        let closing_quote = if quote == b'(' { b')' } else { quote };
        cursor += 1;
        while cursor < bytes.len() {
            match bytes[cursor] {
                b'\\' => cursor += 2,
                b'\n' => return None,
                b if b == closing_quote => {
                    cursor += 1;
                    break;
                }
                _ => cursor += 1,
            }
        }
        while bytes.get(cursor).is_some_and(u8::is_ascii_whitespace) {
            cursor += 1;
        }
    }
    if bytes.get(cursor) != Some(&b')') || target_from == target_to {
        return None;
    }

    Some(MarkdownLinkSpec {
        link_from: start,
        link_to: cursor + 1,
        target_from,
        target_to,
    })
}

/// Return local Markdown note destinations, excluding fragments, queries, and URLs.
pub fn markdown_note_target(target: &str) -> Option<&str> {
    let path = target.split(['#', '?']).next()?.trim();
    let bytes = path.as_bytes();
    if !bytes
        .get(bytes.len().saturating_sub(3)..)
        .is_some_and(|extension| extension.eq_ignore_ascii_case(b".md"))
        || path.starts_with("//")
        || path
            .split('/')
            .next()
            .is_some_and(|first| first.contains(':'))
    {
        return None;
    }
    Some(path)
}

#[cfg(test)]
mod tests {
    use super::{markdown_note_target, scan_markdown_link};

    #[test]
    fn scans_note_destinations_and_full_link_ranges() {
        let text = "[Label](Note.md#Heading)";
        let spec = scan_markdown_link(text, 0).unwrap();
        assert_eq!(&text[spec.link_from..spec.link_to], text);
        assert_eq!(&text[spec.target_from..spec.target_to], "Note.md#Heading");
        assert_eq!(
            markdown_note_target(&text[spec.target_from..spec.target_to]),
            Some("Note.md")
        );
    }

    #[test]
    fn skips_images_nested_labels_urls_and_non_markdown_destinations() {
        assert!(scan_markdown_link("![Label](Note.md)", 1).is_none());
        assert!(scan_markdown_link("[[Wiki]]", 0).is_none());
        assert!(scan_markdown_link("[nested [label]](Note.md)", 0).is_none());
        assert_eq!(markdown_note_target("https://host/Note.md"), None);
        assert_eq!(markdown_note_target("image.png"), None);
    }
}
