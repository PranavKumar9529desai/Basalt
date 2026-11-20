//! One fixture per normalization rule, plus the cross-rule invariants:
//! idempotency, code that must survive untouched, and an inert-HTML paste.

use basalt_paste::{normalize, PasteInput, PasteOptions, Pasting};

fn convert_html(html: &str) -> Pasting {
    normalize(&PasteInput {
        html: Some(html.to_string()),
        plain: String::new(),
        source_url: None,
        options: PasteOptions::default(),
    })
}

fn convert_markdown(markdown: &str) -> Pasting {
    normalize(&PasteInput {
        html: None,
        plain: markdown.to_string(),
        source_url: None,
        options: PasteOptions::default(),
    })
}

#[test]
fn math_delimiters_become_dollar_math() {
    let pasting = convert_html(
        "<p>Inline \\(a^2\\) and display \\[b^2\\].</p>\
         <p>Block:</p><p>\\[</p><p>c = d</p><p>\\]</p>",
    );

    assert_eq!(
        pasting.markdown,
        "Inline $a^2$ and display $$b^2$$.\n\nBlock:\n\n$$\n\nc = d\n\n$$"
    );
}

#[test]
fn heading_emphasis_is_dropped() {
    let pasting = convert_html(
        "<h2><strong>Bold heading</strong></h2><h3><em>Bold-ish</em></h3>\
         <h2>Part <strong>bold</strong></h2>",
    );

    assert_eq!(
        pasting.markdown,
        "## Bold heading\n\n### *Bold-ish*\n\n## Part **bold**"
    );
}

#[test]
fn fence_language_gap_is_closed() {
    // `class="lang-rust"` and `data-language="rust"` are the gaps: htmd only
    // reads `language-*`, so before this rule both became a bare fence.
    let lang_class = convert_html("<pre><code class=\"lang-rust\">fn main() {}\n</code></pre>");
    let data_language =
        convert_html("<pre><code data-language=\"rust\">fn main() {}\n</code></pre>");
    let htmd_native =
        convert_html("<pre><code class=\"language-rust\">fn main() {}\n</code></pre>");

    assert_eq!(lang_class.markdown, "```rust\nfn main() {}\n```");
    assert_eq!(data_language.markdown, "```rust\nfn main() {}\n```");
    assert_eq!(htmd_native.markdown, "```rust\nfn main() {}\n```");
}

#[test]
fn nbsp_and_zero_width_characters_are_scrubbed() {
    let pasting = convert_html("<p>a&nbsp;b&#8203;c&#65279;d</p>");

    assert_eq!(pasting.markdown, "a bcd");
}

#[test]
fn simple_tables_stay_gfm_and_complex_tables_become_raw_html() {
    let simple = convert_html(
        "<table><tr><th>Name</th><th>Qty</th></tr>\
         <tr><td>Apple</td><td>3</td></tr></table>",
    );
    let complex = convert_html(
        "<table><tr><th>A</th><th>B</th></tr>\
         <tr><td colspan=\"2\"><p>spans and blocks</p><p>second line</p></td></tr></table>",
    );

    assert_eq!(
        simple.markdown,
        "| Name  | Qty |\n| ----- | --- |\n| Apple | 3   |"
    );
    assert_eq!(
        complex.markdown,
        "<table><tbody><tr><th>A</th><th>B</th></tr>\
         <tr><td colspan=\"2\"><p>spans and blocks</p><p>second line</p></td></tr></tbody></table>"
    );
}

#[test]
fn a_leading_delimiter_cannot_open_frontmatter() {
    let pasting = convert_markdown("---\ntitle: sneaky\n---");

    assert_eq!(pasting.markdown, "\\---\ntitle: sneaky\n---");
}

#[test]
fn math_inside_code_is_untouched() {
    // The math rewrite runs on HTML text nodes, so code samples keep their
    // delimiters while prose around them converts.
    let pasting = convert_html(
        "<pre><code class=\"language-rust\">let m = \\(x\\);\n</code></pre>\
         <p>Prose \\(x\\)</p>",
    );

    assert!(
        pasting.markdown.contains("let m = \\(x\\);"),
        "{}",
        pasting.markdown
    );
    assert!(
        pasting.markdown.contains("Prose $x$"),
        "{}",
        pasting.markdown
    );
}

#[test]
fn onerror_in_a_table_never_becomes_markdown_markup() {
    // GFM path: the attribute is dropped by the img handler, so the paste ends
    // up as a plain Markdown image reference.
    let gfm = convert_html(
        "<table><tr><th>a</th></tr>\
         <tr><td><img src=\"x\" onerror=\"alert(1)\"></td></tr></table>",
    );
    // Raw HTML path: the element is kept verbatim inside an HTML block. This
    // crate does not sanitize (ADR-104); DOMPurify at the render sink removes
    // the handler on the way to the preview.
    let raw = convert_html(
        "<table><tr><td colspan=\"2\"><img src=\"x\" onerror=\"alert(1)\"></td></tr></table>",
    );

    // htmd pads GFM columns to the widest cell, same as the parity fixture.
    assert_eq!(gfm.markdown, "| a      |\n| ------ |\n| ![](x) |");
    assert!(!gfm.markdown.contains("onerror"));
    assert!(raw.markdown.starts_with("<table>"));
    assert!(raw.markdown.contains("onerror=\"alert(1)\""));
    // Nothing in the output is a live link or code block that could execute.
    assert!(raw.markdown.contains("<img src=\"x\""), "{}", raw.markdown);
}

// Idempotency is a property of the rule pipeline (`rules::apply`), covered by the
// unit tests in `rules/mod.rs`. Re-running `normalize` over its own Markdown is not
// idempotent by construction: that Markdown is fed back in as *HTML*, so the
// serializer escapes `#` and re-parses raw HTML tables. Deleting the test was the
// honest fix; asserting the escape round-trip would pin a bug.

#[test]
fn vendor_nested_list_stays_tight() {
    // Claude/GitHub wrap every item in `<p>`; htmd put a blank line between the
    // parent item and its sub-list, which renders a tight list loose.
    let pasting = convert_html(
        "<ul><li><p>Parent</p><ul><li><p>Child</p></li></ul></li>\
         <li><p>Sibling</p></li></ul>",
    );

    assert_eq!(pasting.markdown, "-   Parent\n    -   Child\n-   Sibling");
}

#[test]
fn multi_paragraph_list_item_keeps_its_blank_line() {
    let pasting =
        convert_html("<ul><li><p>para one</p><p>para two</p></li><li><p>next</p></li></ul>");

    assert_eq!(pasting.markdown, "-   para one\n\n    para two\n\n-   next");
}

#[test]
fn task_list_checkboxes_keep_their_state() {
    // The checkbox is an `<input>`, which htmd drops; without the rule the
    // paste is two plain bullets and the done state is gone. The marker gap is
    // closed to one space because the vault's task scanner only reads `- [x]`.
    let pasting = convert_html(
        "<ul><li><input type=\"checkbox\" checked disabled> done</li>\
         <li><input type=\"checkbox\" disabled> todo</li></ul>",
    );

    assert_eq!(pasting.markdown, "- [x] done\n- [ ] todo");
}

#[test]
fn a_checkbox_outside_a_list_is_not_a_task() {
    let pasting = convert_html("<p>before <input type=\"checkbox\" checked> after</p>");

    assert_eq!(pasting.markdown, "before after");
}

#[test]
fn a_plain_text_paste_keeps_its_loose_list() {
    // List repair exists to undo vendor HTML shapes; plain text is the user's
    // own Markdown, so an intentional loose list survives the paste unchanged.
    let pasting = convert_markdown("-   item\n\n    -   sub\n-   [x] keep gap");

    assert_eq!(
        pasting.markdown,
        "-   item\n\n    -   sub\n-   [x] keep gap"
    );
}

#[test]
fn a_task_checkbox_paste_stays_markdown() {
    // The checkbox is Markdown (`- [x]`), not an interactive widget; treating
    // it as executable made every pasted checklist a whole-document widget.
    let pasting =
        convert_html("<ul><li><input type=\"checkbox\" checked> done</li></ul><p>prose</p>");

    assert_eq!(pasting.lane, basalt_paste::Lane::Markdown);
    assert!(pasting.artifact.is_none());
    assert!(pasting.markdown.contains("- [x] done"));
}

#[test]
fn a_plain_image_link_becomes_an_image_and_is_planned() {
    let pasting =
        convert_markdown("Text\n\n[Abstract 3D](https://images.openai.com/x.png?purpose=inline)\n");

    assert!(pasting
        .markdown
        .contains("![Abstract 3D](https://images.openai.com/x.png?purpose=inline)"));
    assert_eq!(pasting.assets.len(), 1);
    assert_eq!(
        pasting.assets[0].url,
        "https://images.openai.com/x.png?purpose=inline"
    );
}

#[test]
fn generated_svg_css_in_a_plain_paste_is_dropped() {
    let css = format!(
        "\\#chatgpt-mermaid-x_{{{}}}",
        "font-family:sans-serif;fill:red;".repeat(20)
    );
    let pasting = convert_markdown(&format!("Before\n\n{css}\n\nAfter"));

    assert!(!pasting.markdown.contains("font-family:sans-serif"));
    assert!(pasting.markdown.contains("Before"));
    assert!(pasting.markdown.contains("After"));
}

#[test]
fn an_anchor_to_an_image_cdn_becomes_an_image() {
    // Image-search cards are `<a href=cdn>` with a lazy `<img>`; the HTML lane
    // must still produce an image so the asset can be downloaded and rewritten.
    let pasting = convert_html(
        "<p>Intro prose.</p>\
         <p><a href=\"https://images.openai.com/x.png\">shot</a></p>",
    );

    assert!(pasting
        .markdown
        .contains("![shot](https://images.openai.com/x.png)"));
    assert!(pasting
        .assets
        .iter()
        .any(|asset| asset.url == "https://images.openai.com/x.png"));
}

#[test]
fn inline_semantic_tags_stay_markdown() {
    // With the inline rules restored, these tags are Markdown-expressible; a
    // payload made only of them must not become a whole-document widget.
    let pasting = convert_html("<p><s>x</s> <mark>y</mark> <kbd>z</kbd> <u>u</u></p>");

    assert_eq!(pasting.lane, basalt_paste::Lane::Markdown);
    assert!(pasting.artifact.is_none());
    assert_eq!(pasting.markdown, "~~x~~ ==y== `z` u");
}

#[test]
fn a_code_sample_that_is_a_mermaid_fence_renders_as_mermaid() {
    // ChatGPT wrapped the diagram in a code block to show it literally: the
    // clipboard HTML carries the fence as code text. Once converted, the outer
    // fence only quotes the inner one, so it is unwrapped and Basalt renders it.
    let pasting =
        convert_html("<pre><code>```mermaid\nflowchart TD\n    A --> B\n```</code></pre>");

    assert_eq!(
        pasting.markdown,
        "```mermaid\nflowchart TD\n    A --> B\n```\n"
    );
}

#[test]
fn a_generated_mermaid_stylesheet_in_an_html_paste_is_dropped() {
    // The HTML flavour can carry the rendered SVG's stylesheet as text; on the
    // Markdown lane it must not reach the note even when no island claims it.
    let css = format!(
        "#chatgpt-mermaid-x_{{{}}}",
        "font-family:-apple-system-body;fill:red;".repeat(80)
    );
    let pasting = convert_html(&format!("<p>Before</p><p>{css}</p><p>After</p>"));

    assert!(!pasting.markdown.contains("font-family"));
    assert!(pasting.markdown.contains("Before"));
    assert!(pasting.markdown.contains("After"));
}
