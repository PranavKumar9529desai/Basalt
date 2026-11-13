//! Rule 3 — fence language.
//!
//! htmd recognises exactly one spelling: a `class="language-x"` attribute on
//! `<code>` or `<pre>` (`find_language_from_attrs`). Real vendor HTML also uses
//! `class="lang-x"` (highlight.js demos, some wikis) and
//! `data-language="x"` (GitHub's own clipboard payload), and both currently
//! convert to a bare fence — the language is lost because the attribute does not
//! survive into Markdown.
//!
//! This handler only covers the gap. A `class="language-x"` fences exactly as
//! before (it defers to htmd), and inline `<code>` is never touched: a language
//! only means something on a fenced block.
//!
//! Proven by `tests/rules.rs::lang_class_and_data_language_are_proven_gaps`.

use htmd::element_handler::{HandlerResult, Handlers};
use htmd::{Element, Node};
use markup5ever_rcdom::NodeData;

pub(crate) fn handler(handlers: &dyn Handlers, element: Element) -> Option<HandlerResult> {
    let Some(language) = extended_language(&element) else {
        return handlers.fallback(element);
    };
    if !parent_is_pre(element.node) {
        return handlers.fallback(element);
    }

    let inner = handlers.walk_children(element.node).content;
    let code = inner.strip_suffix('\n').unwrap_or(&inner);
    let fence = fence_for(code);

    Some(HandlerResult {
        content: format!("{fence}{language}\n{code}\n{fence}"),
        markdown_translated: true,
    })
}

/// A language htmd would miss. `None` also means "htmd already understands
/// this element", so the caller falls back to it.
fn extended_language(element: &Element) -> Option<String> {
    let mut from_class = None;
    let mut from_data = None;

    for attr in element.attrs {
        match attr.name.local.as_ref() {
            "class" => {
                for class in attr.value.split_whitespace() {
                    if class.starts_with("language-") {
                        return None;
                    }
                    if let Some(language) = class
                        .strip_prefix("lang-")
                        .filter(|language| is_language_token(language))
                    {
                        from_class = Some(language.to_string());
                    }
                }
            }
            "data-language" => {
                let language = attr.value.trim();
                if is_language_token(language) {
                    from_data = Some(language.to_string());
                }
            }
            _ => {}
        }
    }

    from_class.or(from_data)
}

fn is_language_token(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '+' | '#' | '.' | '_' | '-'))
}

fn parent_is_pre(node: &Node) -> bool {
    let parent = node.parent.take();
    let is_pre = parent
        .as_ref()
        .and_then(|parent| parent.upgrade())
        .is_some_and(|parent| matches!(&parent.data, NodeData::Element { name, .. } if name.local.as_ref() == "pre"));
    node.parent.set(parent);
    is_pre
}

/// A fence long enough to contain `code` (same rule htmd uses).
fn fence_for(code: &str) -> String {
    let mut longest = 0;
    let mut current = 0;
    for ch in code.chars() {
        if ch == '`' {
            current += 1;
            longest = longest.max(current);
        } else {
            current = 0;
        }
    }
    "`".repeat(3.max(longest + 1))
}
