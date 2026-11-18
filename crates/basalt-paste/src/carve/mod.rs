//! Widget carving — split a paste that would become one HTML widget into
//! Markdown residue plus small, self-contained widget islands.
//!
//! A pasted chat response is mostly text, but one interactive card anywhere in
//! it currently sends the whole payload to `Lane::WidgetAsset`: the note becomes
//! a single card and the text loses search, links and editing. Carving keeps the
//! response as Markdown and detaches only the browser-only subtrees, each as its
//! own HTML document.
//!
//! Rules (deliberately narrow):
//! - a seed is a subtree that runs code — a `<script>` — or a rendered SVG
//!   diagram;
//! - its owner is the wrapper chain that contains only it;
//! - the owner must be a block container, self-contained (no external loads),
//!   and under the island text budget;
//! - if the remaining text is trivial, nothing is carved — a response that is
//!   only a card stays one whole-document widget.
//!
//! Each detached owner is replaced by a private sentinel text node
//! (`U+E001 index U+E001`) so the Markdown keeps the island's exact position.
//! The renderer swaps each sentinel for `![[written-file]]` after the write.

mod detect;
mod serialize;

use std::cell::RefCell;
use std::rc::{Rc, Weak};

use markup5ever_rcdom::{Handle, Node, NodeData};

/// One carved island: a standalone document plus the extension it is written as.
#[derive(Debug)]
pub(crate) struct Island {
    pub extension: &'static str,
    pub content: String,
}

/// Result of a carve pass. Empty when nothing qualified.
#[derive(Debug, Default)]
pub(crate) struct Carved {
    /// Islands in document order; the sentinel index is the position here.
    pub islands: Vec<Island>,
    /// Rendered SVGs removed because their Mermaid source is present.
    pub dropped: usize,
}

/// Minimum text that must survive outside the islands. Below this the paste is
/// effectively just the widget, so the whole-document lane is the honest one.
const MIN_RESIDUE_CHARS: usize = 24;

/// Carve `root` in place. Detached owners are replaced with sentinels.
pub(crate) fn carve(root: &Handle) -> Carved {
    let mut seeds = Vec::new();
    collect_seeds(root, &mut seeds);

    // A rendered diagram keeps its own SVG document; anything else becomes an
    // HTML widget document around its owner.
    // Source-first: when the payload still carries the Mermaid fence, the
    // rendered SVG is duplicate output. Drop it and let the fence render.
    let has_mermaid_source = has_mermaid_fence(root);

    let mut chosen: Vec<(Handle, &'static str)> = Vec::new();
    let mut dropped = 0usize;
    for seed in seeds {
        let (owner, extension) = if detect::is_diagram_svg(&seed) {
            (seed, "svg")
        } else {
            (detect::owner_of(&seed), "html")
        };
        if extension == "svg" && has_mermaid_source {
            detach_empty(&owner);
            dropped += 1;
            continue;
        }
        let carveable = if extension == "svg" {
            svg_is_carveable(&owner)
        } else {
            detect::is_carveable(&owner)
        };
        if !carveable {
            continue;
        }
        if chosen.iter().any(|(chosen, _)| is_ancestor(chosen, &owner)) {
            continue;
        }
        chosen.push((owner, extension));
    }

    if chosen.is_empty() {
        return Carved {
            islands: Vec::new(),
            dropped,
        };
    }
    let owners: Vec<Handle> = chosen.iter().map(|(owner, _)| Rc::clone(owner)).collect();
    // A diagram is self-sufficient content: a paste that is only a rendered
    // chart still lands as its SVG, not as a widget of the whole response.
    let has_svg = chosen.iter().any(|(_, extension)| *extension == "svg");
    if !has_svg && text_outside(root, &owners) < MIN_RESIDUE_CHARS {
        return Carved::default();
    }

    let styles = collect_styles(root, &owners);
    let mut islands = Vec::with_capacity(chosen.len());
    for (index, (owner, extension)) in chosen.iter().enumerate() {
        let content = if *extension == "svg" {
            svg_document(owner)
        } else {
            island_document(&styles, &serialize::serialize_island(owner))
        };
        islands.push(Island { extension, content });
        detach(owner, index);
    }
    Carved { islands, dropped }
}

/// True when the tree still carries a `mermaid` source fence.
fn has_mermaid_fence(node: &Node) -> bool {
    if detect::tag_of(node).as_deref() == Some("code") {
        if let NodeData::Element { attrs, .. } = &node.data {
            for attr in attrs.borrow().iter() {
                match attr.name.local.as_ref() {
                    "class"
                        if attr
                            .value
                            .split_whitespace()
                            .any(|class| class.eq_ignore_ascii_case("language-mermaid")) =>
                    {
                        return true;
                    }
                    "data-language" if attr.value.eq_ignore_ascii_case("mermaid") => {
                        return true;
                    }
                    _ => {}
                }
            }
        }
    }
    node.children
        .borrow()
        .iter()
        .any(|child| has_mermaid_fence(child))
}

/// Remove an element from its parent without leaving a sentinel.
fn detach_empty(node: &Handle) {
    let Some(parent) = parent_of(node) else {
        return;
    };
    let empty = Node::new(NodeData::Text {
        contents: RefCell::new("".into()),
    });
    empty.parent.set(Some(Rc::downgrade(&parent)));
    let mut children = parent.children.borrow_mut();
    if let Some(slot) = children.iter().position(|child| Rc::ptr_eq(child, node)) {
        children[slot] = empty;
    }
}

/// A self-contained diagram: no external `<image href>` and no script.
fn svg_is_carveable(svg: &Handle) -> bool {
    let html = serialize::serialize(svg);
    if html.contains("<script")
        || html.contains("href=\"http")
        || html.contains("xlink:href=\"http")
    {
        return false;
    }
    detect::text_chars(svg) <= 4_000
}

fn svg_document(svg: &Handle) -> String {
    let mut doc = serialize::serialize(svg);
    // A standalone file needs its namespace; html5ever tracks it on the
    // element but does not always materialise the attribute.
    if !doc.starts_with("<svg") {
        return doc;
    }
    if !doc.contains("xmlns=") {
        doc.insert_str(4, " xmlns=\"http://www.w3.org/2000/svg\"");
    }
    doc
}

fn collect_seeds(node: &Handle, out: &mut Vec<Handle>) {
    if detect::is_seed(node) {
        out.push(Rc::clone(node));
        return;
    }
    for child in node.children.borrow().iter() {
        collect_seeds(child, out);
    }
}

/// Every `<style>` block that is not inside a chosen island; vendor HTML keeps
/// its generated CSS at document level and the island needs it to look right.
fn collect_styles(root: &Node, owners: &[Handle]) -> Vec<String> {
    let mut styles = Vec::new();
    collect_styles_into(root, owners, &mut styles);
    styles
}

fn collect_styles_into(node: &Node, owners: &[Handle], out: &mut Vec<String>) {
    if detect::tag_of(node).as_deref() == Some("style") {
        let css: String = node
            .children
            .borrow()
            .iter()
            .filter_map(|child| match &child.data {
                NodeData::Text { contents } => Some(contents.borrow().to_string()),
                _ => None,
            })
            .collect();
        if !css.trim().is_empty() {
            out.push(css);
        }
        return;
    }
    for child in node.children.borrow().iter() {
        if owners.iter().any(|owner| Rc::ptr_eq(owner, child)) {
            continue;
        }
        collect_styles_into(child, owners, out);
    }
}

/// Minimal readable chrome for an island. A widget has no access to Basalt's
/// theme tokens (separate document, sandboxed), so it follows the OS scheme.
const ISLAND_BASE_CSS: &str = "\
:root{color-scheme:light dark}\
body{margin:0;padding:16px;font-family:system-ui,sans-serif;line-height:1.5;color:#1f1f1f;background:#fff}\
@media (prefers-color-scheme:dark){body{color:#e6e6e6;background:#17181a}}\
img{max-width:100%;height:auto}\
button,input,select,textarea{font:inherit}\
table{border-collapse:collapse}td,th{border:1px solid currentColor;padding:4px 8px}\
";

fn island_document(styles: &[String], body: &str) -> String {
    let mut doc =
        String::with_capacity(body.len() + 512 + styles.iter().map(|s| s.len()).sum::<usize>());
    doc.push_str("<!doctype html><html><head><meta charset=\"utf-8\"><style>");
    doc.push_str(ISLAND_BASE_CSS);
    doc.push_str("</style>");
    for css in styles {
        doc.push_str("<style>");
        doc.push_str(css);
        doc.push_str("</style>");
    }
    doc.push_str("</head><body>");
    doc.push_str(body);
    doc.push_str("</body></html>");
    doc
}

/// Replace the owner with its sentinel, keeping the parent link valid.
fn detach(owner: &Handle, index: usize) {
    let Some(parent) = parent_of(owner) else {
        return;
    };
    let sentinel = Node::new(NodeData::Text {
        contents: RefCell::new(format!("\u{E001}{index}\u{E001}").into()),
    });
    sentinel.parent.set(Some(Rc::downgrade(&parent)));
    let mut children = parent.children.borrow_mut();
    if let Some(slot) = children.iter().position(|child| Rc::ptr_eq(child, owner)) {
        children[slot] = sentinel;
    }
}

fn text_outside(node: &Handle, owners: &[Handle]) -> usize {
    if owners.iter().any(|owner| Rc::ptr_eq(owner, node)) {
        return 0;
    }
    // Generated stylesheets are not visible text (see `detect::text_chars`).
    if matches!(
        detect::tag_of(node)
            .as_deref()
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("style") | Some("script")
    ) {
        return 0;
    }
    match &node.data {
        NodeData::Text { contents } => contents.borrow().trim().chars().count(),
        _ => node
            .children
            .borrow()
            .iter()
            .map(|child| text_outside(child, owners))
            .sum(),
    }
}

pub(crate) fn parent_of(node: &Node) -> Option<Handle> {
    let weak = node.parent.take();
    let parent = weak.as_ref().and_then(Weak::upgrade);
    node.parent.set(weak);
    parent
}

fn is_ancestor(ancestor: &Handle, node: &Handle) -> bool {
    if Rc::ptr_eq(ancestor, node) {
        return true;
    }
    let mut current = parent_of(node);
    while let Some(parent) = current {
        if Rc::ptr_eq(ancestor, &parent) {
            return true;
        }
        current = parent_of(&parent);
    }
    false
}

#[cfg(test)]
mod tests {

    fn convert(html: &str) -> crate::Pasting {
        crate::normalize(&crate::PasteInput {
            html: Some(html.to_string()),
            plain: String::new(),
            source_url: None,
            options: crate::PasteOptions::default(),
        })
    }

    #[test]
    fn a_card_between_paragraphs_is_carved() {
        let pasting = convert(
            "<p>Before the chart, a real paragraph of prose.</p>\
             <div class=\"card\"><div class=\"title\">Line chart</div><canvas></canvas><script>draw()</script></div>\
             <p>After the chart, more prose that must stay.</p>",
        );

        assert_eq!(pasting.islands.len(), 1);
        assert!(pasting.islands[0].content.contains("<canvas>"));
        assert!(pasting.markdown.contains("Before the chart"));
        assert!(pasting.markdown.contains("After the chart"));
        assert!(pasting.markdown.contains('\u{E001}'));
        assert!(pasting.artifact.is_none());
        assert_eq!(pasting.lane, crate::Lane::Markdown);
    }

    #[test]
    fn a_response_that_is_only_a_card_stays_a_whole_widget() {
        let pasting = convert("<div class=\"card\"><script>draw()</script></div>");

        assert!(pasting.islands.is_empty());
        assert_eq!(pasting.lane, crate::Lane::WidgetAsset);
        assert!(pasting.artifact.is_some());
    }

    #[test]
    fn an_external_script_disqualifies_the_island() {
        let pasting = convert(
            "<p>A paragraph long enough to keep the paste as Markdown text.</p>\
             <div class=\"card\"><script src=\"https://cdn.example.com/x.js\"></script></div>",
        );

        assert!(pasting.islands.is_empty());
        assert_eq!(pasting.lane, crate::Lane::WidgetAsset);
    }

    #[test]
    fn two_cards_keep_document_order() {
        let pasting = convert(
            "<p>Intro paragraph that is comfortably long enough.</p>\
             <div><canvas id=\"one\"></canvas><script>one()</script></div>\
             <p>Middle prose between the two cards.</p>\
             <div><canvas id=\"two\"></canvas><script>two()</script></div>\
             <p>Outro paragraph that is also long enough.</p>",
        );

        assert_eq!(pasting.islands.len(), 2);
        assert!(pasting.islands[0].content.contains("one"));
        assert!(pasting.islands[1].content.contains("two"));
    }

    #[test]
    fn a_task_checkbox_is_markdown_not_an_island() {
        let pasting = convert(
            "<ul><li><input type=\"checkbox\" checked> done</li></ul>\
             <p>Plenty of surrounding prose to keep this a Markdown paste.</p>",
        );

        assert!(pasting.islands.is_empty());
        assert!(pasting.markdown.contains("- [x] done"));
    }

    #[test]
    fn a_rendered_diagram_becomes_an_svg_island() {
        let pasting = convert(
            "<p>Before the diagram, real prose that must survive.</p>\
             <div class=\"chart\"><svg role=\"img\" aria-label=\"flow\">\
             <text>Parser</text></svg></div>\
             <p>After the diagram, more prose that must survive.</p>",
        );

        assert_eq!(pasting.islands.len(), 1);
        assert_eq!(pasting.islands[0].extension, "svg");
        assert!(pasting.islands[0].content.starts_with("<svg"));
        assert!(pasting.islands[0]
            .content
            .contains("xmlns=\"http://www.w3.org/2000/svg\""));
        assert!(pasting.markdown.contains("Before the diagram"));
        assert!(pasting.markdown.contains('\u{E001}'));
    }

    #[test]
    fn a_textless_icon_svg_does_not_force_the_widget_lane() {
        let pasting = convert(
            "<p>Prose with an inline icon.</p>\
             <svg viewBox=\"0 0 1 1\"><path d=\"M0 0\"/></svg>",
        );

        assert!(pasting.islands.is_empty());
        assert_eq!(pasting.lane, crate::Lane::InlineHtml);
        assert!(pasting.artifact.is_none());
    }

    #[test]
    fn a_form_is_text_not_an_island() {
        // A control with no script is inert inside the widget sandbox
        // (`form-action 'none'`), so detaching it would produce a card that
        // looks broken. Its label is the content the note can keep.
        let pasting = convert(
            "<p>Prose before the form, long enough to stay.</p>\
             <form><label>Username</label><div><input></div>\
             <label>Email address</label><div><input></div></form>\
             <p>Prose after the form, long enough to stay.</p>",
        );

        assert!(pasting.islands.is_empty());
        assert!(pasting.artifact.is_none());
        assert_eq!(pasting.lane, crate::Lane::Markdown);
        assert!(pasting.markdown.contains("Username"));
        assert!(pasting.markdown.contains("Email address"));
    }

    #[test]
    fn a_diagram_with_a_huge_stylesheet_still_carves() {
        // The real Mermaid SVG embeds ~10 KB of generated CSS in `<style>`.
        // Counting it as text rejected the island and leaked the CSS into the
        // note; only visible labels may count.
        let css = format!(".x{{{}}}", "fill:red;".repeat(1_500));
        let pasting = convert(&format!(
            "<p>Prose before the diagram, long enough to stay.</p>\
             <div><svg><style>{css}</style><text>Parser</text><text>Editor</text></svg></div>\
             <p>Prose after the diagram, long enough to stay.</p>"
        ));

        assert_eq!(pasting.islands.len(), 1);
        assert_eq!(pasting.islands[0].extension, "svg");
        assert!(pasting.islands[0].content.contains("fill:red"));
        assert!(!pasting.markdown.contains("fill:red"));
        assert!(pasting.markdown.contains("Prose before"));
    }

    #[test]
    fn a_dead_card_beside_a_widget_stays_text() {
        let pasting = convert(
            "<p>Prose before the cards, long enough to stay.</p>\
             <div class=\"card\"><canvas></canvas><script>draw()</script></div>\
             <div class=\"card\"><single-image></single-image><span>Caption</span></div>\
             <p>Prose after the cards, long enough to stay.</p>",
        );

        assert_eq!(pasting.islands.len(), 1);
        assert!(pasting.islands[0].content.contains("<canvas>"));
        assert!(pasting.markdown.contains("Caption"));
        assert!(!pasting.islands[0].content.contains("Caption"));
    }

    #[test]
    fn an_empty_vendor_card_writes_nothing() {
        // Measured Gemini shape: a `<response-element>` shell with no text and
        // no image. It used to become a 3 KB widget that rendered nothing.
        let pasting = convert(
            "<response-element><div class=\"attachment-container\">\
             <single-image></single-image></div></response-element>\
             <p>Real prose that must survive the empty card.</p>",
        );

        assert!(pasting.islands.is_empty());
        assert!(pasting.artifact.is_none());
        assert_eq!(pasting.lane, crate::Lane::Markdown);
        assert!(pasting.markdown.contains("Real prose"));
    }

    #[test]
    fn a_card_style_dump_never_reaches_the_island() {
        // Gemini copies the rendered element's state as an inline declaration
        // block (measured: 50–374 KB per card). Those declarations reference a
        // stylesheet that never arrives, so they can only add weight.
        let pasting = convert(
            "<p>Prose before the card, long enough to stay.</p>\
             <div class=\"card\" style=\"display:block;color:rgb(31,31,31)\">\
             <canvas></canvas><script>draw()</script></div>\
             <p>Prose after the card, long enough to stay.</p>",
        );

        assert_eq!(pasting.islands.len(), 1);
        assert!(
            !pasting.islands[0].content.contains("style="),
            "{}",
            pasting.islands[0].content
        );
        assert!(pasting.islands[0].content.contains("<canvas>"));
    }

    #[test]
    fn a_mermaid_fence_wins_over_its_rendered_svg() {
        let pasting = convert(
            "<p>Intro prose, comfortably long enough to survive.</p>\
             <pre><code class=\"language-mermaid\">graph TD; A-->B;</code></pre>\
             <div><svg><text>RenderedLabel</text></svg></div>\
             <p>Outro prose, comfortably long enough to survive.</p>",
        );

        assert!(pasting.islands.is_empty());
        assert_eq!(pasting.lane, crate::Lane::Markdown);
        assert!(pasting.markdown.contains("```mermaid"));
        assert!(pasting.markdown.contains("graph TD"));
        assert!(!pasting.markdown.contains("RenderedLabel"));
    }

    #[test]
    fn global_styles_travel_into_each_island() {
        let pasting = convert(
            "<style>.card{color:red}</style>\
             <p>Some prose before the card, long enough to stay.</p>\
             <div class=\"card\"><canvas></canvas><script>draw()</script></div>\
             <p>Trailing prose after the card, also long enough.</p>",
        );

        assert_eq!(pasting.islands.len(), 1);
        assert!(pasting.islands[0].content.contains(".card{color:red}"));
        // ...and the same CSS never becomes note text.
        assert!(!pasting.markdown.contains("color:red"));
    }
}
