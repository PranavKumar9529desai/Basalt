//! Rule: citation markers, unwrapped on the parsed tree.
//!
//! Search products wrap citation markers in `<sup>[1]</sup>`. Left alone the tag
//! forces the inline-HTML lane (Markdown has no superscript), so a plain
//! paragraph with two citations becomes a raw HTML block — unsearchable and
//! awkward to edit. The marker carries the meaning; the tag does not.
//!
//! Only a superscript whose entire text is a bracketed number is unwrapped:
//! `x<sup>2</sup>` keeps its tag, because dropping it would change the maths.

use std::cell::RefCell;
use std::rc::Rc;

use markup5ever_rcdom::{Node, NodeData};

/// Replace every `<sup>[n]</sup>` under `node` with the plain text `[n]`.
pub(crate) fn rewrite_tree(node: &Rc<Node>) {
    let children: Vec<Rc<Node>> = node.children.borrow().clone();

    let replacements: Vec<(usize, String)> = children
        .iter()
        .enumerate()
        .filter_map(|(index, child)| citation_marker(child).map(|marker| (index, marker)))
        .collect();

    if !replacements.is_empty() {
        let mut kids = node.children.borrow_mut();
        // Walk backwards so earlier indices stay valid while replacing.
        for (index, marker) in replacements.into_iter().rev() {
            kids.remove(index);
            kids.insert(
                index,
                Node::new(NodeData::Text {
                    contents: RefCell::new(marker.into()),
                }),
            );
        }
    }

    for child in node.children.borrow().clone() {
        if !is_text(&child) {
            rewrite_tree(&child);
        }
    }
}

fn is_text(node: &Rc<Node>) -> bool {
    matches!(node.data, NodeData::Text { .. })
}

/// `[n]` when `node` is `<sup>` wrapping nothing but a bracketed number.
fn citation_marker(node: &Rc<Node>) -> Option<String> {
    let NodeData::Element { name, .. } = &node.data else {
        return None;
    };
    if !name.local.as_ref().eq_ignore_ascii_case("sup") {
        return None;
    }
    if is_citation_text(&text_of(node)) {
        Some(text_of(node).trim().to_string())
    } else {
        None
    }
}

/// True for `[1]`, `[12]`, `[ 3 ]` and runs like `[2][3]` — the shapes a citation
/// marker takes. A superscript holding a real formula (`2`, `n+1`) is not one.
fn is_citation_text(text: &str) -> bool {
    let mut rest = text.trim();
    let mut markers = 0usize;

    while let Some(after_open) = rest.strip_prefix('[') {
        let Some(close) = after_open.find(']') else {
            return false;
        };
        let inner = after_open[..close].trim();
        if inner.is_empty() || inner.len() > 3 || !inner.bytes().all(|b| b.is_ascii_digit()) {
            return false;
        }
        markers += 1;
        rest = &after_open[close + 1..];
    }

    markers > 0 && rest.trim().is_empty()
}

fn text_of(node: &Rc<Node>) -> String {
    match &node.data {
        NodeData::Text { contents } => contents.borrow().to_string(),
        _ => node.children.borrow().iter().map(text_of).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::is_citation_text;

    #[test]
    fn bracketed_numbers_are_citation_markers() {
        assert!(is_citation_text("[1]"));
        assert!(is_citation_text("[123]"));
        assert!(is_citation_text("  [3] "));
        assert!(is_citation_text("[2][3]"));
        assert!(is_citation_text("[1][2][3]"));
    }

    #[test]
    fn other_superscripts_are_not_citation_markers() {
        assert!(!is_citation_text("2"));
        assert!(!is_citation_text("n+1"));
        assert!(!is_citation_text("[a]"));
        assert!(!is_citation_text("[1234]"));
        assert!(!is_citation_text("[]"));
        assert!(!is_citation_text("[2] and [3]"));
    }
}
