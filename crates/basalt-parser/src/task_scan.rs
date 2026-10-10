//! Task line scanning for the ADR-034 metadata pass (ADR-040 Phase 1).
//!
//! Recognizes markdown checkbox list items (`- [ ]`, `* [ ]`, `1. [ ]`,
//! indented or behind `>` prefixes), then hands the line content to
//! [`signifiers`] for signifier extraction. Signifier emojis are matched on
//! their exact UTF-8 byte sequences, so no UTF-8 decoding is required; the
//! structural bytes of a task line are all ASCII.

use basalt_types::{FileMetadata, TaskData, TaskPriority, TaskStatus};

use crate::task_scan::signifiers::scan_signifiers;
use crate::utf16::SpanCursor;

mod signifiers;
#[cfg(test)]
mod tests;

/// Whether `bytes[i]` is the opening `[` of a checkbox task line:
/// `[<status>]` preceded by a list marker (`- `, `* `, `N. `) that starts the
/// line (indentation and `>` quote prefixes allowed).
///
/// Inline dashes like `foo - [ ]` are not list items and are not tasks.
#[inline]
pub(crate) fn is_task_checkbox(bytes: &[u8], i: usize) -> bool {
    if i + 2 >= bytes.len() || bytes[i + 2] != b']' || i < 2 || bytes[i - 1] != b' ' {
        return false;
    }
    let marker = i - 2;
    // Numbered lists: digits directly before the `.` belong to the marker.
    let mut marker_start = marker;
    if bytes[marker] == b'.' {
        while marker_start > 0 && bytes[marker_start - 1].is_ascii_digit() {
            marker_start -= 1;
        }
        if marker_start == marker {
            return false;
        }
    } else if bytes[marker] != b'-' && bytes[marker] != b'*' {
        return false;
    }

    // Verify everything before marker_start is indent/blockquote or newline.
    // This matches basalt-task's content_start calculation.
    for k in (0..marker_start).rev() {
        match bytes[k] {
            b' ' | b'\t' | b'>' => {}
            b'\n' | b'\r' => break, // marker starts a new line
            _ => return false,
        }
    }

    // marker_start IS the content_start (first non-indent/blockquote byte).
    // Delegate marker validation to the single authority in basalt-types.
    basalt_types::task::is_valid_task_marker(bytes, marker, marker_start)
}

/// Scan a checkbox task line (Tier 1 ASCII path).
///
/// `i` points at the checkbox `[`. Runs only on pure-ASCII input
/// (`input.is_ascii()`), so byte offsets equal UTF-16 code-unit offsets and
/// the byte span doubles as the CodeMirror span. Returns the byte index just
/// past the line (consuming it whole, so inner `[[links]]` stay part of the
/// task description), or `None` if the line is not a valid task.
pub(crate) fn scan_task_line(
    input: &str,
    bytes: &[u8],
    i: usize,
    line_no: u32,
    meta: &mut FileMetadata,
) -> Option<usize> {
    let (line_start, line_end) = line_bounds(bytes, i);
    let task = parse_task_line(
        input,
        bytes,
        line_no,
        i,
        line_end,
        line_start as u32,
        line_end as u32,
    )?;
    push_task(meta, task);
    Some(line_end)
}

/// Scan a checkbox task line (Tier 2 Unicode path), translating the byte
/// span to UTF-16 code units via `cursor` for CodeMirror decoration. Same
/// `line_no` contract as [`scan_task_line`].
pub(crate) fn scan_task_line_unicode(
    input: &str,
    bytes: &[u8],
    i: usize,
    line_no: u32,
    cursor: &mut SpanCursor,
    meta: &mut FileMetadata,
) -> Option<usize> {
    let (line_start, line_end) = line_bounds(bytes, i);
    cursor.advance_to(line_start, input);
    let u16_start = cursor.utf16_idx;
    cursor.advance_to(line_end, input);
    let u16_end = cursor.utf16_idx;
    let task = parse_task_line(
        input,
        bytes,
        line_no,
        i,
        line_end,
        u16_start as u32,
        u16_end as u32,
    )?;
    push_task(meta, task);
    Some(line_end)
}

/// Byte bounds of the line containing byte `i`. The line NUMBER comes from
/// the caller's monotonic counter — recomputing it here meant a full
/// `memchr_iter` rescan of everything before the line for every task line
/// (O(T × L) file cost for T task lines; see ADR-034 hot path).
fn line_bounds(bytes: &[u8], i: usize) -> (usize, usize) {
    let line_start = bytes[..i]
        .iter()
        .rposition(|&b| b == b'\n')
        .map_or(0, |p| p + 1);
    let line_end = bytes[i..]
        .iter()
        .position(|&b| b == b'\n')
        .map_or(bytes.len(), |p| i + p);
    (line_start, line_end)
}

/// Parse the task at `checkbox` (verified by `is_task_checkbox`) into
/// `TaskData`, with the line's UTF-16 span as `span_start`/`span_end`.
fn parse_task_line(
    input: &str,
    bytes: &[u8],
    line_no: u32,
    checkbox: usize,
    line_end: usize,
    span_start: u32,
    span_end: u32,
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
        tags: Vec::new(),
        id: None,
        depends_on: Vec::new(),
        on_completion: None,
        span_start,
        span_end,
    };
    scan_signifiers(input, bytes, content_start, line_end, &mut task);
    Some(task)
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
