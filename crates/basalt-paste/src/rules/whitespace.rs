//! Rule 3 — whitespace and invisible characters.
//!
//! Clipboard HTML carries characters that exist only because an entity was
//! serialised: `&nbsp;` arrives as U+00A0, and copy buttons like Google Docs'
//! sprinkle zero-width marks around runs. They are invisible in the editor but
//! break delimiter matching (`#\u{a0}Heading`), search, and diffs.
//!
//! Scope: HTML-derived text only. ANSI escape sequences, terminal glyph soup
//! and emoji presentation belong to the plain-text lane
//! (`packages/editor/src/input/paste-cleaner.ts`); re-implementing them here
//! would give two owners for one behaviour.
//!
//! Fenced blocks and inline code spans keep their characters: a zero-width
//! space inside a code sample is part of the sample.

use super::code_spans;

/// Characters that vanish without changing the visible text.
fn is_zero_width(ch: char) -> bool {
    matches!(
        ch,
        '\u{200b}' // zero-width space
            | '\u{200c}' // zero-width non-joiner
            | '\u{200d}' // zero-width joiner
            | '\u{200e}' // left-to-right mark
            | '\u{200f}' // right-to-left mark
            | '\u{2060}' // word joiner
            | '\u{feff}' // zero-width no-break space / BOM
            | '\u{00ad}' // soft hyphen
    )
}

/// Characters that become an ordinary space.
fn is_space_like(ch: char) -> bool {
    matches!(
        ch,
        '\u{00a0}' // no-break space
            | '\u{202f}' // narrow no-break space
            | '\u{2007}' // figure space
    )
}

pub(super) fn apply(markdown: &str) -> String {
    let mut out = String::with_capacity(markdown.len());

    for (is_code, chunk) in code_spans::split(markdown) {
        if is_code {
            out.push_str(chunk);
            continue;
        }
        for ch in chunk.chars() {
            if is_zero_width(ch) {
                continue;
            }
            out.push(if is_space_like(ch) { ' ' } else { ch });
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn nbsp_becomes_a_space() {
        assert_eq!(apply("a\u{a0}b"), "a b");
    }

    #[test]
    fn zero_width_characters_are_removed() {
        assert_eq!(apply("ze\u{200b}ro\u{feff}width"), "zerowidth");
    }

    #[test]
    fn code_keeps_its_characters() {
        assert_eq!(apply("`a\u{a0}b`"), "`a\u{a0}b`");
        assert_eq!(apply("```\na\u{200b}b\n```"), "```\na\u{200b}b\n```");
    }
}
