//! Widget carving — split a paste that would become one HTML widget into
//! Markdown residue plus small, self-contained widget islands.
//!
//! A pasted chat response is mostly text, but one interactive card anywhere in
//! it currently sends the whole payload to `Lane::WidgetAsset`: the note becomes
//! a single card and the text loses search, links and editing. Carving keeps the
//! response as Markdown and detaches only the browser-only subtrees, each as its
//! own HTML document.
//!
//! Rules (v1, deliberately narrow):
//! - a seed is a control/canvas/frame/custom element (task checkboxes excluded);
//! - its owner is the wrapper chain that contains only it;
//! - the owner must be a block container, self-contained (no external loads),
//!   and under the island text budget;
//! - if the remaining text is trivial, nothing is carved — a response that is
//!   only a card stays the whole-document widget it is today.
//!
//! Each detached owner is replaced by a private sentinel text node
//! (`U+E001 index U+E001`) so the Markdown keeps the island's exact position.
//! The renderer swaps each sentinel for `![[written-file]]` after the write.

mod detect;
mod serialize;

use std::cell::RefCell;
use std::rc::{Rc, Weak};

use markup5ever_rcdom::{Handle, Node, NodeData};

/// Result of a carve pass. Empty when nothing qualified.
#[derive(Debug, Default)]
pub(crate) struct Carved {
    /// Standalone HTML documents, in document order.
    pub islands: Vec<String>,
}

/// Minimum text that must survive outside the islands. Below this the paste is
/// effectively just the widget, so the whole-document lane is the honest one.
const MIN_RESIDUE_CHARS: usize = 24;

/// Carve `root` in place. Detached owners are replaced with sentinels.
pub(crate) fn carve(root: &Handle) -> Carved {
    let mut seeds = Vec::new();
    collect_seeds(root, &mut seeds);

    let mut owners: Vec<Handle> = Vec::new();
    for seed in seeds {
        let owner = detect::owner_of(&seed);
        if !detect::is_carveable(&owner) {
            continue;
        }
        if owners.iter().any(|chosen| is_ancestor(chosen, &owner)) {
            continue;
        }
        owners.push(owner);
    }

    if owners.is_empty() {
        return Carved::default();
    }
    if text_outside(root, &owners) < MIN_RESIDUE_CHARS {
        return Carved::default();
    }

    let styles = collect_styles(root, &owners);
    let mut islands = Vec::with_capacity(owners.len());
    for (index, owner) in owners.iter().enumerate() {
        islands.push(island_document(&styles, &serialize::serialize(owner)));
        detach(owner, index);
    }
    Carved { islands }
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

fn island_document(styles: &[String], body: &str) -> String {
    let mut doc = String::with_capacity(body.len() + 96);
    doc.push_str("<!doctype html><html><head><meta charset=\"utf-8\">");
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
             <div class=\"card\"><div class=\"title\">Line chart</div><canvas></canvas></div>\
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
        let pasting = convert("<div class=\"card\"><canvas></canvas></div>");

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
             <div><canvas id=\"one\"></canvas></div>\
             <p>Middle prose between the two cards.</p>\
             <div><canvas id=\"two\"></canvas></div>\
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
    fn global_styles_travel_into_each_island() {
        let pasting = convert(
            "<style>.card{color:red}</style>\
             <p>Some prose before the card, long enough to stay.</p>\
             <div class=\"card\"><canvas></canvas></div>\
             <p>Trailing prose after the card, also long enough.</p>",
        );

        assert_eq!(pasting.islands.len(), 1);
        assert!(pasting.islands[0].content.contains(".card{color:red}"));
    }
}
