//! Splits converted Markdown into prose and code.
//!
//! Every Markdown-stage rule rewrites prose only: fenced blocks and inline code
//! spans are opaque, so a rule can never corrupt code that happens to look like
//! markup (`let m = \(x\);` inside a fence, `**H**` inside a span, …).

/// `(is_code, chunk)` in document order; concatenating the chunks reproduces
/// the input byte for byte.
pub(super) fn split(markdown: &str) -> Vec<(bool, &str)> {
    let mut chunks = Vec::new();
    let mut fence: Option<(u8, usize)> = None;
    let mut offset = 0;

    for line in markdown.split_inclusive('\n') {
        let start = offset;
        offset += line.len();
        let chunk = &markdown[start..offset];

        if let Some((marker, min_len)) = fence {
            if fence_closes(chunk, marker, min_len) {
                fence = None;
            }
            chunks.push((true, chunk));
        } else if let Some(open) = opening_fence(chunk) {
            fence = Some(open);
            chunks.push((true, chunk));
        } else {
            split_inline_code(chunk, &mut chunks);
        }
    }

    chunks
}

/// `true` for every line that is inside a fenced block (or is one of its
/// delimiters), one flag per `split_inclusive('\n')` chunk. The canonical fence
/// rules live here so a rule that works line-by-line shares them instead of
/// re-deriving "is this code".
pub(super) fn fenced_line_flags(markdown: &str) -> Vec<bool> {
    let mut flags = Vec::new();
    let mut fence: Option<(u8, usize)> = None;
    for line in markdown.split_inclusive('\n') {
        if let Some((marker, min_len)) = fence {
            if fence_closes(line, marker, min_len) {
                fence = None;
            }
            flags.push(true);
        } else if let Some(open) = opening_fence(line) {
            fence = Some(open);
            flags.push(true);
        } else {
            flags.push(false);
        }
    }
    flags
}

/// `(marker, indentation, run length)` when this line opens a fenced block.
pub(super) fn fence_open(line: &str) -> Option<(u8, usize, usize)> {
    fence_start(line)
}

fn opening_fence(line: &str) -> Option<(u8, usize)> {
    let (marker, indent, len) = fence_start(line)?;
    // An info string on a backtick fence may not contain a backtick; such a
    // line is a code span, not a fence.
    if marker == b'`' && line.as_bytes()[indent + len..].contains(&b'`') {
        return None;
    }
    Some((marker, len))
}

/// `(marker, indentation, run length)` for a line that starts a fence, where
/// the marker run begins at `indentation`.
fn fence_start(line: &str) -> Option<(u8, usize, usize)> {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < 3 && bytes.get(i) == Some(&b' ') {
        i += 1;
    }
    let marker = *bytes.get(i)?;
    if marker != b'`' && marker != b'~' {
        return None;
    }
    let mut len = 0;
    while bytes.get(i + len) == Some(&marker) {
        len += 1;
    }
    (len >= 3).then_some((marker, i, len))
}

pub(super) fn fence_closes(line: &str, marker: u8, min_len: usize) -> bool {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < 3 && bytes.get(i) == Some(&b' ') {
        i += 1;
    }
    let mut len = 0;
    while bytes.get(i + len) == Some(&marker) {
        len += 1;
    }
    len >= min_len
        && bytes[i + len..]
            .iter()
            .all(|byte| matches!(byte, b' ' | b'\t' | b'\r' | b'\n'))
}

/// Split one line into prose and inline code spans, appending to `chunks`.
fn split_inline_code<'a>(line: &'a str, chunks: &mut Vec<(bool, &'a str)>) {
    let bytes = line.as_bytes();
    let mut i = 0;
    let mut prose_start = 0;

    while i < bytes.len() {
        if bytes[i] != b'`' {
            i += 1;
            continue;
        }

        let open_start = i;
        while bytes.get(i) == Some(&b'`') {
            i += 1;
        }
        let open_len = i - open_start;

        let mut cursor = i;
        let mut close_end = None;
        while cursor < bytes.len() {
            if bytes[cursor] != b'`' {
                cursor += 1;
                continue;
            }
            let run_start = cursor;
            while bytes.get(cursor) == Some(&b'`') {
                cursor += 1;
            }
            if cursor - run_start == open_len {
                close_end = Some(cursor);
                break;
            }
        }

        if let Some(end) = close_end {
            chunks.push((false, &line[prose_start..open_start]));
            chunks.push((true, &line[open_start..end]));
            prose_start = end;
            i = end;
        }
    }

    chunks.push((false, &line[prose_start..]));
}

#[cfg(test)]
mod tests {
    use super::split;

    fn joined(markdown: &str) -> String {
        split(markdown).iter().map(|(_, chunk)| *chunk).collect()
    }

    #[test]
    fn chunks_reproduce_the_input() {
        let markdown = "a `b` c\n```rust\nd\n```\n`e` f";
        assert_eq!(joined(markdown), markdown);
    }

    #[test]
    fn fences_and_spans_are_marked_as_code() {
        let markdown = "a `b` c\n```rust\nd\n```\n";

        // Fenced blocks arrive one line at a time, all marked as code.
        assert_eq!(
            split(markdown),
            vec![
                (false, "a "),
                (true, "`b`"),
                (false, " c\n"),
                (true, "```rust\n"),
                (true, "d\n"),
                (true, "```\n"),
            ]
        );
    }

    #[test]
    fn an_unmatched_backtick_stays_prose() {
        assert_eq!(split("a ` b"), vec![(false, "a ` b")]);
    }
}
