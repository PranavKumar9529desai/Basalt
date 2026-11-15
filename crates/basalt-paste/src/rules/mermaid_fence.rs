//! Tag untagged fences that hold Mermaid source.
//!
//! Chat UIs copy a diagram's source as a plain code block whose language hint
//! lives in the UI chrome, not in the HTML (`Code snippet`, no class). The fence
//! arrives untagged, so Basalt renders it as generic code instead of a diagram.
//! A fence whose first non-empty line is a Mermaid diagram header is Mermaid,
//! regardless of what the source page called it.

use super::code_spans;

/// Opening keywords that unambiguously start a Mermaid diagram.
const MERMAID_STARTS: &[&str] = &[
    "flowchart",
    "graph",
    "sequenceDiagram",
    "classDiagram",
    "stateDiagram",
    "stateDiagram-v2",
    "erDiagram",
    "journey",
    "gantt",
    "pie",
    "mindmap",
    "timeline",
    "quadrantChart",
    "xychart",
    "xychart-beta",
    "gitGraph",
    "C4Context",
    "sankey-beta",
    "block-beta",
];

fn mermaid_header(line: &str) -> bool {
    let first = line.split_whitespace().next().unwrap_or("");
    if first.eq_ignore_ascii_case("flowchart") || first.eq_ignore_ascii_case("graph") {
        // `flowchart LR`, `graph TD`: a real direction token is required.
        let direction = line.split_whitespace().nth(1).unwrap_or("");
        return matches!(
            direction.to_ascii_uppercase().as_str(),
            "TD" | "TB" | "BT" | "RL" | "LR"
        );
    }
    // The remaining directives stand alone on their own line; requiring an
    // exact match keeps prose such as "timeline of events" out.
    MERMAID_STARTS
        .iter()
        .any(|start| line.trim().eq_ignore_ascii_case(start))
}

pub(crate) fn apply(markdown: &str) -> String {
    let lines: Vec<&str> = markdown.split_inclusive('\n').collect();
    let mut out = String::with_capacity(markdown.len() + 16);
    let mut i = 0;
    while i < lines.len() {
        let Some((marker, indent, len)) = code_spans::fence_open(lines[i]) else {
            out.push_str(lines[i]);
            i += 1;
            continue;
        };
        let mut close = i + 1;
        while close < lines.len() && !code_spans::fence_closes(lines[close], marker, len) {
            close += 1;
        }
        if close >= lines.len() {
            out.push_str(lines[i]);
            i += 1;
            continue;
        }
        let info = lines[i][indent + len..].trim();
        let first_body = lines[i + 1..close]
            .iter()
            .map(|line| line.trim())
            .find(|line| !line.is_empty())
            .unwrap_or("");
        let tag = info.is_empty() && mermaid_header(first_body);

        if tag {
            let line = lines[i];
            let ending = if line.ends_with('\n') { "\n" } else { "" };
            out.push_str(&" ".repeat(indent));
            out.push_str(&(marker as char).to_string().repeat(len));
            out.push_str("mermaid");
            out.push_str(ending);
        } else {
            out.push_str(lines[i]);
        }
        for line in &lines[i + 1..=close] {
            out.push_str(line);
        }
        i = close + 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn an_untagged_flowchart_fence_becomes_mermaid() {
        let source = "Code snippet\n\n```\nflowchart LR\n    A --> B\n```\n";
        assert_eq!(
            apply(source),
            "Code snippet\n\n```mermaid\nflowchart LR\n    A --> B\n```\n"
        );
    }

    #[test]
    fn a_tagged_fence_is_untouched() {
        let source = "```rust\nfn main() {}\n```\n";
        assert_eq!(apply(source), source);
    }

    #[test]
    fn a_plain_snippet_is_untouched() {
        let source = "```\nhello world\n```\n";
        assert_eq!(apply(source), source);
    }

    #[test]
    fn tagging_is_idempotent() {
        let source = "```\nflowchart LR\n    A --> B\n```\n";
        let once = apply(source);
        assert_eq!(apply(&once), once);
    }

    #[test]
    fn a_graph_without_direction_is_not_mermaid() {
        let source = "```\ngraph theory notes\n```\n";
        assert_eq!(apply(source), source);
    }
}
