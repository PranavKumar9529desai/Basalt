//! Rule 5 — heading emphasis.
//!
//! `<h2><strong>Heading</strong></h2>` converts to `## **Heading**`, which
//! renders as bold text inside a heading: redundant markup in the note source.
//! The emphasis is dropped only when it wraps the entire heading text, so
//! `## **A** and B` and `## **A** **B**` are left as written.

use super::code_spans;

pub(super) fn apply(markdown: &str) -> String {
    let mut out = String::with_capacity(markdown.len());

    for (is_code, chunk) in code_spans::split(markdown) {
        if is_code {
            out.push_str(chunk);
        } else {
            for line in chunk.split_inclusive('\n') {
                push_line(line, &mut out);
            }
        }
    }

    out
}

fn push_line(line: &str, out: &mut String) {
    let Some((markers, rest)) = split_heading(line) else {
        out.push_str(line);
        return;
    };

    let (text, newline) = split_trailing_newline(rest);
    let Some(inner) = wrap_emphasis(text.trim()) else {
        out.push_str(line);
        return;
    };

    out.push_str(markers);
    out.push(' ');
    out.push_str(inner);
    out.push_str(newline);
}

/// `("#"…)` and everything after the required space, for an ATX heading line.
fn split_heading(line: &str) -> Option<(&str, &str)> {
    let hash_count = line.bytes().take_while(|&byte| byte == b'#').count();
    if !(1..=6).contains(&hash_count) || line.as_bytes().get(hash_count) != Some(&b' ') {
        return None;
    }
    Some((&line[..hash_count], &line[hash_count + 1..]))
}

fn split_trailing_newline(line: &str) -> (&str, &str) {
    let text = line.trim_end_matches(['\r', '\n']);
    (text, &line[text.len()..])
}

/// The text inside `**…**` / `__…__` when the emphasis wraps all of `text`.
fn wrap_emphasis(text: &str) -> Option<&str> {
    for marker in ["**", "__"] {
        if text.len() > 2 * marker.len()
            && text.starts_with(marker)
            && text.ends_with(marker)
        {
            let inner = &text[marker.len()..text.len() - marker.len()];
            if !inner.trim().is_empty() && !inner.contains(marker) {
                return Some(inner);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn bold_wrapping_the_whole_heading_is_dropped() {
        assert_eq!(apply("## **Section**"), "## Section");
        assert_eq!(apply("### __Deep__"), "### Deep");
    }

    #[test]
    fn partial_emphasis_is_kept() {
        assert_eq!(apply("## **A** and B"), "## **A** and B");
        assert_eq!(apply("## **A** **B**"), "## **A** **B**");
        assert_eq!(apply("A ## **B**"), "A ## **B**");
    }

    #[test]
    fn code_is_untouched() {
        let markdown = "```\n## **Section**\n```\n## **Real**";

        assert_eq!(apply(markdown), "```\n## **Section**\n```\n## Real");
    }
}
