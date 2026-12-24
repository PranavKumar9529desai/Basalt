//! Plain inline-text projection for display labels (rail items, titles).
//!
//! One shared stripper for every document-item kind: headings, list items,
//! tasks and future kinds all get the same plain display label. This is not a
//! Markdown renderer; it removes inline syntax markers and keeps the readable
//! text so UI labels never show raw `**`, backticks or wikilink brackets.

/// Project inline Markdown to a single-line plain-text label.
#[must_use]
pub fn plain_inline_text(raw: &str) -> String {
    let chars: Vec<char> = raw.chars().collect();
    let mut out = String::with_capacity(raw.len());
    project(&chars, &mut out);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn project(chars: &[char], out: &mut String) {
    let n = chars.len();
    let mut i = 0;
    while i < n {
        let ch = chars[i];

        if ch == '\\' && i + 1 < n && chars[i + 1].is_ascii_punctuation() {
            out.push(chars[i + 1]);
            i += 2;
            continue;
        }

        if ch == '`' {
            let run = run_len(chars, i, '`');
            if let Some(close) = find_run(chars, i + run, '`', run) {
                let inner: String = chars[i + run..close].iter().collect();
                out.push_str(inner.trim());
                i = close + run;
                continue;
            }
        }

        if ch == '!' && chars.get(i + 1) == Some(&'[') && chars.get(i + 2) == Some(&'[') {
            if let Some((inner, end)) = bracket_inner(chars, i + 3, "]]") {
                push_wikilink(out, &inner);
                i = end;
                continue;
            }
        }
        if ch == '[' && chars.get(i + 1) == Some(&'[') {
            if let Some((inner, end)) = bracket_inner(chars, i + 2, "]]") {
                push_wikilink(out, &inner);
                i = end;
                continue;
            }
        }

        if (ch == '!' && chars.get(i + 1) == Some(&'[')) || ch == '[' {
            let open = if ch == '!' { i + 1 } else { i };
            if let Some((inner, end)) = bracket_inner(chars, open + 1, "]") {
                if chars.get(end) == Some(&'(') {
                    if let Some(close) = find_char(chars, end + 1, ')') {
                        out.push_str(&plain_inline_text(&inner));
                        i = close + 1;
                        continue;
                    }
                }
            }
        }

        if ch == '<'
            && chars
                .get(i + 1)
                .is_some_and(|c| c.is_ascii_alphabetic() || *c == '/' || *c == '!')
        {
            if let Some(close) = find_char(chars, i + 1, '>') {
                i = close + 1;
                continue;
            }
        }

        if ch == '$' {
            let run = if chars.get(i + 1) == Some(&'$') { 2 } else { 1 };
            if let Some(close) = find_run(chars, i + run, '$', run) {
                let inner: String = chars[i + run..close].iter().collect();
                out.push_str(&plain_inline_text(&inner));
                i = close + run;
                continue;
            }
        }

        if matches!(ch, '*' | '_' | '~' | '=') {
            if chars.get(i + 1) == Some(&ch) {
                i += 2;
                continue;
            }
            if matches!(ch, '*' | '_') {
                let prev_word = i > 0 && chars[i - 1].is_alphanumeric();
                let next_word = chars.get(i + 1).is_some_and(|c| c.is_alphanumeric());
                if !(prev_word && next_word) {
                    i += 1;
                    continue;
                }
            }
        }

        out.push(ch);
        i += 1;
    }
}

fn run_len(chars: &[char], from: usize, ch: char) -> usize {
    chars[from..].iter().take_while(|c| **c == ch).count()
}

fn find_run(chars: &[char], from: usize, ch: char, len: usize) -> Option<usize> {
    let mut i = from;
    while i + len <= chars.len() {
        if chars[i..i + len].iter().all(|c| *c == ch) {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn find_char(chars: &[char], from: usize, target: char) -> Option<usize> {
    chars[from..].iter().position(|c| *c == target).map(|i| from + i)
}

fn bracket_inner(
    chars: &[char],
    from: usize,
    close: &str,
) -> Option<(String, usize)> {
    let close_chars: Vec<char> = close.chars().collect();
    let mut i = from;
    while i + close_chars.len() <= chars.len() {
        if chars[i..i + close_chars.len()] == close_chars[..] {
            let inner: String = chars[from..i].iter().collect();
            return Some((inner, i + close_chars.len()));
        }
        i += 1;
    }
    None
}

fn push_wikilink(out: &mut String, inner: &str) {
    let (target, alias) = match inner.split_once('|') {
        Some((target, alias)) => (target.trim(), Some(alias.trim())),
        None => (inner.trim(), None),
    };
    let display = alias.filter(|alias| {
        !alias.is_empty() && !alias.chars().all(|c| c.is_ascii_digit())
    });
    out.push_str(&plain_inline_text(display.unwrap_or(target)));
}

#[cfg(test)]
mod tests {
    use super::plain_inline_text;

    #[test]
    fn strips_emphasis_code_and_links_from_labels() {
        assert_eq!(
            plain_inline_text("**`NEW`**: Dataset does not exist; create it."),
            "NEW: Dataset does not exist; create it."
        );
        assert_eq!(
            plain_inline_text(
                "_Trap:_ If you put `//*`, it becomes a **Comment** and `/*` is a delimiter."
            ),
            "Trap: If you put //*, it becomes a Comment and /* is a delimiter."
        );
        assert_eq!(
            plain_inline_text("**`PROC=procedure-name`** (or just `//STEP EXEC procname`): Invokes it."),
            "PROC=procedure-name (or just //STEP EXEC procname): Invokes it."
        );
    }

    #[test]
    fn projects_wikilinks_links_images_and_html() {
        assert_eq!(
            plain_inline_text("See [[Notes/Alpha#Plan|the plan]] and [docs](https://x.test)."),
            "See the plan and docs."
        );
        assert_eq!(
            plain_inline_text("![[diagram.png|320]] <b>bold</b> ![alt](img.png)"),
            "diagram.png bold alt"
        );
    }

    #[test]
    fn preserves_intraword_underscores_and_escapes() {
        assert_eq!(
            plain_inline_text("snake_case_name and \\*literal\\* $x + 1$"),
            "snake_case_name and *literal* x + 1"
        );
    }

    #[test]
    fn collapses_whitespace() {
        assert_eq!(plain_inline_text("  one\t two\nthree  "), "one two three");
    }
}
