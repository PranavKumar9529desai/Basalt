//! Unescape list-marker dots inside headings.
//!
//! htmd escapes a digit followed by `.`/`)` at the start of a line so the
//! Markdown parser cannot turn prose into an ordered list. Inside a heading
//! that escape is unnecessary and visible: `## 1\\. Typography`. This rule
//! removes it only on heading lines, where no list can start.

pub(crate) fn apply(markdown: &str) -> String {
    let mut out = String::with_capacity(markdown.len());
    for line in markdown.split_inclusive('\n') {
        if !is_heading(line) {
            out.push_str(line);
            continue;
        }
        let mut chars = line.char_indices().peekable();
        while let Some((index, ch)) = chars.next() {
            if ch == '\\' {
                if let Some(&(next_index, next)) = chars.peek() {
                    let prev_is_digit = out
                        .chars()
                        .last()
                        .is_some_and(|prev| prev.is_ascii_digit());
                    if prev_is_digit && matches!(next, '.' | ')') {
                        out.push(next);
                        chars.next();
                        let _ = next_index;
                        let _ = index;
                        continue;
                    }
                }
            }
            out.push(ch);
        }
    }
    out
}

fn is_heading(line: &str) -> bool {
    let trimmed = line.trim_start();
    let hashes = trimmed.chars().take_while(|ch| *ch == '#').count();
    hashes > 0 && trimmed[hashes..].starts_with(' ')
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn a_heading_keeps_its_number() {
        assert_eq!(apply("## 1\\. Typography\n"), "## 1. Typography\n");
        assert_eq!(apply("### 5\\) Charts\n"), "### 5) Charts\n");
    }

    #[test]
    fn an_ordered_list_keeps_the_escape() {
        let markdown = "1\\. Not a list\n";
        assert_eq!(apply(markdown), markdown);
    }
}
