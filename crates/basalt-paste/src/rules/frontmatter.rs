//! Rule 6 — frontmatter guard.
//!
//! A paste inserted at offset 0 that happens to start with `---` would open a
//! YAML frontmatter block: the note's real frontmatter is swallowed into the
//! body, or the editor starts one. Escaping the first dash (`\---`) keeps the
//! line visible as a thematic break in the rendered note while no longer
//! matching a frontmatter opener.
//!
//! Only the first line is considered, and only when it is exactly `---`
//! (trailing spaces/tabs allowed, which frontmatter readers accept).

pub(super) fn apply(markdown: String) -> String {
    if !opens_frontmatter(&markdown) {
        return markdown;
    }

    let mut guarded = String::with_capacity(markdown.len() + 1);
    guarded.push('\\');
    guarded.push_str(&markdown);
    guarded
}

fn opens_frontmatter(markdown: &str) -> bool {
    let first_line = markdown.split('\n').next().unwrap_or_default();
    let first_line = first_line.strip_suffix('\r').unwrap_or(first_line);
    first_line.trim_end_matches([' ', '\t']) == "---"
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn a_leading_delimiter_is_escaped() {
        assert_eq!(apply("---\ntitle: x".to_string()), "\\---\ntitle: x");
        assert_eq!(apply("---".to_string()), "\\---");
    }

    #[test]
    fn later_delimiters_are_left_alone() {
        assert_eq!(
            apply("Body\n\n---\n\nMore".to_string()),
            "Body\n\n---\n\nMore"
        );
    }

    #[test]
    fn a_different_first_line_is_left_alone() {
        assert_eq!(apply("----\ntext".to_string()), "----\ntext");
        assert_eq!(apply("# ---".to_string()), "# ---");
    }
}
