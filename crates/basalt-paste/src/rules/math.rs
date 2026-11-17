//! Rule 4 — math delimiters, rewritten on the parsed tree.
//!
//! Vendors emit LaTeX with `\(…\)` / `\[…\]` delimiters; Basalt renders `$…$` /
//! `$$…$$`. The rewrite happens on **text nodes before markdown serialization**,
//! not on the markdown string: the converter escapes bracketed text (`[1]` →
//! `\[1\]`), so a post-pass cannot tell a vendor's display-math delimiter from
//! an escaped literal bracket — and rewriting the wrong one corrupts prose
//! (`<sup>[1]</sup>` became `$$1$$`) and breaks tables.
//!
//! Text inside `code`, `pre`, `kbd` and `samp` is skipped: a code sample keeps
//! its source delimiters.

use std::rc::Rc;

use markup5ever_rcdom::{Node, NodeData};

/// Rewrite every `\(` `\)` `\[` `\]` in text nodes outside code.
pub(crate) fn rewrite_tree(node: &Rc<Node>) {
    // `in_math` travels across siblings: an equation may wrap an inline element
    // (`\(x = <b>y</b> + \alpha\)`), and state reset per text node would leave
    // the second half's backslashes double-escaped.
    let mut in_math = false;
    walk(node, false, &mut in_math);
}

fn walk(node: &Rc<Node>, in_code: bool, in_math: &mut bool) {
    let in_code = in_code
        || matches!(&node.data, NodeData::Element { name, .. }
            if matches!(name.local.as_ref(), "code" | "pre" | "kbd" | "samp"));

    match &node.data {
        NodeData::Text { contents } => {
            if in_code {
                return;
            }
            // Only a run containing a backslash can hold a delimiter, so the
            // common node costs one scan and no allocation.
            if !contents.borrow().contains('\\') {
                return;
            }
            let current = contents.borrow().to_string();
            let rewritten = rewrite_delimiters(&current, in_math);
            if rewritten != current {
                contents.replace(rewritten.into());
            }
        }
        _ => {
            for child in node.children.borrow().iter() {
                walk(child, in_code, in_math);
            }
        }
    }
}

/// Sentinel for a backslash inside a math span.
///
/// The markdown serializer escapes text, so a LaTeX body would reach the note as
/// `\\pi` — which KaTeX reads as a line break, not `\pi`. Math bodies are
/// emitted with this sentinel and restored after serialization
/// ([`super::math_unescape`]).
pub(crate) const BACKSLASH_SENTINEL: char = '\u{e000}';

/// Convert LaTeX delimiters in one text run.
pub(crate) fn rewrite_delimiters(text: &str, in_math: &mut bool) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'\\' {
            // A delimiter that would fuse with existing `$` math is left alone.
            let guarded = (i > 0 && bytes[i - 1] == b'$') || bytes.get(i + 2) == Some(&b'$');
            if let Some(replacement) =
                math_delimiter(bytes.get(i + 1).copied()).filter(|_| !guarded)
            {
                let closing = matches!(bytes.get(i + 1), Some(b')') | Some(b']'));
                out.push_str(replacement);
                *in_math = !closing;
                i += 2;
                continue;
            }
        }

        let len = utf8_len(bytes[i]);
        if *in_math && bytes[i] == b'\\' {
            out.push(BACKSLASH_SENTINEL);
        } else {
            out.push_str(&text[i..i + len]);
        }
        i += len;
    }

    out
}

fn math_delimiter(byte: Option<u8>) -> Option<&'static str> {
    match byte? {
        b'(' | b')' => Some("$"),
        b'[' | b']' => Some("$$"),
        _ => None,
    }
}

fn utf8_len(lead: u8) -> usize {
    match lead {
        0x00..=0x7f => 1,
        0xc0..=0xdf => 2,
        0xe0..=0xef => 3,
        _ => 4,
    }
}

#[cfg(test)]
mod tests {
    use super::rewrite_delimiters;

    /// The pair as the pipeline runs it: rewrite, then restore backslashes.
    fn rewrite(text: &str) -> String {
        let mut in_math = false;
        super::super::math_unescape::apply(&rewrite_delimiters(text, &mut in_math))
    }

    #[test]
    fn inline_math_becomes_dollar_math() {
        assert_eq!(
            rewrite("Euler: \\(e^{i\\pi} + 1 = 0\\)"),
            "Euler: $e^{i\\pi} + 1 = 0$"
        );
    }

    #[test]
    fn display_math_becomes_double_dollar() {
        assert_eq!(rewrite("\\[a^2 + b^2 = c^2\\]"), "$$a^2 + b^2 = c^2$$");
    }

    #[test]
    fn multiline_display_math_is_converted() {
        assert_eq!(rewrite("\\[\na = b\n\\]"), "$$\na = b\n$$");
    }

    #[test]
    fn a_literal_bracket_is_never_touched() {
        // The regression this pass exists to prevent: a citation marker is
        // ordinary text, and only the markdown serializer escapes it later.
        assert_eq!(
            rewrite("improved[1] and scaled[2][3]."),
            "improved[1] and scaled[2][3]."
        );
    }

    #[test]
    fn a_backslash_before_other_text_is_literal() {
        assert_eq!(rewrite("C:\\path\\to\\file"), "C:\\path\\to\\file");
    }

    #[test]
    fn existing_dollar_math_is_not_double_converted() {
        assert_eq!(rewrite("$x + y$ and $\\alpha$"), "$x + y$ and $\\alpha$");
        assert_eq!(rewrite("$\\(x\\)$"), "$\\(x\\)$");
    }
}
