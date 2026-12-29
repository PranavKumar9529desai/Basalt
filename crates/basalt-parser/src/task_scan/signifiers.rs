//! Task signifier recognition: priority emojis, dates, recurrence, IDs,
//! dependencies, and on-completion actions, scanned in one byte-level pass
//! over a task line.

use basalt_types::tag::is_tag_name_byte;
use basalt_types::task::{
    DATE_CANCELLED, DATE_CREATED, DATE_DONE, DATE_DUE, DATE_SCHEDULED, DATE_START, DEPENDS_ON,
    ON_COMPLETION, PRIORITY_HIGH, PRIORITY_HIGHEST, PRIORITY_LOW, PRIORITY_LOWEST, PRIORITY_MEDIUM,
    RECURRENCE, SIGNIFIER_EMOJIS, TASK_ID,
};
use basalt_types::{CompactString, TaskData, TaskOnCompletion, TaskPriority};
use chrono::NaiveDate;

pub(crate) fn scan_signifiers(
    input: &str,
    bytes: &[u8],
    start: usize,
    end: usize,
    task: &mut TaskData,
) {
    let mut j = start;
    let mut run_start = start;
    let mut desc = String::new();

    while j < end {
        let at_boundary = j == start || bytes[j - 1].is_ascii_whitespace();
        if at_boundary {
            // Every signifier emoji starts with a non-ASCII UTF-8 byte; plain
            // ASCII tokens cannot match one, so skip the signifier table walk.
            if bytes[j] >= 0x80 {
                if let Some(next) = apply_signifier(input, bytes, j, end, task) {
                    flush_run(&mut desc, &input[run_start..j]);
                    j = next;
                    run_start = j;
                    continue;
                }
            }
            if bytes[j] == b'#' && j + 1 < end {
                let tag_end = scan_tag(bytes, j + 1, end);
                if tag_end > j + 1 {
                    task.tags.push(CompactString::from(&input[j + 1..tag_end]));
                    flush_run(&mut desc, &input[run_start..j]);
                    j = tag_end;
                    run_start = j;
                    continue;
                }
            }
        }
        j += 1;
    }
    flush_run(&mut desc, &input[run_start..end]);
    task.description = collapse_whitespace(&desc);
}
pub(crate) fn apply_signifier(
    input: &str,
    bytes: &[u8],
    j: usize,
    end: usize,
    task: &mut TaskData,
) -> Option<usize> {
    if let Some(next) =
        priority_signifier(bytes, j, end, PRIORITY_HIGHEST, TaskPriority::Highest, task)
    {
        return Some(next);
    }
    if let Some(next) = priority_signifier(bytes, j, end, PRIORITY_HIGH, TaskPriority::High, task) {
        return Some(next);
    }
    if let Some(next) =
        priority_signifier(bytes, j, end, PRIORITY_MEDIUM, TaskPriority::Medium, task)
    {
        return Some(next);
    }
    if let Some(next) = priority_signifier(bytes, j, end, PRIORITY_LOW, TaskPriority::Low, task) {
        return Some(next);
    }
    if let Some(next) =
        priority_signifier(bytes, j, end, PRIORITY_LOWEST, TaskPriority::Lowest, task)
    {
        return Some(next);
    }
    if let Some((date, next)) = date_signifier_task(input, bytes, j, end, DATE_DUE, task.due()) {
        task.set_due(date);
        return Some(next);
    }
    if let Some((date, next)) =
        date_signifier_task(input, bytes, j, end, DATE_SCHEDULED, task.scheduled())
    {
        task.set_scheduled(date);
        return Some(next);
    }
    if let Some((date, next)) = date_signifier_task(input, bytes, j, end, DATE_START, task.start()) {
        task.set_start(date);
        return Some(next);
    }
    if let Some((date, next)) =
        date_signifier_task(input, bytes, j, end, DATE_CREATED, task.created())
    {
        task.set_created(date);
        return Some(next);
    }
    if let Some((date, next)) = date_signifier_task(input, bytes, j, end, DATE_DONE, task.done()) {
        task.set_done(date);
        return Some(next);
    }
    if let Some((date, next)) =
        date_signifier_task(input, bytes, j, end, DATE_CANCELLED, task.cancelled())
    {
        task.set_cancelled(date);
        return Some(next);
    }
    if has_at(bytes, j, end, RECURRENCE) {
        return Some(apply_recurrence(input, bytes, j, end, task));
    }
    if has_at(bytes, j, end, TASK_ID) {
        let (s, e) = value_token_bounds(bytes, j + TASK_ID.len(), end);
        // First occurrence wins — matches `basalt-task`'s `Signifiers` and
        // Obsidian Tasks semantics.
        if e > s && task.id().is_none() {
            task.set_id(&input[s..e]);
        }
        return Some(e);
    }
    if has_at(bytes, j, end, DEPENDS_ON) {
        let (s, e) = value_token_bounds(bytes, j + DEPENDS_ON.len(), end);
        if e > s {
            task.push_dependency(&input[s..e]);
        }
        return Some(e);
    }
    if has_at(bytes, j, end, ON_COMPLETION) {
        let (s, e) = value_token_bounds(bytes, j + ON_COMPLETION.len(), end);
        // First occurrence wins — matches `basalt-task`'s `Signifiers`.
        if e > s && task.on_completion().is_none() {
            if let Some(action) = TaskOnCompletion::parse(&input[s..e]) {
                task.set_on_completion(action);
            }
        }
        return Some(e);
    }
    None
}

/// `emoji` at `j` → set `priority` (first wins), consume the emoji.
pub(crate) fn priority_signifier(
    bytes: &[u8],
    j: usize,
    end: usize,
    emoji: &str,
    priority: TaskPriority,
    task: &mut TaskData,
) -> Option<usize> {
    if has_at(bytes, j, end, emoji) {
        set_priority_if_none(task, priority);
        Some(j + emoji.len())
    } else {
        None
    }
}

/// Date signifier that returns the new slot value (first occurrence wins) and
/// the byte index just past the consumed token.
pub(crate) fn date_signifier_task(
    input: &str,
    bytes: &[u8],
    j: usize,
    end: usize,
    emoji: &str,
    current: Option<NaiveDate>,
) -> Option<(Option<NaiveDate>, usize)> {
    if !has_at(bytes, j, end, emoji) {
        return None;
    }
    let (date, next) = parse_date_value(input, bytes, j + emoji.len(), end);
    Some((if current.is_some() { current } else { date }, next))
}


/// Parse the recurrence rule after `🔁`: verbatim text up to the next
/// signifier or end of line, with a trailing "when done" suffix flagged
/// separately. Returns the index just past the rule.
pub(crate) fn apply_recurrence(
    input: &str,
    bytes: &[u8],
    j: usize,
    end: usize,
    task: &mut TaskData,
) -> usize {
    let after = j + RECURRENCE.len();
    let mut rule_end = after;
    while rule_end < end {
        if bytes[rule_end - 1].is_ascii_whitespace() && is_signifier_at(bytes, rule_end, end) {
            break;
        }
        rule_end += 1;
    }
    let rule = input[after..rule_end].trim();
    let (rule, when_done) = match rule.strip_suffix("when done") {
        Some(base) => (base.trim_end(), true),
        None => (rule, false),
    };
    if !rule.is_empty() && task.recurrence().is_none() {
        task.set_recurrence(rule, when_done);
    }
    rule_end
}

pub(crate) fn set_priority_if_none(task: &mut TaskData, priority: TaskPriority) {
    // First priority emoji wins (Obsidian Tasks semantics).
    if task.priority == TaskPriority::None {
        task.priority = priority;
    }
}

/// Parse a `YYYY-MM-DD` date value after a date signifier. Returns the date
/// (when a valid one follows) and the index just past the emoji — plus the
/// date token when one was consumed. Invalid or non-ISO values are left in
/// the description.
pub(crate) fn parse_date_value(
    input: &str,
    bytes: &[u8],
    mut j: usize,
    end: usize,
) -> (Option<NaiveDate>, usize) {
    while j < end && bytes[j].is_ascii_whitespace() {
        j += 1;
    }
    if j + 10 <= end
        && bytes[j + 4] == b'-'
        && bytes[j + 7] == b'-'
        && bytes[j..j + 10]
            .iter()
            .all(|b| b.is_ascii_digit() || *b == b'-')
    {
        if let Some(s) = input.get(j..j + 10) {
            if let Ok(date) = NaiveDate::parse_from_str(s, "%Y-%m-%d") {
                return (Some(date), j + 10);
            }
        }
    }
    (None, j)
}

/// Bounds of the whitespace-delimited value token following a signifier.
pub(crate) fn value_token_bounds(bytes: &[u8], mut j: usize, end: usize) -> (usize, usize) {
    while j < end && bytes[j].is_ascii_whitespace() {
        j += 1;
    }
    let start = j;
    while j < end && !bytes[j].is_ascii_whitespace() {
        j += 1;
    }
    (start, j)
}

/// End of the tag name after `#` — delegates the byte class to
/// `basalt_types::tag::is_tag_name_byte`, the single authority shared with
/// `basalt-task`'s line parser.
pub(crate) fn scan_tag(bytes: &[u8], mut j: usize, end: usize) -> usize {
    while j < end && is_tag_name_byte(bytes[j]) {
        j += 1;
    }
    j
}
pub(crate) fn has_at(bytes: &[u8], j: usize, end: usize, pat: &str) -> bool {
    let p = pat.as_bytes();
    j + p.len() <= end && bytes[j..j + p.len()] == *p
}

/// Whether any signifier starts at `p` (boundary verified by caller).
///
/// A word-boundary `#` counts: `basalt-task`'s `is_signifier_token` treats
/// any `#`-prefixed token as a signifier, so the recurrence rule must stop
/// there instead of swallowing a trailing tag into the rule text (which
/// dropped the tag from the tag index).
pub(crate) fn is_signifier_at(bytes: &[u8], p: usize, end: usize) -> bool {
    (p < end && bytes[p] == b'#')
        || (p < end
            && bytes[p] >= 0x80
            && SIGNIFIER_EMOJIS.iter().any(|s| has_at(bytes, p, end, s)))
}

#[inline]
pub(crate) fn flush_run(desc: &mut String, run: &str) {
    if run.is_empty() {
        return;
    }
    if !desc.is_empty() {
        desc.push(' ');
    }
    desc.push_str(run);
}

/// Collapse whitespace runs to single spaces and trim both ends.
pub(crate) fn collapse_whitespace(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut pending_space = false;
    for c in s.chars() {
        if c.is_whitespace() {
            pending_space = !out.is_empty();
        } else {
            if pending_space {
                out.push(' ');
                pending_space = false;
            }
            out.push(c);
        }
    }
    out
}
