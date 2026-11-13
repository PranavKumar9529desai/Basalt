//! Rule 4 — math delimiters.
//!
//! Vendors that ship a formula editor (Notion, Confluence, Google Docs with the
//! equation add-on) emit LaTeX with `\(…\)` / `\[…\]` delimiters. Basalt's
//! renderer speaks `$…$` / `$$…$$`.
//!
//! Delimiters are rewritten in place: `\[` becomes `$$` wherever it appears, so
//! a `\[` and its `\]` on different lines become a display-math block with no
//! extra pass. Fenced blocks and inline code spans are skipped wholesale.
//!
//! Existing `$` math is left alone: nothing here rewrites a `$` span, and a
//! delimiter that would fuse with an adjacent `$` (`$\(x\)$` turning inline
//! math into display math) is left untouched.

use super::code_spans;

pub(super) fn apply(markdown: &str) -> String {
    let mut out = String::with_capacity(markdown.len());

    for (is_code, chunk) in code_spans::split(markdown) {
        if is_code {
            out.push_str(chunk);
        } else {
            rewrite_delimiters(chunk, &mut out);
        }
    }

    out
}

fn rewrite_delimiters(prose: &str, out: &mut String) {
    let bytes = prose.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'\\' {
            // Count the whole run: the converter escapes literal backslashes, so a
            // vendor's `\(` can arrive as `\\(` or even `\\\(` depending on which
            // neighbouring character it also escapes. The run is a serialization
            // artifact; the delimiter character after it is what carries meaning.
            let run_start = i;
            while i < bytes.len() && bytes[i] == b'\\' {
                i += 1;
            }

            // Conversion would fuse this delimiter with existing `$` math, and a
            // delimiter inside `$…$` is already math.
            let guarded =
                run_start > 0 && bytes[run_start - 1] == b'$' || bytes.get(i + 1) == Some(&b'$');

            if let Some(replacement) = math_delimiter(bytes.get(i).copied()).filter(|_| !guarded) {
                out.push_str(replacement);
                i += 1; // consume the delimiter character itself
                continue;
            }

            out.push_str(&prose[run_start..i]);
            continue;
        }

        let len = utf8_len(bytes[i]);
        out.push_str(&prose[i..i + len]);
        i += len;
    }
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
    use super::apply;

    #[test]
    fn inline_math_becomes_dollar_math() {
        assert_eq!(apply("Euler: \\(e^{i\\pi} + 1 = 0\\)"), "Euler: $e^{i\\pi} + 1 = 0$");
    }

    #[test]
    fn display_math_becomes_double_dollar() {
        assert_eq!(apply("\\[a^2 + b^2 = c^2\\]"), "$$a^2 + b^2 = c^2$$");
    }

    #[test]
    fn multiline_display_math_is_converted() {
        assert_eq!(
            apply("\\[\na = b\n\\]"),
            "$$\na = b\n$$"
        );
    }

    #[test]
    fn fenced_code_is_untouched() {
        let markdown = "```rust\nlet m = \\(x\\);\n```\nOutside \\(y\\)";

        assert_eq!(
            apply(markdown),
            "```rust\nlet m = \\(x\\);\n```\nOutside $y$"
        );
    }

    #[test]
    fn inline_code_is_untouched() {
        assert_eq!(apply("`\\(x\\)` then \\(y\\)"), "`\\(x\\)` then $y$");
    }

    #[test]
    fn existing_dollar_math_is_not_double_converted() {
        assert_eq!(apply("$x + y$ and $\\alpha$"), "$x + y$ and $\\alpha$");
        assert_eq!(apply("$\\(x\\)$"), "$\\(x\\)$");
    }

    #[test]
    fn escaped_backslash_before_a_delimiter_is_a_serialization_artifact() {
        // The converter escapes literal backslashes, so a vendor's `\[x\]`
        // arrives as `\\[x\\]`. The two spellings are indistinguishable from a
        // user-typed literal, and this is a vendor-LaTeX ingest path, so the
        // delimiter wins. Documented trade-off, not an oversight.
        assert_eq!(apply("literal \\\\[x\\\\]"), "literal $$x$$");
        // A doubled backslash that is not before a delimiter stays literal.
        assert_eq!(apply("literal \\\\x"), "literal \\\\x");
    }
}
