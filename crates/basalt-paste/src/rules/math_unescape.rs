//! Restore backslashes inside math spans after markdown serialization.
//!
//! The serializer escapes text, so a LaTeX body written by [`super::math`] would
//! arrive as `\\pi`. That pass emits a sentinel instead; this one turns the
//! sentinel back into a real backslash. Code spans and fences are left alone.

use super::code_spans;
use super::math::BACKSLASH_SENTINEL;

pub(crate) fn apply(markdown: &str) -> String {
    if !markdown.contains(BACKSLASH_SENTINEL) {
        return markdown.to_string();
    }

    let mut out = String::with_capacity(markdown.len());
    for (is_code, chunk) in code_spans::split(markdown) {
        if is_code {
            out.push_str(chunk);
        } else {
            out.push_str(&chunk.replace(BACKSLASH_SENTINEL, "\\"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn the_sentinel_becomes_a_backslash() {
        let markdown = format!("$\u{e000}pi r^2$");
        assert_eq!(apply(&markdown), "$\\pi r^2$");
    }

    #[test]
    fn plain_markdown_is_untouched() {
        assert_eq!(apply("plain \\ text"), "plain \\ text");
    }
}
