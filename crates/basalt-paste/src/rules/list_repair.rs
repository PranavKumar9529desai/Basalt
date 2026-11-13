//! Rule 4 — list repair.
//!
//! Two vendor shapes lose information on the way to Basalt Markdown:
//!
//! 1. Task lists. GitHub and Claude wrap the state in
//!    `<input type="checkbox" checked>`, which htmd drops — a pasted to-do
//!    list arrives as plain bullets and the checked state is gone. The HTML
//!    stage turns the input into `[x]`/`[ ]`; the Markdown stage then closes
//!    the list-item marker to one space, because Basalt's task scanner
//!    (`basalt_parser::task_scan`) only recognises `- [x]` exactly.
//! 2. Tight lists. AI chat markup nests `<ul>` inside `<li><p>…</p>`, and htmd
//!    separates the nested list from its parent item with a blank line, turning
//!    a tight list loose. The blank line is removed only when the next content
//!    line is a deeper list item; a genuine multi-paragraph item keeps its
//!    blank line.
//!
//! Both transforms are line-local, deterministic and idempotent.

use htmd::element_handler::{HandlerResult, Handlers};
use htmd::{Element, Node};
use markup5ever_rcdom::NodeData;

/// HTML stage: `<input type="checkbox">` inside a list item becomes the task
/// marker. Any other `input` (or one outside a list) defers to htmd, which
/// drops it as before.
pub(crate) fn checkbox_handler(
    handlers: &dyn Handlers,
    element: Element,
) -> Option<HandlerResult> {
    let Some(checked) = checkbox_state(&element) else {
        return handlers.fallback(element);
    };
    if !inside_list_item(element.node) {
        return handlers.fallback(element);
    }
    Some(HandlerResult {
        content: if checked { "[x] " } else { "[ ] " }.to_string(),
        markdown_translated: true,
    })
}

/// `Some(checked)` for a checkbox input, `None` for every other element.
fn checkbox_state(element: &Element) -> Option<bool> {
    let mut kind = None;
    let mut checked = false;
    for attr in element.attrs {
        match attr.name.local.as_ref() {
            "type" if attr.value.eq_ignore_ascii_case("checkbox") => {
                kind = Some(());
            }
            "checked" => checked = true,
            _ => {}
        }
    }
    kind.map(|()| checked)
}

fn inside_list_item(node: &Node) -> bool {
    let mut current = parent_of(node);
    while let Some(parent) = current {
        if let NodeData::Element { name, .. } = &parent.data {
            if name.local.as_ref() == "li" {
                return true;
            }
            // A list item nested in a table cell or paragraph is still the
            // nearest structural owner; stop only at the document wrapper.
            if name.local.as_ref() == "body" || name.local.as_ref() == "html" {
                return false;
            }
        }
        current = parent_of(&parent);
    }
    false
}

/// `Node::parent` is a `Cell<Weak<Node>>`; take it, upgrade, and put it back so
/// the tree is unchanged by a read.
fn parent_of(node: &Node) -> Option<std::rc::Rc<Node>> {
    let weak = node.parent.take();
    let parent = weak.as_ref().and_then(|weak| weak.upgrade());
    node.parent.set(weak);
    parent
}

/// Markdown stage: tighten nested lists and close task markers.
pub(crate) fn apply(markdown: &str) -> String {
    let lines: Vec<&str> = markdown.split_inclusive('\n').collect();
    // The canonical fence rules live in `code_spans`; a line-by-line rule shares
    // them rather than re-deriving "is this code" (a shorter fence inside a
    // longer one must not end the block).
    let fenced = super::code_spans::fenced_line_flags(markdown);
    debug_assert_eq!(lines.len(), fenced.len());

    let mut out = String::with_capacity(markdown.len());
    let mut index = 0;
    while index < lines.len() {
        let line = lines[index];
        if !fenced[index] && is_list_item(line) {
            out.push_str(&close_task_marker(line));
            // A blank line between a list item and its deeper sub-list turns a
            // tight list loose; drop the whole blank run before the sub-list.
            let mut next = index + 1;
            while next < lines.len() && lines[next].trim().is_empty() {
                next += 1;
            }
            let nested = next > index + 1
                && next < lines.len()
                && !fenced[next]
                && is_list_item(lines[next])
                && is_sub_list_of(line, lines[next]);
            index = if nested { next } else { index + 1 };
        } else {
            // Only a list item can carry a task marker, so prose is copied
            // untouched — no per-line allocation on the paste hot path.
            out.push_str(line);
            index += 1;
        }
    }
    out
}

/// `-`, `*`, `+`, or `1.`/`1)` followed by whitespace. A prefix of `. `/`) `
/// with no digits is prose, never an ordered-list marker.
fn is_list_item(line: &str) -> bool {
    let rest = line.trim_start();
    if let Some(after) = rest
        .strip_prefix("- ")
        .or_else(|| rest.strip_prefix("* "))
        .or_else(|| rest.strip_prefix("+ "))
    {
        return !after.trim().is_empty();
    }
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    if digits == 0 {
        return false;
    }
    let after = &rest[digits..];
    after
        .strip_prefix(". ")
        .or_else(|| after.strip_prefix(") "))
        .is_some_and(|content| !content.trim().is_empty())
}

fn indent_of(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

/// Marker token width (`-`/`*`/`+` = 1; `1.` = digits + 1). `0` when the line
/// is not a list item.
fn marker_width(line: &str) -> usize {
    let body = line.trim_start();
    if body.starts_with(['-', '*', '+']) {
        return 1;
    }
    let digits = body.bytes().take_while(u8::is_ascii_digit).count();
    if digits > 0 && matches!(body.as_bytes().get(digits), Some(b'.') | Some(b')')) {
        return digits + 1;
    }
    0
}

/// Column where the item's content starts (marker + its padding, capped at 4).
fn content_column(line: &str) -> usize {
    let indent = indent_of(line);
    let body = &line[indent..];
    let width = marker_width(line);
    let padding = body[width..]
        .bytes()
        .take_while(|b| *b == b' ')
        .count()
        .min(4);
    indent + width + padding
}

/// A deeper line is a sub-list only inside the item's content range. Beyond it
/// (content column + 4) CommonMark reads an indented code block, which this
/// rule must not join to the item.
fn is_sub_list_of(parent: &str, child: &str) -> bool {
    let indent = indent_of(child);
    indent > indent_of(parent)
        && indent >= content_column(parent)
        && indent < content_column(parent) + 4
}

/// The line's text and its original ending (`\n`, `\r\n`, or none).
fn split_line_ending(line: &str) -> (&str, &str) {
    if let Some(text) = line.strip_suffix("\r\n") {
        (text, "\r\n")
    } else if let Some(text) = line.strip_suffix('\n') {
        (text, "\n")
    } else {
        (line, "")
    }
}

/// `<marker><padding>[ ]` → `<marker> [ ]`, so the task scanner sees one space.
/// The line ending is preserved verbatim: an empty task item keeps its newline.
fn close_task_marker(raw: &str) -> std::borrow::Cow<'_, str> {
    use std::borrow::Cow;

    let (line, ending) = split_line_ending(raw);
    let indent = indent_of(line);
    if indent >= line.len() {
        return Cow::Borrowed(raw);
    }
    let body = &line[indent..];
    let marker_len = if body.starts_with("- ")
        || body.starts_with("* ")
        || body.starts_with("+ ")
    {
        1
    } else {
        let digits = body.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0
            || !matches!(body.as_bytes().get(digits), Some(b'.') | Some(b')'))
        {
            return Cow::Borrowed(raw);
        }
        digits + 1
    };
    let after_marker = &body[marker_len..];
    if !after_marker.starts_with(char::is_whitespace) {
        return Cow::Borrowed(raw);
    }
    let rest = after_marker.trim_start();
    let mut chars = rest.chars();
    let task = matches!(
        (chars.next(), chars.next()),
        (Some('['), Some(' ' | 'x' | 'X'))
    ) && matches!(chars.next(), Some(']'));
    if !task {
        return Cow::Borrowed(raw);
    }
    let description = chars.as_str().trim_start();
    let mut out = String::with_capacity(raw.len());
    out.push_str(&line[..indent]);
    out.push_str(&body[..marker_len]);
    out.push(' ');
    out.push_str(&rest[..3]);
    if !description.is_empty() {
        out.push(' ');
        out.push_str(description);
    }
    out.push_str(ending);
    Cow::Owned(out)
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn nested_list_is_tightened() {
        let loose = "-   Parent\n\n    -   Child\n-   Sibling\n";
        assert_eq!(apply(loose), "-   Parent\n    -   Child\n-   Sibling\n");
    }

    #[test]
    fn multi_paragraph_item_keeps_its_blank_line() {
        let loose = "-   para one\n\n    para two\n\n-   next\n";
        assert_eq!(apply(loose), loose);
    }

    #[test]
    fn task_marker_gets_one_space() {
        assert_eq!(apply("-   [x] done\n"), "- [x] done\n");
        assert_eq!(apply("    -   [ ] todo\n"), "    - [ ] todo\n");
        assert_eq!(apply("1.  [x] numbered\n"), "1. [x] numbered\n");
    }

    #[test]
    fn fenced_code_is_untouched() {
        let source = "```\n-   [x] not a task\n\n    -   nested\n```\n";
        assert_eq!(apply(source), source);
    }

    #[test]
    fn an_empty_task_keeps_its_newline() {
        let source = "-   [ ]\n-   [ ] item 2\n";
        assert_eq!(apply(source), "- [ ]\n- [ ] item 2\n");
    }

    #[test]
    fn dot_prefixed_prose_is_not_a_sub_list() {
        let source = "-   item\n\n    . not a list\n";
        assert_eq!(apply(source), source);
        let paren = "-   item\n\n    ) not a list\n";
        assert_eq!(apply(paren), paren);
    }

    #[test]
    fn indented_code_inside_an_item_is_not_joined() {
        let source = "-   item\n\n        -   code line\n";
        assert_eq!(apply(source), source);
    }

    #[test]
    fn a_longer_fence_is_not_closed_by_a_shorter_one() {
        let source = "````\n```\n-   [x] code\n````\n";
        assert_eq!(apply(source), source);
    }

    #[test]
    fn apply_is_idempotent() {
        let once = apply("-   Parent\n\n    -   Child\n-   [x] done\n");
        assert_eq!(apply(&once), once);
    }
}
