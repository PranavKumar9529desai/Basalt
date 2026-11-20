//! Task line scanning for the ADR-012 metadata pass (ADR-040 Phase 1).
//!
//! Recognizes markdown checkbox list items (`- [ ]`, `* [ ]`, `1. [ ]`,
//! indented or behind `>` prefixes), then hands the line content to
//! [`signifiers`] for signifier extraction. Signifier emojis are matched on
//! their exact UTF-8 byte sequences, so no UTF-8 decoding is required; the
//! structural bytes of a task line are all ASCII.

use basalt_types::{CompactString, FileMetadata, TaskData, TaskPriority, TaskStatus, TaskViewData};

use crate::task_scan::signifiers::scan_signifiers;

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

/// Assign heading sections and propagate `fully_completed` after the token
/// scan. Tasks are pushed in line order, so a single pass pairs them with
/// their nearest preceding ATX heading.
pub(crate) fn finalize_tasks(input: &str, body_start: usize, tasks: &mut [TaskData]) {
    if tasks.is_empty() {
        return;
    }
    let body = &input[body_start..];
    let first_line = input[..body_start].matches('\n').count() + 1;
    let mut current: Option<CompactString> = None;
    let mut in_fence = false;
    let mut next_task = 0;
    for (index, line) in body.lines().enumerate() {
        let line_no = first_line + index;
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if !in_fence {
            if let Some(heading) = atx_heading(trimmed) {
                current = Some(CompactString::from(heading));
            }
        }
        while next_task < tasks.len() && tasks[next_task].line == line_no as u32 {
            tasks[next_task].extra_mut().section = current.clone();
            next_task += 1;
        }
    }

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
