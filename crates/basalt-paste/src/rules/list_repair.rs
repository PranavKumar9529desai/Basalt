//! Rule 3 — list repair.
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
    let lines: Vec<&str> = markdown.split('\n').collect();
    let fenced = fenced_lines(&lines);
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
                && indent_of(lines[next]) > indent_of(line);
            index = if nested { next } else { index + 1 };
        } else {
            if fenced[index] {
                out.push_str(line);
            } else {
                out.push_str(&close_task_marker(line));
            }
            index += 1;
        }
        if index < lines.len() {
            out.push('\n');
        }
    }
    out
}

/// Which lines are inside a fence (including the fence lines themselves), so
/// the rule never rewrites code.
fn fenced_lines(lines: &[&str]) -> Vec<bool> {
    let mut flags = Vec::with_capacity(lines.len());
    let mut fence: Option<&str> = None;
    for line in lines {
        let trimmed = line.trim_start();
        let marker = if trimmed.starts_with("```") {
            Some("```")
        } else if trimmed.starts_with("~~~") {
            Some("~~~")
        } else {
            None
        };
        match (fence, marker) {
            (None, Some(start)) => {
                fence = Some(start);
                flags.push(true);
            }
            (Some(open), Some(close)) if open == close => {
                fence = None;
                flags.push(true);
            }
            (Some(_), _) => flags.push(true),
            (None, None) => flags.push(false),
        }
    }
    flags
}

/// `-`, `*`, `+`, or `1.`/`1)` followed by whitespace.
fn is_list_item(line: &str) -> bool {
    let mut rest = line.trim_start();
    if let Some(after) = rest
        .strip_prefix("- ")
        .or_else(|| rest.strip_prefix("* "))
        .or_else(|| rest.strip_prefix("+ "))
    {
        return !after.trim().is_empty();
    }
    rest = rest.trim_start_matches(|c: char| c.is_ascii_digit());
    if let Some(after) = rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") ")) {
        return !after.trim().is_empty();
    }
    false
}

fn indent_of(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

/// `<marker><padding>[ ]` → `<marker> [ ]`, so the task scanner sees one space.
fn close_task_marker(line: &str) -> String {
    let bytes = line.as_bytes();
    let indent = indent_of(line);
    if indent >= bytes.len() {
        return line.to_string();
    }
    let body = &line[indent..];
    let marker_len = if body.starts_with("- ")
        || body.starts_with("* ")
        || body.starts_with("+ ")
    {
        1
    } else {
        let digits = body
            .bytes()
            .take_while(u8::is_ascii_digit)
            .count();
        if digits == 0
            || !matches!(body.as_bytes().get(digits), Some(b'.') | Some(b')'))
        {
            return line.to_string();
        }
        digits + 1
    };
    let after_marker = &body[marker_len..];
    if !after_marker.starts_with(char::is_whitespace) {
        return line.to_string();
    }
    let rest = after_marker.trim_start();
    let mut chars = rest.chars();
    let task = matches!(
        (chars.next(), chars.next()),
        (Some('['), Some(' ' | 'x' | 'X'))
    ) && matches!(chars.next(), Some(']'));
    if !task {
        return line.to_string();
    }
    let description = chars.as_str().trim_start();
    let mut out = String::with_capacity(line.len());
    out.push_str(&line[..indent]);
    out.push_str(&body[..marker_len]);
    out.push(' ');
    out.push_str(&rest[..3]);
    if !description.is_empty() {
        out.push(' ');
        out.push_str(description);
    }
    out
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
    fn apply_is_idempotent() {
        let once = apply("-   Parent\n\n    -   Child\n-   [x] done\n");
        assert_eq!(apply(&once), once);
    }
}
