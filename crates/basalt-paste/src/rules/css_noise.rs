//! Strip generated CSS that a plain-text copy leaks into the text.
//!
//! Copying a rendered diagram from a chat app puts the SVG's generated
//! stylesheet into `text/plain`: one multi-kilobyte line of
//! `#id{font-family:…}@keyframes…` plus the diagram's labels. No viewer can use
//! it, and it dominates the note. A line is noise when it is long and mostly
//! braces/semicolons with animation or font declarations; real prose never
//! matches all three. Code fences are skipped.

use super::code_spans;

/// A long run of CSS declarations with no prose value.
fn is_css_noise(line: &str) -> bool {
    if line.len() < 400 {
        return false;
    }
    let braces = line.matches(['{', '}']).count();
    let semicolons = line.matches(';').count();
    braces + semicolons >= 24
        && (line.contains("@keyframes") || line.contains("font-family:"))
}

pub(crate) fn apply(markdown: &str) -> String {
    let lines: Vec<&str> = markdown.split_inclusive('\n').collect();
    let fenced = code_spans::fenced_line_flags(markdown);
    let mut out = String::with_capacity(markdown.len());
    for (index, line) in lines.iter().enumerate() {
        if !fenced[index] && is_css_noise(line.trim_end()) {
            continue;
        }
        out.push_str(line);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn a_generated_svg_stylesheet_is_dropped() {
        let css = format!(
            "\\#chatgpt-mermaid-x_{{{}}}{}",
            "font-family:sans-serif;fill:red;".repeat(20),
            "@keyframes dash{to{stroke-dashoffset:0;}}".repeat(4)
        );
        let markdown = format!("Before\n\n{css}\n\nAfter");
        assert_eq!(apply(&markdown), "Before\n\n\nAfter");
    }

    #[test]
    fn ordinary_prose_with_braces_survives() {
        let markdown = "The config `{ a: 1; b: 2; }` is short.\n";
        assert_eq!(apply(markdown), markdown);
    }

    #[test]
    fn fenced_code_is_untouched() {
        let css = "x{".to_string() + &"a:b;".repeat(200) + "}";
        let markdown = format!("```css\n{css}\n```\n");
        assert_eq!(apply(&markdown), markdown);
    }
}
