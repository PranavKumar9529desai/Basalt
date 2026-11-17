//! Parity baselines for the renderer's Turndown configuration.
//!
//! Every expectation below except the table one was derived from the current
//! JS converter (`apps/desktop/src/renderer/features/editor/lib/htmlToMarkdown.ts`)
//! and confirmed byte-for-byte against it with Turndown 7.2.4. The table case
//! is marked where `basalt-paste` intentionally diverges.

use basalt_paste::{normalize, Lane, PasteInput, PasteOptions, Pasting};

fn convert(html: &str) -> Pasting {
    normalize(&PasteInput {
        html: Some(html.to_string()),
        plain: String::new(),
        source_url: None,
        options: PasteOptions::default(),
    })
}

#[test]
fn headings_match_turndown_baseline() {
    let pasting = convert("<h1>Top</h1><h2>Section</h2><h3>Sub</h3>");

    assert_eq!(pasting.markdown, "# Top\n\n## Section\n\n### Sub");
    assert_eq!(pasting.lane, Lane::Markdown);
}

#[test]
fn fenced_code_with_language_matches_turndown_baseline() {
    let html =
        "<pre><code class=\"language-rust\">fn main() {\n    println!(\"hi\");\n}\n</code></pre>";

    assert_eq!(
        convert(html).markdown,
        "```rust\nfn main() {\n    println!(\"hi\");\n}\n```"
    );
}

#[test]
fn nested_list_matches_turndown_baseline() {
    let html = "<ul><li>Outer<ul><li>Inner</li></ul></li><li>Second</li></ul>";

    // Turndown pads a bullet with three spaces; the nested item indents by the
    // marker plus that padding (four columns).
    assert_eq!(
        convert(html).markdown,
        "-   Outer\n    -   Inner\n-   Second"
    );
}

#[test]
fn links_and_emphasis_match_turndown_baseline() {
    let html = "<p>See <a href=\"https://example.com\">Example</a> and \
                <em>italic</em> and <strong>bold</strong>.</p>";

    assert_eq!(
        convert(html).markdown,
        "See [Example](https://example.com) and *italic* and **bold**."
    );
}

#[test]
fn paragraphs_and_inline_code_match_turndown_baseline() {
    let html = "<p>Two picks: <code>apple</code> and <code>pear</code>.</p>\
                <p>Then <a href=\"notes.md\">read</a>.</p>";

    assert_eq!(
        convert(html).markdown,
        "Two picks: `apple` and `pear`.\n\nThen [read](notes.md)."
    );
}

#[test]
fn gfm_table_uses_pipe_syntax() {
    // Divergence: Turndown without `turndown-plugin-gfm` flattens a table to
    // one block per cell ("Name\n\nQty\n\nApple\n\n3\n\nPear\n\n7"). htmd emits
    // a GFM table, which is the behavior Basalt wants, so this case pins the
    // new output rather than the old one.
    let html = "<table><thead><tr><th>Name</th><th>Qty</th></tr></thead>\
                <tbody><tr><td>Apple</td><td>3</td></tr>\
                <tr><td>Pear</td><td>7</td></tr></tbody></table>";

    assert_eq!(
        convert(html).markdown,
        "| Name  | Qty |\n| ----- | --- |\n| Apple | 3   |\n| Pear  | 7   |"
    );
}

#[test]
fn images_keep_markdown_and_queue_asset_requests() {
    let html = "<p>Hello <img src=\"https://cdn.example.com/pic.png\" alt=\"pic\"> world</p>";

    let pasting = convert(html);

    assert_eq!(
        pasting.markdown,
        "Hello ![pic](https://cdn.example.com/pic.png) world"
    );
    assert_eq!(pasting.assets.len(), 1);
    assert_eq!(pasting.assets[0].url, "https://cdn.example.com/pic.png");
    assert_eq!(pasting.assets[0].alt.as_deref(), Some("pic"));
}

#[test]
fn plain_text_paste_passes_through_without_html() {
    let pasting = normalize(&PasteInput {
        html: None,
        plain: "  just text\n".to_string(),
        source_url: None,
        options: PasteOptions::default(),
    });

    assert_eq!(pasting.markdown, "just text");
    assert!(pasting.assets.is_empty());
    assert!(pasting.warnings.is_empty());
}
