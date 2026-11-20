//! Deterministic transforms that turn converted vendor output into Basalt
//! Markdown.
//!
//! # Pipeline order
//!
//! The rules run in two stages. The HTML stage runs inside `markdown::converter`
//! (while the parsed tree still carries attributes), the Markdown stage runs
//! here over the converter's string output. The order is load-bearing:
//!
//! 1. [`code_language`] — HTML, converter handler on `code`. Extends fence
//!    language detection *before* a fence is emitted, because the class
//!    attribute is gone once the fence exists.
//! 2. [`table`] — HTML, converter handler on `table`. Decides GFM vs raw HTML
//!    block while the table structure is still inspectable.
//! 3. [`whitespace`] — Markdown. Scrub NBSP / zero-width characters first so
//!    every later rule matches plain ASCII delimiters.
//! 4. [`list_repair`] — Markdown. Tightens nested lists and closes task
//!    markers after the scrub, so an NBSP cannot hide a marker gap.
//! 5. [`math`] — Markdown. Rewrite `\(` `\)` `\[` `\]` after scrubbing, so a
//!    zero-width character wedged between a backslash and its bracket cannot
//!    hide a delimiter.
//! 6. [`heading_emphasis`] — Markdown. Runs after the scrubbing so an NBSP
//!    cannot make emphasis look like it does not wrap the heading text.
//! 7. [`heading_escape`] — Markdown. Removes htmd's ordered-list escape from
//!    heading text (`## 1\. Typography`), where no list can start.
//! 8. [`nested_fence`] — Markdown. Unwraps a Mermaid fence that is quoted
//!    inside another fence, then [`mermaid_fence`] labels a fence whose content
//!    is a diagram but whose language was lost.
//! 9. [`frontmatter`] — Markdown, last. It inspects the final first line, so it
//!    must not run before anything that could change that line.
//!
//! `apply` only performs steps 3–9; steps 1–2 are wired into
//! [`crate::markdown::converter`]. Every rule is idempotent, so `apply` is too.
//!
//! # Boundaries
//!
//! - These rules never sanitize. Any HTML they emit is raw; DOMPurify at the
//!   render sink is the only sanitizer (ADR-104).
//! - They only touch HTML-derived Markdown. Plain-text clipboard cleaning
//!   (ANSI, glyph soup, terminal artifacts) belongs to
//!   `packages/editor/src/input/paste-cleaner.ts` and is not duplicated here.

pub(crate) mod chrome;
pub(crate) mod citations;
pub(crate) mod code_language;
mod code_spans;
mod css_noise;
mod frontmatter;
mod heading_emphasis;
mod heading_escape;
pub(crate) mod inline_html;
mod link_images;
pub(crate) mod list_repair;
pub(crate) mod math;
mod math_unescape;
mod mermaid_fence;
mod nested_fence;
pub(crate) mod table;
mod whitespace;

/// Normalize converted Markdown.
///
/// `html_derived` gates the list repair: that rule exists to undo vendor HTML
/// shapes (`<li><p>` wrappers, `<input type=checkbox>`), and applying it to a
/// plain-text paste would rewrite loose lists the user wrote on purpose.
pub fn apply(markdown: String, html_derived: bool) -> String {
    let markdown = whitespace::apply(&markdown);
    // Generated diagram CSS can arrive as element text in either flavour (the
    // HTML copy serialises it), so the net runs on both lanes. The island's
    // own CSS is already inside the island document, never here.
    let markdown = css_noise::apply(&markdown);
    let markdown = if html_derived {
        list_repair::apply(&markdown)
    } else {
        markdown
    };
    // Image links are a host question, not a lane question: both flavours
    // serialise an inline image as a link in some cases.
    let markdown = link_images::apply(&markdown);
    let markdown = math_unescape::apply(&markdown);
    let markdown = heading_emphasis::apply(&markdown);
    let markdown = heading_escape::apply(&markdown);
    let markdown = nested_fence::apply(&markdown);
    let markdown = mermaid_fence::apply(&markdown);
    frontmatter::apply(markdown)
}

#[cfg(test)]
mod tests {
    use super::apply;

    /// A paste that exercises every Markdown-stage rule at once.
    const BUSY: &str = "## **Section**\n\n\
        Inline math \\(a^2\\) and display \\[b^2\\].\n\n\
        NBSP\u{a0}and zero\u{200b}width.\n\n\
        ```rust\nlet m = \\(untouched\\);\n```\n\n\
        ---\n";

    #[test]
    fn apply_is_idempotent() {
        let once = apply(BUSY.to_string(), true);
        let twice = apply(once.clone(), true);

        assert_eq!(once, twice);
    }

    #[test]
    fn apply_is_idempotent_for_a_leading_delimiter() {
        let once = apply("---\nnot frontmatter".to_string(), true);
        let twice = apply(once.clone(), true);

        assert_eq!(once, twice);
        assert_eq!(once, "\\---\nnot frontmatter");
    }
}
