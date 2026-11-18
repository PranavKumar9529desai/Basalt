//! Rule 2 — table policy.
//!
//! GFM expresses a table as one line per row: a cell cannot span columns or
//! rows, cannot hold more than one block, and cannot hold a line break. htmd
//! flattens all three silently. This handler keeps the padded GFM output for
//! tables GFM can express and emits every other table as a raw HTML block,
//! which CommonMark (and therefore the renderer) accepts verbatim.
//!
//! The HTML is raw on purpose. ADR-019 keeps DOMPurify at the render sink as
//! the only sanitizer, so this module has no allow-list and no scrubbing: an
//! `<img onerror>` inside a pasted table survives conversion as inert text in
//! the note and is neutralised when the preview renders it.
//!
//! One attribute is dropped: `style`. Clipboard HTML carries computed styles
//! measured off the source page, which are pure noise in a note and can be
//! kilobytes per cell.

use htmd::element_handler::{HandlerResult, Handlers};
use htmd::{Element, Node};
use markup5ever_rcdom::NodeData;

/// Elements that cannot be flattened into one GFM cell line: blocks, plus `br`
/// (a cell line break has no GFM spelling).
const CELL_BREAKERS: &[&str] = &[
    "address",
    "article",
    "aside",
    "blockquote",
    "br",
    "details",
    "dialog",
    "div",
    "dl",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "ul",
];

/// Elements written without a closing tag.
const VOID_ELEMENTS: &[&str] = &[
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
    "track", "wbr",
];

pub(crate) fn handler(handlers: &dyn Handlers, element: Element) -> Option<HandlerResult> {
    if !needs_raw_html(element.node, false) {
        return handlers.fallback(element);
    }

    let mut html = String::new();
    write_node(element.node, &mut html);

    Some(HandlerResult {
        content: format!("\n\n{html}\n\n"),
        markdown_translated: false,
    })
}

/// True when the table (or one of its cells) uses structure GFM cannot carry.
fn needs_raw_html(node: &Node, in_cell: bool) -> bool {
    for child in node.children.borrow().iter() {
        let NodeData::Element { name, attrs, .. } = &child.data else {
            continue;
        };
        let tag = name.local.as_ref();

        if tag == "td" || tag == "th" {
            let spans = attrs
                .borrow()
                .iter()
                .any(|attr| matches!(attr.name.local.as_ref(), "colspan" | "rowspan"));
            if spans || needs_raw_html(child, true) {
                return true;
            }
            continue;
        }

        if in_cell && CELL_BREAKERS.contains(&tag) {
            return true;
        }
        if needs_raw_html(child, in_cell) {
            return true;
        }
    }

    false
}

fn write_node(node: &Node, out: &mut String) {
    match &node.data {
        NodeData::Text { contents } => escape_text(&contents.borrow(), out),
        NodeData::Element { name, attrs, .. } => {
            let tag = name.local.as_ref();
            out.push('<');
            out.push_str(tag);
            for attr in attrs.borrow().iter() {
                let name = attr.name.local.as_ref();
                if name == "style" {
                    continue;
                }
                out.push(' ');
                out.push_str(name);
                out.push_str("=\"");
                escape_attr(&attr.value, out);
                out.push('"');
            }
            out.push('>');

            if VOID_ELEMENTS.contains(&tag) {
                return;
            }
            for child in node.children.borrow().iter() {
                write_node(child, out);
            }
            out.push_str("</");
            out.push_str(tag);
            out.push('>');
        }
        // Comments, doctypes and processing instructions are clipboard noise.
        _ => {}
    }
}

fn escape_text(text: &str, out: &mut String) {
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(ch),
        }
    }
}

fn escape_attr(value: &str, out: &mut String) {
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::markdown;

    fn convert(html: &str) -> String {
        markdown::converter(crate::PasteOptions::default())
            .convert(html)
            .expect("html parses")
    }

    #[test]
    fn a_simple_table_stays_gfm() {
        let html = "<table><tr><th>Name</th><th>Qty</th></tr>\
                    <tr><td>Apple</td><td>3</td></tr></table>";

        assert_eq!(
            convert(html),
            "| Name  | Qty |\n| ----- | --- |\n| Apple | 3   |"
        );
    }

    #[test]
    fn colspan_forces_a_raw_html_block() {
        let html = "<table><tr><th>A</th></tr>\
                    <tr><td colspan=\"2\">wide</td></tr></table>";
        let markdown = convert(html);

        assert!(markdown.starts_with("<table>"), "{markdown}");
        assert!(markdown.contains("colspan=\"2\""), "{markdown}");
        assert!(!markdown.contains('|'), "{markdown}");
    }

    #[test]
    fn nested_blocks_force_a_raw_html_block() {
        let html = "<table><tr><td><p>one</p><p>two</p></td></tr></table>";
        let markdown = convert(html);

        assert!(markdown.starts_with("<table>"), "{markdown}");
        assert!(markdown.contains("<p>one</p>"), "{markdown}");
    }

    #[test]
    fn computed_styles_are_dropped_from_raw_html() {
        let html = "<table><tr><td colspan=\"2\" style=\"--tw-border: 1px\">x</td></tr></table>";
        let markdown = convert(html);

        assert!(!markdown.contains("style"), "{markdown}");
        assert!(!markdown.contains("--tw-"), "{markdown}");
    }

    #[test]
    fn raw_html_escaping_keeps_markup_as_text() {
        let html = "<table><tr><td colspan=\"2\">a &lt; b &amp; c</td></tr></table>";

        assert!(convert(html).contains("a &lt; b &amp; c"));
    }
}
