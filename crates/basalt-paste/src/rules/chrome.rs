//! Document chrome that must never become Markdown text.
//!
//! A vendor page carries `<style>`, `<script>`, `<title>`, `<meta>` and
//! `<link>` blocks around the message. Carving already copies the document
//! `<style>` blocks into every HTML island, so by the time the converter runs
//! these elements are either duplicated chrome or (for diagrams that never
//! became an island) a naked stylesheet with no DOM to style. Either way their
//! *content* is not note text: Turndown removes the same set, and keeping it
//! produced multi-kilobyte `#chatgpt-mermaid-…{font-family:…}` paragraphs.

use htmd::element_handler::{HandlerResult, Handlers};
use htmd::Element;

const CHROME_TAGS: &[&str] = &[
    "script", "style", "title", "meta", "link", "template", "noscript", "base",
];

pub(crate) fn handler(
    handlers: &dyn Handlers,
    element: Element,
) -> Option<HandlerResult> {
    let Some(tag) = element_tag(&element) else {
        return handlers.fallback(element);
    };
    if !CHROME_TAGS.contains(&tag.to_ascii_lowercase().as_str()) {
        return handlers.fallback(element);
    }
    Some(HandlerResult {
        content: String::new(),
        markdown_translated: true,
    })
}

fn element_tag(element: &Element) -> Option<String> {
    match &element.node.data {
        markup5ever_rcdom::NodeData::Element { name, .. } => {
            Some(name.local.as_ref().to_string())
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use crate::{normalize, PasteInput, PasteOptions};

    fn convert(html: &str) -> String {
        normalize(&PasteInput {
            html: Some(html.to_string()),
            plain: String::new(),
            source_url: None,
            options: PasteOptions::default(),
        })
        .markdown
    }

    #[test]
    fn a_document_stylesheet_is_not_markdown_text() {
        let markdown = convert(
            "<style>#x{font-family:sans-serif;fill:red}</style>\
             <p>Real prose survives.</p>",
        );
        assert_eq!(markdown, "Real prose survives.");
    }

    #[test]
    fn an_inline_script_and_title_are_dropped() {
        let markdown = convert(
            "<title>Page</title><p>Before</p>\
             <script>window.alert(1)</script><p>After</p>",
        );
        assert_eq!(markdown, "Before\n\nAfter");
    }
}
