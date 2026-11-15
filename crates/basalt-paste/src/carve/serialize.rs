//! Serialize one detached subtree back to HTML.
//!
//! A carved island is written to the vault as its own document, so it needs
//! valid HTML rather than the converter's Markdown. `html5ever`'s serializer
//! would be the obvious reuse, but the DOM type here is `markup5ever_rcdom`'s
//! and serializing it needs another direct dependency; this writer is the
//! smaller surface (no namespaces, no doctype, no SVG attribute casing beyond
//! what the tree already holds).

use markup5ever_rcdom::NodeData;
use markup5ever_rcdom::{Handle, Node};

/// Serialize an element subtree. Document/doctype wrappers are skipped; the
/// caller decides the surrounding `<html><head><body>` shell.
pub(super) fn serialize(node: &Handle) -> String {
    serialize_with(node, false)
}

/// Serialize an HTML island: the same writer, minus `style` attributes.
///
/// A vendor copies the element's computed state into `style="…"` — measured as
/// a 50–374 KB declaration dump per card. Those declarations reference the
/// vendor's own stylesheet, which never arrives with the clipboard, so inside
/// the island they resolve nothing and only add weight. The stylesheet that
/// *does* arrive travels separately, as document `<style>` blocks.
///
/// SVG islands keep their attributes: a rendered diagram's geometry is carried
/// by `style`/`transform` on its own nodes.
pub(super) fn serialize_island(node: &Handle) -> String {
    serialize_with(node, true)
}

fn serialize_with(node: &Handle, strip_styles: bool) -> String {
    let mut out = String::new();
    write_node(node, &mut out, strip_styles);
    out
}

fn write_node(node: &Node, out: &mut String, strip_styles: bool) {
    match &node.data {
        NodeData::Document => write_children(node, out, false, strip_styles),
        NodeData::Doctype { .. } => {}
        NodeData::Comment { contents } => {
            out.push_str("<!--");
            out.push_str(contents);
            out.push_str("-->");
        }
        NodeData::Text { contents } => out.push_str(&escape_text(&contents.borrow())),
        NodeData::ProcessingInstruction { .. } => {}
        NodeData::Element { name, attrs, .. } => {
            let tag = name.local.as_ref();
            out.push('<');
            out.push_str(tag);
            for attr in attrs.borrow().iter() {
                let name = attr.name.local.as_ref();
                // Angular's scoping markers are serialization artefacts.
                if name.starts_with("_ng") || name == "ng-version" {
                    continue;
                }
                if strip_styles && name.eq_ignore_ascii_case("style") {
                    continue;
                }
                out.push(' ');
                out.push_str(name);
                out.push_str("=\"");
                out.push_str(&escape_attr(&attr.value));
                out.push('"');
            }
            out.push('>');
            if is_void(tag) {
                return;
            }
            write_children(node, out, is_raw_text(tag), strip_styles);
            out.push_str("</");
            out.push_str(tag);
            out.push('>');
        }
    }
}

fn write_children(node: &Node, out: &mut String, raw_text: bool, strip_styles: bool) {
    for child in node.children.borrow().iter() {
        if raw_text {
            if let NodeData::Text { contents } = &child.data {
                out.push_str(&contents.borrow());
                continue;
            }
        }
        write_node(child, out, strip_styles);
    }
}

/// Text that must never be entity-escaped (`<` inside JS/CSS is valid).
fn is_raw_text(tag: &str) -> bool {
    matches!(
        tag.to_ascii_lowercase().as_str(),
        "script" | "style" | "xmp" | "iframe" | "noembed" | "noframes" | "plaintext"
    )
}

fn is_void(tag: &str) -> bool {
    matches!(
        tag.to_ascii_lowercase().as_str(),
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

fn escape_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(ch),
        }
    }
    out
}

fn escape_attr(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '"' => out.push_str("&quot;"),
            '<' => out.push_str("&lt;"),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use markup5ever_rcdom::NodeData;

    fn element(tag: &str, children: Vec<Handle>) -> Handle {
        let name = markup5ever::QualName::new(
            None,
            markup5ever::ns!(html),
            markup5ever::LocalName::from(tag),
        );
        let node = Node::new(NodeData::Element {
            name,
            attrs: Default::default(),
            template_contents: Default::default(),
            mathml_annotation_xml_integration_point: false,
        });
        for child in children {
            child.parent.set(Some(std::rc::Rc::downgrade(&node)));
            node.children.borrow_mut().push(child);
        }
        node
    }

    fn text(value: &str) -> Handle {
        Node::new(NodeData::Text {
            contents: std::cell::RefCell::new(value.into()),
        })
    }

    #[test]
    fn writes_elements_and_escapes_text() {
        let node = element("div", vec![text("a < b & c")]);
        assert_eq!(serialize(&node), "<div>a &lt; b &amp; c</div>");
    }

    #[test]
    fn void_elements_have_no_close_tag() {
        let node = element("div", vec![element("br", vec![])]);
        assert_eq!(serialize(&node), "<div><br></div>");
    }

    #[test]
    fn an_island_drops_styles_but_the_base_serializer_keeps_them() {
        let node = element("div", vec![text("x")]);
        if let NodeData::Element { attrs, .. } = &node.data {
            attrs.borrow_mut().push(markup5ever::Attribute {
                name: markup5ever::QualName::new(
                    None,
                    markup5ever::ns!(),
                    markup5ever::LocalName::from("style"),
                ),
                value: "animation:auto;appearance:none;".into(),
            });
        }
        assert!(serialize(&node).contains("style=\"animation:auto"));
        assert!(!serialize_island(&node).contains("style="));
    }

    #[test]
    fn script_text_is_not_escaped() {
        let node = element("script", vec![text("if (a < b && c) {}")]);
        assert_eq!(serialize(&node), "<script>if (a < b && c) {}</script>");
    }
}
