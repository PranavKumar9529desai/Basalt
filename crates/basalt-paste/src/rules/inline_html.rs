//! Inline HTML that Markdown can express, restored as Markdown.
//!
//! htmd walks `<del>`, `<s>`, `<mark>` and `<kbd>` as unknown elements: their
//! tags disappear and the content survives as bare text, so a pasted answer
//! loses strikethrough and highlight (`~~`, `==`) with no trace. `<kbd>` has no
//! Markdown spelling; an inline code span is the honest, inert substitute
//! (and matches how the plain flavour renders key names).
//!
//! `<img>` is here for the same reason htmd needs help: vendor cards lazy-load,
//! so the URL lives in `data-src`/`srcset` and the default handler emits
//! nothing, leaving a downloaded asset with no Markdown target to rewrite.

use htmd::element_handler::{HandlerResult, Handlers};
use htmd::Element;

pub(crate) fn handler(
    handlers: &dyn Handlers,
    element: Element,
) -> Option<HandlerResult> {
    let Some(tag) = element_tag(&element) else {
        return handlers.fallback(element);
    };
    let tag = tag.to_ascii_lowercase();
    // A void element: no children to walk, and the URL is the whole content.
    if tag == "img" {
        let Some(url) = image_url(&element) else {
            return handlers.fallback(element);
        };
        let alt = attr(&element, "alt").unwrap_or_default();
        let title = attr(&element, "title")
            .map(|title| format!(" \"{title}\""))
            .unwrap_or_default();
        return Some(HandlerResult {
            content: format!("![{alt}]({url}{title})"),
            markdown_translated: true,
        });
    }
    let inner = handlers.walk_children(element.node).content;
    if inner.trim().is_empty() {
        return handlers.fallback(element);
    }
    let content = match tag.as_str() {
        "del" | "s" | "strike" => format!("~~{inner}~~"),
        "mark" => format!("=={inner}=="),
        "kbd" => code_span(inner.trim()),
        _ => return handlers.fallback(element),
    };
    Some(HandlerResult {
        content,
        markdown_translated: true,
    })
}

fn attr(element: &Element, name: &str) -> Option<String> {
    let markup5ever_rcdom::NodeData::Element { attrs, .. } = &element.node.data else {
        return None;
    };
    attrs
        .borrow()
        .iter()
        .find(|attr| attr.name.local.as_ref() == name)
        .map(|attr| attr.value.to_string())
        .filter(|value| !value.is_empty())
}

/// `src`, else the lazily stored `data-src`, else the first `srcset` candidate.
fn image_url(element: &Element) -> Option<String> {
    attr(element, "src")
        .or_else(|| attr(element, "data-src"))
        .or_else(|| {
            attr(element, "srcset").and_then(|set| {
                set.split(',')
                    .next()
                    .map(str::trim)
                    .and_then(|candidate| candidate.split_whitespace().next())
                    .filter(|url| !url.is_empty())
                    .map(str::to_string)
            })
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

/// A backtick span that contains `text` whatever backticks it holds.
fn code_span(text: &str) -> String {
    let mut longest = 0;
    let mut run = 0;
    for ch in text.chars() {
        if ch == '`' {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
    }
    let fence = "`".repeat(longest + 1);
    let pad = if text.starts_with('`') || text.ends_with('`') || text.starts_with(' ') || text.ends_with(' ') {
        " "
    } else {
        ""
    };
    format!("{fence}{pad}{text}{pad}{fence}")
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
    fn strikethrough_and_highlight_are_restored() {
        let markdown = convert("<p><s>old</s> and <del>gone</del> and <mark>hot</mark></p>");
        assert_eq!(markdown, "~~old~~ and ~~gone~~ and ==hot==");
    }

    #[test]
    fn kbd_becomes_an_inline_code_span() {
        let markdown = convert("<p>Press <kbd>Ctrl</kbd>+<kbd>C</kbd></p>");
        assert_eq!(markdown, "Press `Ctrl`+`C`");
    }

    #[test]
    fn a_lazy_image_keeps_its_url() {
        let markdown = convert(
            "<p><img data-src=\"https://images.openai.com/x.png\" alt=\"shot\"></p>",
        );
        assert_eq!(markdown, "![shot](https://images.openai.com/x.png)");
    }

    #[test]
    fn an_empty_mark_is_not_an_emphasis_pair() {
        let markdown = convert("<p>a<del></del>b</p>");
        assert_eq!(markdown, "ab");
    }
}
