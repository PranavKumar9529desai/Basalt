//! Regression fixtures for the shapes the four target products actually paste.
//!
//! These are hand-built from the documented/measured formats (see the effort map),
//! not captured bytes: they pin the *pipeline contracts* — math delimiters, code
//! fences, tables, citation markers, and the lane each shape takes.

use basalt_paste::{normalize, Lane, PasteInput, PasteOptions};

fn normalize_html(html: &str) -> basalt_paste::Pasting {
    normalize(&PasteInput {
        html: Some(html.to_string()),
        plain: String::new(),
        source_url: None,
        options: PasteOptions::default(),
    })
}

#[test]
fn perplexity_citation_markers_survive_as_text_and_stay_markdown() {
    let pasting = normalize_html(
        "<p>Quantum error correction improved<sup>[1]</sup> and scaled<sup>[2][3]</sup>.</p>\
         <p>Sources: <a href=\"https://a.example\">A</a>, <a href=\"https://b.example\">B</a></p>",
    );

    // The citation marker is text, never display math, and the superscript tag
    // no longer forces an HTML block.
    println!("LANE={:?}\nMD={}", pasting.lane, pasting.markdown);
    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(!pasting.markdown.contains("$$"), "{}", pasting.markdown);
    assert!(pasting.markdown.contains('1'), "{}", pasting.markdown);
    assert!(
        pasting.markdown.contains("[A](https://a.example)"),
        "{}",
        pasting.markdown
    );
}

#[test]
fn chatgpt_shape_keeps_heading_and_both_math_forms() {
    let pasting = normalize_html(
        "<h2><strong>Answer</strong></h2><p>Area is \\(\\pi r^2\\) and</p>\
         <p>\\[ V = \\frac{4}{3}\\pi r^3 \\]</p>",
    );

    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(
        pasting.markdown.starts_with("## Answer"),
        "{}",
        pasting.markdown
    );
    assert!(
        pasting.markdown.contains("$\\pi r^2$"),
        "{}",
        pasting.markdown
    );
    assert!(
        pasting.markdown.contains("$$ V = \\frac{4}{3}\\pi r^3 $$"),
        "{}",
        pasting.markdown
    );
}

#[test]
fn gemini_shape_keeps_latex_and_table() {
    let pasting = normalize_html(
        "<h3>Formula</h3><p>Use \\(E=mc^2\\).</p>\
         <table><thead><tr><th>Term</th><th>Meaning</th></tr></thead>\
         <tbody><tr><td>E</td><td>energy</td></tr></tbody></table>",
    );

    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(
        pasting.markdown.contains("$E=mc^2$"),
        "{}",
        pasting.markdown
    );
    assert!(pasting.markdown.contains("| Term"), "{}", pasting.markdown);
    assert!(
        pasting.markdown.contains("| E    | energy"),
        "{}",
        pasting.markdown
    );
}

#[test]
fn deepseek_shape_keeps_fence_language_and_math() {
    let pasting = normalize_html(
        "<p>Try \\(a^2+b^2=c^2\\):</p>\
         <pre><code class=\"language-python\">print(1)\n</code></pre>",
    );

    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(
        pasting.markdown.contains("$a^2+b^2=c^2$"),
        "{}",
        pasting.markdown
    );
    assert!(
        pasting.markdown.contains("```python"),
        "{}",
        pasting.markdown
    );
}

#[test]
fn claude_artifact_wrapper_is_text_not_a_widget() {
    // A wrapper div adds no behavior and no presentation: the converter drops
    // the tag and the content stays ordinary Markdown.
    let pasting = normalize_html(
        "<div class=\"artifact-block\"><h2>Plan</h2><ul><li>one</li><li>two</li></ul></div>",
    );

    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(pasting.markdown.contains("## Plan"), "{}", pasting.markdown);
}

#[test]
fn a_script_payload_is_still_a_widget() {
    let pasting = normalize_html("<div id=\"root\"></div><script>render()</script>");

    assert_eq!(pasting.lane, Lane::WidgetAsset);
}

#[test]
fn an_svg_root_is_an_svg_asset() {
    let pasting =
        normalize_html("<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"4\"/></svg>");

    assert_eq!(pasting.lane, Lane::SvgAsset);
}

#[test]
fn a_large_static_payload_stays_inline_html() {
    // Size alone never selects the widget lane: a payload with no script or
    // style has no behavior to sandbox, whatever its byte count.
    let body = "x".repeat(20 * 1024);
    let pasting = normalize_html(&format!("<details><summary>Big</summary>{body}</details>"));

    assert_eq!(pasting.lane, Lane::InlineHtml);
    assert!(pasting.artifact.is_none());
}

#[test]
fn a_dead_gemini_card_is_text_not_a_widget() {
    // Measured shape: the chart card copied as an empty `<response-element>`
    // shell. It used to become a widget file that rendered nothing.
    let pasting = normalize_html(
        "<p>Prose before the card, comfortably long enough to stay.</p>\
         <response-element><div class=\"attachment-container\">\
         <single-image></single-image></div></response-element>\
         <p>Prose after the card, comfortably long enough to stay.</p>",
    );

    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(pasting.islands.is_empty());
    assert!(pasting.artifact.is_none());
    assert!(pasting.markdown.contains("Prose before"));
}

#[test]
fn an_untagged_fence_from_a_render_is_labelled_mermaid() {
    // Gemini copies the rendered block, so the diagram source arrives with no
    // `language-mermaid` class; the opener is the only evidence left.
    let pasting = normalize_html(
        "<p>Architecture:</p>\
         <pre><code>flowchart LR\n    A[Clipboard Paste Event] --&gt; B{Inspect MIME Types}\n</code></pre>\
         <p>Trailing prose that keeps the paste Markdown.</p>",
    );

    assert_eq!(pasting.lane, Lane::Markdown);
    assert!(
        pasting.markdown.contains("```mermaid"),
        "{}",
        pasting.markdown
    );
    assert!(pasting.markdown.contains("flowchart LR"));
}

#[test]
fn math_state_survives_an_inline_element() {
    // `in_math` must travel across siblings: `\alpha` sits in the text node after
    // the <b>, and a reset there would double-escape it.
    let pasting = normalize_html("<p>\\(x = <b>y</b> + \\alpha\\)</p>");

    assert!(
        pasting.markdown.contains("$x = **y** + \\alpha$"),
        "{}",
        pasting.markdown
    );
    assert!(
        !pasting.markdown.contains("\\\\alpha"),
        "{}",
        pasting.markdown
    );
}

#[test]
fn the_asset_lanes_hand_back_the_document_to_write() {
    let svg = normalize_html("<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"1\"/></svg>");
    assert_eq!(svg.artifact.as_ref().map(|a| a.extension), Some("svg"));
    assert!(svg.artifact.unwrap().content.contains("<svg"));

    let widget = normalize_html("<div id=\"root\"></div><script>render()</script>");
    assert_eq!(widget.artifact.as_ref().map(|a| a.extension), Some("html"));
    assert!(widget.artifact.unwrap().content.contains("<script>"));
}
