//! Unwrap a fenced block whose whole body is one `mermaid` fence.
//!
//! Models sometimes answer with a mermaid fence wrapped in a longer fence
//! (```` ```mermaid … ``` ````) so the block is displayed literally. Copied
//! through the clipboard that becomes a code block inside a code block: the
//! note shows the inner ```mermaid line as text and nothing renders. The outer
//! fence adds no information — it only quotes the inner one — so replacing it
//! with its body restores the diagram and keeps the exact source.


/// A line that is a fence delimiter: up to 3 spaces, then 3+ of ` or ~.
struct Fence {
    ch: u8,
    len: usize,
}

fn fence(line: &str) -> Option<Fence> {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < 3 && bytes.get(i) == Some(&b' ') {
        i += 1;
    }
    let ch = *bytes.get(i)?;
    if ch != b'`' && ch != b'~' {
        return None;
    }
    let len = bytes[i..].iter().take_while(|b| **b == ch).count();
    (len >= 3).then_some(Fence { ch, len })
}

fn closes(line: &str, open: &Fence) -> bool {
    let Some(close) = fence(line) else {
        return false;
    };
    close.ch == open.ch && close.len >= open.len && line.trim_start_matches(['`', '~', ' ']).trim().is_empty()
}

pub(crate) fn apply(markdown: &str) -> String {
    let lines: Vec<&str> = markdown.split_inclusive('\n').collect();
    let mut out = String::with_capacity(markdown.len());
    let mut index = 0;
    while index < lines.len() {
        let Some(open) = fence(lines[index]) else {
            out.push_str(lines[index]);
            index += 1;
            continue;
        };
        let mut close = index + 1;
        while close < lines.len() && !closes(lines[close], &open) {
            close += 1;
        }
        if close >= lines.len() {
            out.push_str(lines[index]);
            index += 1;
            continue;
        }
        let body = lines[index + 1..close].concat();
        if let Some(inner) = single_mermaid_fence(&body) {
            out.push_str(&inner);
        } else {
            for line in &lines[index..=close] {
                out.push_str(line);
            }
        }
        index = close + 1;
    }
    out
}

/// The body itself, when it is exactly one `mermaid` fence and nothing else.
fn single_mermaid_fence(body: &str) -> Option<String> {
    let trimmed = body.trim();
    let open_end = trimmed.find('\n')?;
    let opening = trimmed[..open_end].trim();
    if !opening.starts_with("```") || !opening.ends_with("mermaid") {
        return None;
    }
    let label = opening.trim_start_matches(['`', '~']).trim();
    if !label.eq_ignore_ascii_case("mermaid") {
        return None;
    }
    // The closing fence must be the last non-empty line and no other fence may
    // close the body early.
    let rest = trimmed[open_end + 1..].trim_end();
    let last_line_start = rest.rfind('\n').map(|at| at + 1).unwrap_or(0);
    let last = rest[last_line_start..].trim();
    if !last.starts_with("```") || !last.chars().all(|ch| ch == '`' || ch == '~' || ch == ' ') {
        return None;
    }
    if rest[..last_line_start].contains("```") {
        return None;
    }
    Some(format!("{trimmed}\n"))
}

#[cfg(test)]
mod tests {
    use super::apply;

    const SAMPLE: &str = "````\n```mermaid\n\nflowchart TD\n    A --> B\n\n```\n````\n";

    #[test]
    fn a_wrapped_mermaid_fence_becomes_the_diagram() {
        assert_eq!(
            apply(SAMPLE),
            "```mermaid\n\nflowchart TD\n    A --> B\n\n```\n"
        );
    }

    #[test]
    fn a_plain_fence_is_untouched() {
        let plain = "```rust\nfn main() {}\n```\n";
        assert_eq!(apply(plain), plain);
    }

    #[test]
    fn a_wrapped_fence_with_other_text_is_untouched() {
        let mixed = "````\n```mermaid\ngraph TD\n```\ntrailing prose\n````\n";
        assert_eq!(apply(mixed), mixed);
    }

    #[test]
    fn code_spans_boundaries_are_not_confused() {
        // An inline fence inside prose must not be treated as a block opener.
        let prose = "Text ```not a block``` here\n";
        assert_eq!(apply(prose), prose);
    }
}
