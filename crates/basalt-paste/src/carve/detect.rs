//! Which subtrees are widget islands.
//!
//! A seed is something only a browser can render: a control, a canvas, a frame,
//! or a vendor custom element. A seed is *not* a task checkbox — that converts
//! to `- [x]` and belongs to Markdown.
//!
//! The owner is the seed's nearest self-contained wrapper: climb while the
//! parent has exactly one element child (the node itself) and nothing but
//! whitespace beside it. That captures React-card wrapper chains without
//! swallowing the prose around them; when the wrapper also holds prose the
//! walk stops and the seed-only subtree is rejected as uncarvable.

use markup5ever_rcdom::{Handle, Node, NodeData};

use super::serialize;

/// Tags that only a browser renders.
const SEED_TAGS: &[&str] = &[
    "button",
    "canvas",
    "iframe",
    "select",
    "textarea",
    "video",
    "audio",
];

/// Roles that make a `div`/`span` interactive.
const SEED_ROLES: &[&str] = &["button", "slider", "switch", "tab", "checkbox", "dialog"];

const BLOCK_TAGS: &[&str] = &[
    "article", "aside", "blockquote", "details", "div", "figure", "footer", "form", "header",
    "main", "nav", "ol", "section", "table", "ul",
];

/// Largest island worth writing as a widget. Above this the owner swallowed
/// content that should have stayed Markdown.
const MAX_ISLAND_TEXT: usize = 4_000;

pub(crate) fn role_of(node: &Node) -> Option<String> {
    let NodeData::Element { attrs, .. } = &node.data else {
        return None;
    };
    attrs
        .borrow()
        .iter()
        .find(|attr| attr.name.local.as_ref() == "role")
        .map(|attr| attr.value.to_string())
}

pub(crate) fn tag_of(node: &Node) -> Option<String> {
    let NodeData::Element { name, .. } = &node.data else {
        return None;
    };
    Some(name.local.as_ref().to_string())
}

/// A rendered diagram: an `<svg>` that carries text (a chart's labels or a
/// Mermaid node name). Icon SVGs are paths only and stay Markdown.
pub(crate) fn is_diagram_svg(node: &Node) -> bool {
    if !tag_of(node).is_some_and(|tag| tag.eq_ignore_ascii_case("svg")) {
        return false;
    }
    has_text(node) || has_image_semantics(node)
}

/// `role="img"`/non-empty `aria-label`: an icon grid can be textless yet is
/// still a picture, not chrome.
fn has_image_semantics(node: &Node) -> bool {
    let NodeData::Element { attrs, .. } = &node.data else {
        return false;
    };
    attrs.borrow().iter().any(|attr| {
        match attr.name.local.as_ref() {
            "role" => attr.value.eq_ignore_ascii_case("img"),
            "aria-label" | "aria-roledescription" => !attr.value.trim().is_empty(),
            _ => false,
        }
    })
}

fn has_text(node: &Node) -> bool {
    match &node.data {
        NodeData::Text { contents } => !contents.borrow().trim().is_empty(),
        _ => node.children.borrow().iter().any(|child| has_text(child)),
    }
}

/// A control/canvas/frame/custom element that Markdown cannot express.
pub(crate) fn is_seed(node: &Node) -> bool {
    let Some(tag) = tag_of(node) else {
        return false;
    };
    if tag.eq_ignore_ascii_case("svg") {
        return is_diagram_svg(node);
    }
    let tag = tag.to_ascii_lowercase();
    // A checkbox inside a list item is a task, not a widget.
    if tag == "input" {
        return input_is_interactive(node);
    }
    if SEED_TAGS.contains(&tag.as_str()) {
        return true;
    }
    if tag.contains('-') {
        return true;
    }
    role_of(node)
        .is_some_and(|role| SEED_ROLES.contains(&role.to_ascii_lowercase().as_str()))
}

fn input_is_interactive(node: &Node) -> bool {
    let NodeData::Element { attrs, .. } = &node.data else {
        return false;
    };
    let attrs = attrs.borrow();
    let kind = attrs
        .iter()
        .find(|attr| attr.name.local.as_ref() == "type")
        .map(|attr| attr.value.to_ascii_lowercase());
    !matches!(kind.as_deref(), Some("checkbox") | Some("hidden"))
}

/// Climb to the card wrapper: allowed through layout wrappers that hold no
/// prose of their own, and stopped by any prose block (paragraph, heading,
/// list, table, quote, fence) beside the node.
pub(crate) fn owner_of(seed: &Handle) -> Handle {
    let mut owner = seed.clone();
    loop {
        let Some(parent) = super::parent_of(&owner) else {
            return owner;
        };
        let Some(parent_tag) = tag_of(&parent) else {
            return owner;
        };
        if !is_layout_wrapper(&parent_tag) || holds_prose(&parent, &owner) {
            return owner;
        }
        owner = parent;
    }
}

fn is_layout_wrapper(tag: &str) -> bool {
    matches!(
        tag.to_ascii_lowercase().as_str(),
        "div" | "span" | "section" | "figure" | "article" | "header" | "footer" | "aside" | "form"
    )
}

/// True when the parent carries content that must stay Markdown: direct text
/// or a prose block beside `owner`.
fn holds_prose(parent: &Node, owner: &Handle) -> bool {
    for child in parent.children.borrow().iter() {
        if std::rc::Rc::ptr_eq(child, owner) {
            continue;
        }
        match &child.data {
            // A short text run beside a control ("Username", "Accept") is its
            // label and travels with the island; a paragraph-length run is
            // prose and stops the climb.
            NodeData::Text { contents } if contents.borrow().trim().chars().count() > 80 => {
                return true;
            }
            NodeData::Element { .. } if subtree_has_prose(child) => return true,
            _ => {}
        }
    }
    false
}

fn subtree_has_prose(node: &Node) -> bool {
    if let Some(tag) = tag_of(node) {
        if matches!(
            tag.to_ascii_lowercase().as_str(),
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "table" | "ul" | "ol" | "blockquote"
                | "pre"
        ) {
            return true;
        }
    }
    node.children
        .borrow()
        .iter()
        .any(|child| subtree_has_prose(child))
}

/// A carveable island: a block container that stands on its own.
pub(crate) fn is_carveable(owner: &Handle) -> bool {
    let Some(tag) = tag_of(owner) else {
        return false;
    };
    if !BLOCK_TAGS.contains(&tag.to_ascii_lowercase().as_str()) {
        return false;
    }
    let html = serialize::serialize(owner);
    // External loads cannot resolve inside a `widget://` document (no network).
    if html.contains("<script") && html.contains("src=") {
        return false;
    }
    if html.contains("<link") || html.contains("<iframe") {
        return false;
    }
    text_chars(owner) <= MAX_ISLAND_TEXT
}

/// Visible text length of a subtree (for the residue/island budget).
///
/// `<style>`/`<script>` text is not visible content: a rendered Mermaid SVG
/// carries a multi-kilobyte generated stylesheet, and counting it made every
/// diagram "too large to carve", so its CSS and labels were flattened into the
/// note instead of becoming an SVG island.
pub(crate) fn text_chars(node: &Node) -> usize {
    if matches!(
        tag_of(node).as_deref().map(str::to_ascii_lowercase).as_deref(),
        Some("style") | Some("script")
    ) {
        return 0;
    }
    match &node.data {
        NodeData::Text { contents } => contents.borrow().trim().chars().count(),
        NodeData::Element { .. } | NodeData::Document => node
            .children
            .borrow()
            .iter()
            .map(|child| text_chars(child))
            .sum(),
        _ => 0,
    }
}
