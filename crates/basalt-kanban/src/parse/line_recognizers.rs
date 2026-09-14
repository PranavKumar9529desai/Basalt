/// Parse a lane heading's display title and (optional) WIP limit. Mirrors the
/// plugin's `parseLaneTitle`: a trailing `(n)` of digits — after any
/// whitespace — is a WIP limit; anything else (including mid-title parens)
/// stays in the title.
pub(crate) fn parse_lane_title(heading_text: &str) -> (String, Option<u32>) {
    let trimmed = heading_text.trim();
    let Some(open) = trimmed.rfind('(') else {
        return (trimmed.to_string(), None);
    };
    let close = trimmed.len();
    if !trimmed.ends_with(')') {
        return (trimmed.to_string(), None);
    }
    // `(digits)` must run to the end of the line.
    let inner = &trimmed[open + 1..close - 1];
    if !inner.bytes().all(|b| b.is_ascii_digit()) || inner.is_empty() {
        return (trimmed.to_string(), None);
    }
    let rest = trimmed[..open].trim_end();
    let Some(wip) = inner.parse::<u32>().ok() else {
        return (trimmed.to_string(), None);
    };
    (rest.to_string(), Some(wip))
}

/// True when the line is a markdown thematic break (`***`, `---`, `___`,
/// spaces allowed between markers).
pub(crate) fn is_thematic_break(trimmed: &str) -> bool {
    let chars: Vec<char> = trimmed.trim().chars().filter(|c| *c != ' ').collect();
    if chars.len() < 3 {
        return false;
    }
    let marker = chars[0];
    if marker != '*' && marker != '-' && marker != '_' {
        return false;
    }
    chars.iter().all(|&c| c == marker)
}

/// `Some(text)` when the line is an ATX heading (`#…` followed by a space).
pub(crate) fn heading_text(trimmed: &str) -> Option<&str> {
    let trimmed = trimmed.trim_end_matches(['\n', '\r']);
    let hashes_end = trimmed.len() - trimmed.trim_start_matches('#').len();
    if hashes_end == 0 || hashes_end == trimmed.len() {
        return None;
    }
    if !trimmed[hashes_end..].starts_with(' ') {
        return None;
    }
    let text = trimmed[hashes_end..].trim();
    if text.is_empty() {
        return None;
    }
    Some(text)
}

/// Recognize a checkbox list item. Returns the verbatim prefix (marker,
/// `[c]`, and one optional separator space) and the check character.
pub(crate) fn parse_card_prefix(line: &str) -> Option<(String, char)> {
    let mut chars = line.chars();
    let first = chars.next()?;
    if first != '-' && first != '*' && first != '+' {
        return None;
    }
    if chars.next()? != ' ' {
        return None;
    }
    if chars.next()? != '[' {
        return None;
    }
    let check_char = chars.next()?;
    if chars.next()? != ']' {
        return None;
    }
    let mut prefix = format!("{first} [{check_char}]");
    if line.as_bytes().get(prefix.len()) == Some(&b' ') {
        prefix.push(' ');
    }
    Some((prefix, check_char))
}
