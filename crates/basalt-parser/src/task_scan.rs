//! Task line scanning for the ADR-012 metadata pass (ADR-040 Phase 1).
//!
//! Recognizes markdown checkbox list items (`- [ ]`, `* [ ]`, `1. [ ]`,
//! indented or behind `>` prefixes), then hands the line content to
//! [`signifiers`] for signifier extraction. Signifier emojis are matched on
//! their exact UTF-8 byte sequences, so no UTF-8 decoding is required; the
//! structural bytes of a task line are all ASCII.

use basalt_types::{FileMetadata, TaskData, TaskPriority, TaskStatus, TaskViewData};

use crate::task_scan::signifiers::scan_signifiers;

mod signifiers;
#[cfg(test)]
mod tests;

/// A recognized task checkbox: the one shape every consumer agrees on
/// (ADR-0140 decision 38). Produced by [`task_checkbox_at`] /
/// [`recognize_task_line`]; offsets are byte indices into the scanned slice.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskCheckbox {
    /// Leading indent/block-quote bytes before the list marker.
    pub indent: std::ops::Range<usize>,
    /// Checkbox status, via the single authority in `basalt-types`.
    pub status: TaskStatus,
    /// Byte index just past the closing `]` of the checkbox.
    pub content_start: usize,
}

/// The canonical task-checkbox recognizer (ADR-0140 decision 38), anchored
/// at a candidate `[` at `bracket` in `bytes` (a whole document for the
/// fused scanner, or one line for [`recognize_task_line`]): `[<status>]`
/// preceded by exactly one space and a list marker (`- `, `* `, `N. `) that
/// starts the line (indentation and `>` quote prefixes allowed).
///
/// Inline dashes like `foo - [ ]` are not list items and are not tasks, and
/// neither are `+ [ ]` or `N) [ ]` markers. The marker set itself is
/// delegated to `basalt_types::task::is_valid_task_marker`, the status char
/// to `TaskStatus::from_checkbox_char` — this function owns only the
/// line-shape rule around them.
#[must_use]
pub fn task_checkbox_at(bytes: &[u8], bracket: usize) -> Option<TaskCheckbox> {
    if bracket < 2 || bytes.get(bracket - 1) != Some(&b' ') || bytes.get(bracket + 2) != Some(&b']')
    {
        return None;
    }
    let marker = bracket - 2;
    // Numbered lists: digits directly before the `.` belong to the marker.
    let mut marker_start = marker;
    if bytes[marker] == b'.' {
        while marker_start > 0 && bytes[marker_start - 1].is_ascii_digit() {
            marker_start -= 1;
        }
        if marker_start == marker {
            return None;
        }
    }

    // Verify everything before marker_start on this line is
    // indent/block-quote. The scan stops at the slice start or at a newline
    // (so a whole-document slice finds the start of the bracket's line).
    let mut line_start = 0;
    for k in (0..marker_start).rev() {
        match bytes[k] {
            b' ' | b'\t' | b'>' => {}
            b'\n' | b'\r' => {
                line_start = k + 1;
                break;
            }
            _ => return None,
        }
    }

    // marker_start IS the content_start (first non-indent/blockquote byte).
    // Delegate marker validation to the single authority in basalt-types.
    if !basalt_types::task::is_valid_task_marker(bytes, marker, marker_start) {
        return None;
    }
    Some(TaskCheckbox {
        indent: line_start..marker_start,
        status: TaskStatus::from_checkbox_char(bytes[bracket + 1] as char),
        content_start: bracket + 3,
    })
}

/// Recognize a single line as a task checkbox line, via the canonical
/// [`task_checkbox_at`] core. The first `[` is the only candidate: a valid
/// task line has nothing but indent/block-quote bytes before its marker, so
/// no valid checkbox can sit behind an earlier `[`.
///
/// `line` is one line (a trailing newline is tolerated: recognition stops
/// at the closing `]`). Document context is the caller's business — the
/// fused scanner additionally skips frontmatter and fenced code blocks
/// before consulting [`is_task_checkbox`].
#[must_use]
pub fn recognize_task_line(line: &str) -> Option<TaskCheckbox> {
    let bytes = line.as_bytes();
    let bracket = bytes.iter().position(|&b| b == b'[')?;
    task_checkbox_at(bytes, bracket)
}

/// Whether `bytes[i]` is the opening `[` of a checkbox task line.
#[inline]
pub(crate) fn is_task_checkbox(bytes: &[u8], i: usize) -> bool {
    task_checkbox_at(bytes, i).is_some()
}

/// Scan a checkbox task line.
///
/// `i` points at the checkbox `[`. Byte offsets only — task spans are no
/// longer recorded, so there is no Unicode tier. Returns the byte index just
/// past the `[x]` marker, or `None` if the line is not a valid task.
///
/// Resuming at the marker (rather than the line end) lets the caller continue
/// scanning the description, so `- [ ] Ping [[Alice]]` still registers its
/// link. Tags are pushed twice on such a line (once by the signifier scan,
/// once by the body scan) and collapsed by `extract_metadata`'s sort+dedup.
pub(crate) fn scan_task_line(
    input: &str,
    bytes: &[u8],
    i: usize,
    line_no: u32,
    meta: &mut FileMetadata,
) -> Option<usize> {
    let end = line_end(bytes, i);
    let task = parse_task_line(input, bytes, line_no, i, end)?;
    push_task(meta, task);
    Some(i + 3)
}

/// Byte index of the end of the line containing byte `i` (exclusive of the
/// newline). The line NUMBER comes from the caller's monotonic counter —
/// recomputing it here meant a full `memchr_iter` rescan of everything before
/// the line for every task line (O(T × L) file cost for T task lines; see
/// ADR-012 hot path).
fn line_end(bytes: &[u8], i: usize) -> usize {
    bytes[i..]
        .iter()
        .position(|&b| b == b'\n')
        .map_or(bytes.len(), |p| i + p)
}

/// Parse the task at `checkbox` (verified by `is_task_checkbox`) into `TaskData`.
fn parse_task_line(
    input: &str,
    bytes: &[u8],
    line_no: u32,
    checkbox: usize,
    line_end: usize,
) -> Option<TaskData> {
    let content_start = checkbox + 3;
    if content_start > line_end {
        return None;
    }
    let mut task = TaskData {
        line: line_no,
        description: String::new(),
        status: status_from_char(bytes[checkbox + 1]),
        priority: TaskPriority::None,
        created: None,
        scheduled: None,
        start: None,
        due: None,
        done: None,
        cancelled: None,
        recurrence: None,
        recurrence_when_done: false,
        tags: basalt_types::StringList::new(),
        id: None,
        depends_on: Vec::new(),
        on_completion: None,
        extra: None,
    };
    scan_signifiers(input, bytes, content_start, line_end, &mut task);
    *task.extra_mut() = TaskViewData {
        section: None,
        inline_fields: crate::metadata::scan_inline_fields(&input[content_start..line_end]),
        indent: line_indent(input, checkbox),
        fully_completed: false,
    };
    Some(task)
}

/// Leading indentation of the task line in columns (tabs count as 4), used to
/// nest tasks for `fully_completed` propagation.
fn line_indent(input: &str, checkbox: usize) -> u16 {
    let line_start = input[..checkbox].rfind('\n').map_or(0, |i| i + 1);
    let mut columns = 0u16;
    for ch in input[line_start..checkbox].chars() {
        match ch {
            ' ' => columns = columns.saturating_add(1),
            '\t' => columns = columns.saturating_add(4),
            _ => break,
        }
    }
    columns
}

/// Propagate `fully_completed` after the token scan: a task counts as fully
/// completed when its own checkbox is done and every more-indented task
/// that follows it (its nested children) is done too. Heading sections are
/// assigned during the token scan, alongside the tasks they contain.
pub(crate) fn finalize_tasks(tasks: &mut [TaskData]) {
    for task_index in 0..tasks.len() {
        let indent = tasks[task_index].indent();
        let mut all = tasks[task_index].completed();
        let mut child = task_index + 1;
        while child < tasks.len() && tasks[child].indent() > indent {
            all &= tasks[child].completed();
            child += 1;
        }
        tasks[task_index].extra_mut().fully_completed = all;
    }
}

pub fn atx_heading(trimmed: &str) -> Option<&str> {
    let hashes = trimmed.chars().take_while(|c| *c == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = trimmed.get(hashes..)?;
    if !rest.starts_with(' ') {
        return None;
    }
    // Markdown closing sequences need a space before them: "# C #" is "C",
    // while "# C#" is the literal heading "C#".
    let mut text = rest.trim();
    let stripped = text.trim_end_matches('#');
    if stripped.len() != text.len() && (stripped.is_empty() || stripped.ends_with(' ')) {
        text = stripped.trim_end();
    }
    (!text.is_empty()).then_some(text)
}

fn push_task(meta: &mut FileMetadata, task: TaskData) {
    // Task-line tags also feed the file-level tag index (sort+dedup happens
    // in `extract_metadata`), preserving search-by-tag behavior for checkbox
    // lines that are now consumed whole by the task scan.
    meta.tags.extend(task.tags.iter().cloned());
    meta.tasks.push(task);
}

/// Checkbox status character → `TaskStatus`. Delegates to the single
/// authority in `basalt-types` (ADR-040 §2.2) so this scanner and
/// `basalt-task`'s line parser cannot drift.
fn status_from_char(c: u8) -> TaskStatus {
    TaskStatus::from_checkbox_char(c as char)
}
