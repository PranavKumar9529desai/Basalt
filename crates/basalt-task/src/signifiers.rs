//! Task signifier grammar — the single source of truth for
//! checkbox-char ↔ status, priority emoji ↔ level, and the status cycle
//! (ADR-040 §2).
//!
//! This is the typed home for logic that previously lived (in divergent,
//! string-based copies) in `crates/basalt-napi/src/commands/tasks/signifiers.rs` and
//! `packages/editor/src/input/task-signifiers.ts`. The Rust scanner
//! (`basalt-parser::task_scan`) runs its own byte-level fused pass over
//! whole files and stays where it is; every *line*-level grammar decision
//! lives here.
//!
//! Canonicalization decisions (roadmap §2.2/§3):
//! - Typed against the real `TaskStatus`/`TaskPriority` enums; the
//!   fabricated `"deferred"` string status is gone.
//! - Fabricated "legacy" priority tokens (`🔴🟡🔵`, `最低`, `p0–p4`) are
//!   removed — they were never real Obsidian syntax.
//! - Priority/dates are **first-wins**, matching the scanner
//!   (`set_priority_if_none` / `set_date_if_none`).

use basalt_types::task::{
    TaskPriority, TaskStatus, DATE_CANCELLED, DATE_CREATED, DATE_DONE, DATE_DUE, DATE_SCHEDULED,
    DATE_START, DEPENDS_ON, ON_COMPLETION, PRIORITY_HIGH, PRIORITY_HIGHEST, PRIORITY_LOW,
    PRIORITY_LOWEST, PRIORITY_MEDIUM, RECURRENCE, SIGNIFIER_EMOJIS, TASK_ID,
};

// ---------------------------------------------------------------------------
// Checkbox character ↔ status
// ---------------------------------------------------------------------------

/// Checkbox character → `TaskStatus` (ADR-040 §2.2). Unknown symbols map to
/// `Todo`, matching the scanner's treatment of `[z]`. Delegates to the
/// single authority in `basalt-types` so this parser and `basalt-parser`'s
/// byte scanner cannot drift.
#[must_use]
pub fn status_from_symbol(c: char) -> TaskStatus {
    TaskStatus::from_checkbox_char(c)
}

/// `TaskStatus` → its canonical checkbox character.
#[must_use]
pub fn status_symbol(status: TaskStatus) -> char {
    match status {
        TaskStatus::Todo => ' ',
        TaskStatus::InProgress => '/',
        TaskStatus::OnHold => '?',
        TaskStatus::Done => 'x',
        TaskStatus::Cancelled => '-',
        TaskStatus::NonTask => ' ',
    }
}

/// Status wire name (`snake_case`) → `TaskStatus`.
#[must_use]
pub fn status_from_name(name: &str) -> Option<TaskStatus> {
    match name {
        "todo" => Some(TaskStatus::Todo),
        "in_progress" => Some(TaskStatus::InProgress),
        "on_hold" => Some(TaskStatus::OnHold),
        "done" => Some(TaskStatus::Done),
        "cancelled" => Some(TaskStatus::Cancelled),
        "non_task" => Some(TaskStatus::NonTask),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Status cycle
// ---------------------------------------------------------------------------

/// The default status cycle *after* `todo`: `[ ] → [/] → [x] → [ ]`.
/// A cycle is the circular list `[Todo] ++ cycle`; the first entry is the
/// "in progress" step, the last is the "done" step. Mirrors the
/// `tasksStatusSequence` setting default (`in_progress,done`).
pub const DEFAULT_STATUS_CYCLE: &[TaskStatus] = &[TaskStatus::InProgress, TaskStatus::Done];

/// Next status in the circular cycle `[Todo, ...cycle]`:
/// `todo → cycle[0] → … → cycle.last → todo`. Statuses outside the cycle
/// (e.g. `on_hold` with the default cycle) move into it from the start.
#[must_use]
pub fn next_in_cycle(status: TaskStatus, cycle: &[TaskStatus]) -> TaskStatus {
    if let Some(idx) = cycle.iter().position(|s| *s == status) {
        return cycle.get(idx + 1).copied().unwrap_or(TaskStatus::Todo);
    }
    // Not on the cycle (todo, on_hold, done without a "done" entry…).
    if status == TaskStatus::Todo {
        return cycle.first().copied().unwrap_or(TaskStatus::Todo);
    }
    cycle.first().copied().unwrap_or(TaskStatus::Todo)
}

// ---------------------------------------------------------------------------
// Priority emoji ↔ level
// ---------------------------------------------------------------------------

/// Priority emoji → level. Canonical set only (ADR-040 §2.3). Delegates to
/// the enum's own mapping (`basalt-types`) so one lookup serves both crates.
#[must_use]
pub fn priority_from_emoji(emoji: &str) -> Option<TaskPriority> {
    TaskPriority::from_emoji(emoji)
}

/// Level → canonical priority emoji (`None` for the default level).
#[must_use]
pub fn priority_emoji(priority: TaskPriority) -> Option<&'static str> {
    match priority {
        TaskPriority::Highest => Some(PRIORITY_HIGHEST),
        TaskPriority::High => Some(PRIORITY_HIGH),
        TaskPriority::Medium => Some(PRIORITY_MEDIUM),
        TaskPriority::Low => Some(PRIORITY_LOW),
        TaskPriority::Lowest => Some(PRIORITY_LOWEST),
        TaskPriority::None => None,
    }
}

/// Priority wire name → level.
#[must_use]
pub fn priority_from_name(name: &str) -> Option<TaskPriority> {
    match name {
        "highest" => Some(TaskPriority::Highest),
        "high" => Some(TaskPriority::High),
        "medium" => Some(TaskPriority::Medium),
        "none" => Some(TaskPriority::None),
        "low" => Some(TaskPriority::Low),
        "lowest" => Some(TaskPriority::Lowest),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Signifier parsing (line-level, first-wins)
// ---------------------------------------------------------------------------

/// Parsed signifiers from a task line (borrows from the source line).
/// Tags are stored **without** the leading `#` — the same convention as the
/// scanner and the query engine.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Signifiers<'a> {
    /// All non-signifier words, in source order, single-space separated —
    /// signifier *values* excluded because their arms consume them. This is
    /// the full description: a task line may carry prose both before and
    /// after its signifiers (`Ship 🔺 v2 now`), and a round-trip that
    /// truncated at the first signifier silently dropped the tail.
    pub description: String,
    pub priority: Option<TaskPriority>,
    pub created: Option<&'a str>,
    pub due: Option<&'a str>,
    pub scheduled: Option<&'a str>,
    pub start: Option<&'a str>,
    pub done: Option<&'a str>,
    pub cancelled: Option<&'a str>,
    /// Rule text (e.g. "every week on Monday") — owned because it is the
    /// join of several source tokens in the separated form (`🔁 every week`).
    pub recurrence: Option<String>,
    /// Whether the rule carried a trailing "when done" suffix — the flag
    /// `TaskData` (and the fused scanner) carry, so the edit modal can show
    /// it instead of silently dropping it.
    pub recurrence_when_done: bool,
    pub id: Option<&'a str>,
    pub depends_on: Vec<&'a str>,
    pub on_completion: Option<&'a str>,
    pub tags: Vec<&'a str>,
}

/// A whitespace-delimited token that begins a signifier — bounds recurrence
/// absorption and the description prefix ("every week on Monday" stays one
/// rule; "#tag" after it does not).
#[must_use]
pub fn is_signifier_token(t: &str) -> bool {
    signifier_emoji(t).is_some()
}
/// first-wins and only the first date per kind survives — matching the
/// fused scanner in `basalt-parser::task_scan`. Both glued (`📅2024-01-07`)
/// and separated (`📅 2024-01-07`) value forms are accepted.
#[must_use]
pub fn parse_signifiers(desc: &str) -> Signifiers<'_> {
    let mut out = Signifiers::default();

    let tokens: Vec<&str> = desc.split_whitespace().collect();
    let mut i = 0;
    while i < tokens.len() {
        let token = tokens[i];
        match signifier_emoji(token) {
            // Priority — first wins; a glued suffix stays in the description.
            Some(emoji) if is_priority_emoji(emoji) => {
                if out.priority.is_none() {
                    out.priority = priority_from_emoji(emoji);
                }
                let glued = token.strip_prefix(emoji).unwrap_or("");
                if !glued.is_empty() {
                    push_description(&mut out.description, glued);
                }
                i += 1;
            }
            // Dates — glued value, or the next token when it is ISO.
            Some(emoji) if is_date_emoji(emoji) => {
                let glued = token.strip_prefix(emoji).unwrap_or("");
                let (value, consumed) = if glued.len() >= 10 && is_iso_date(&glued[..10]) {
                    if glued.len() > 10 {
                        push_description(&mut out.description, &glued[10..]);
                    }
                    (&glued[..10], 1)
                } else if !glued.is_empty() {
                    push_description(&mut out.description, glued);
                    ("", 1)
                } else if tokens.get(i + 1).is_some_and(|t| is_iso_date(t)) {
                    (tokens[i + 1], 2)
                } else {
                    ("", 1)
                };
                if !value.is_empty() {
                    let slot: &mut Option<&str> = match emoji {
                        DATE_CREATED => &mut out.created,
                        DATE_DUE => &mut out.due,
                        DATE_SCHEDULED => &mut out.scheduled,
                        DATE_START => &mut out.start,
                        DATE_DONE => &mut out.done,
                        DATE_CANCELLED => &mut out.cancelled,
                        _ => unreachable!("date emoji checked by caller"),
                    };
                    if slot.is_none() {
                        *slot = Some(value);
                    }
                }
                i += consumed;
            }
            // Recurrence — rule text up to the next signifier token. A
            // trailing "when done" suffix is flagged separately, exactly as
            // the fused scanner does (`apply_recurrence`).
            Some(emoji) if emoji == RECURRENCE => {
                if out.recurrence.is_none() {
                    let mut recurrence = String::new();
                    let glued = token.strip_prefix(RECURRENCE).unwrap_or("");
                    if !glued.is_empty() {
                        recurrence.push_str(glued);
                    }
                    let mut j = i + 1;
                    while j < tokens.len() && !is_signifier_token(tokens[j]) {
                        if !recurrence.is_empty() {
                            recurrence.push(' ');
                        }
                        recurrence.push_str(tokens[j]);
                        j += 1;
                    }
                    if !recurrence.is_empty() {
                        let (rule, when_done) = match recurrence.strip_suffix("when done") {
                            Some(base) => (base.trim_end(), true),
                            None => (recurrence.as_str(), false),
                        };
                        out.recurrence = Some(rule.to_string());
                        out.recurrence_when_done = when_done;
                    }
                    i = j;
                } else {
                    // Later recurrence tokens are consumed silently, like
                    // the fused scanner drops their rule text.
                    let mut j = i + 1;
                    while j < tokens.len() && !is_signifier_token(tokens[j]) {
                        j += 1;
                    }
                    i = j;
                }
            }
            // 🆔 / 🏁 — single value token (glued or the next token).
            Some(emoji) if emoji == TASK_ID || emoji == ON_COMPLETION => {
                let slot = if emoji == TASK_ID {
                    &mut out.id
                } else {
                    &mut out.on_completion
                };
                let glued = token.strip_prefix(emoji).unwrap_or("");
                let (value, consumed) = if !glued.is_empty() {
                    (glued, 1)
                } else {
                    match tokens.get(i + 1) {
                        Some(next) => (*next, 2),
                        None => ("", 1),
                    }
                };
                if slot.is_none() && !value.is_empty() {
                    *slot = Some(value);
                }
                i += consumed;
            }
            // ⛔ — value token(s); repeatable.
            Some(emoji) if emoji == DEPENDS_ON => {
                let glued = token.strip_prefix(DEPENDS_ON).unwrap_or("");
                if !glued.is_empty() {
                    out.depends_on.push(glued);
                    i += 1;
                } else if let Some(next) = tokens.get(i + 1) {
                    out.depends_on.push(next);
                    i += 2;
                } else {
                    i += 1;
                }
            }
            // #tag — stored without the '#' and terminated at the shared
            // boundary (`basalt-types::tag::tag_name_after_hash`), so
            // `#tag.` yields `tag` exactly like the fused scanner.
            // Whatever follows the boundary (the '.' in `#hex.`) stays in
            // the description, matching the scanner's leftover runs.
            Some(emoji) if emoji == TAG => {
                let (name, rest) = split_tag_token(token);
                if !name.is_empty() {
                    out.tags.push(name);
                }
                push_description(&mut out.description, rest);
                i += 1;
            }
            // Plain word — part of the description. Signifier values never
            // reach here: their arms consumed them above.
            _ => {
                push_description(&mut out.description, token);
                i += 1;
            }
        }
    }
    out
}

/// The signifier a token starts with, at a word boundary. Returns the
/// emoji text (`"#"` for tags) or `None` for plain words.
fn signifier_emoji(token: &str) -> Option<&'static str> {
    let first = *token.as_bytes().first()?;
    if first < 0x80 {
        return (first == b'#').then_some(TAG);
    }
    SIGNIFIER_EMOJIS
        .iter()
        .copied()
        .find(|emoji| token.starts_with(emoji))
}

const TAG: &str = "#";

/// Split a `#tag` token into its tag name and the remainder that follows
/// the shared boundary rule (`#hex.` → `("hex", ".")`). An empty name means
/// the token was not a tag (`#` alone, or `#` followed by punctuation).
fn split_tag_token(token: &str) -> (&str, &str) {
    let after = token.strip_prefix(TAG).unwrap_or(token);
    let name = basalt_types::tag::tag_name_after_hash(after.as_bytes());
    // Safe: the boundary rule only advances over ASCII/complete-char bytes,
    // so the cut is a char boundary.
    let name = std::str::from_utf8(name).unwrap_or("");
    (name, &after[name.len()..])
}

/// Append a description word with a single-space separator (the same
/// whitespace collapse the fused scanner applies to its runs).
fn push_description(description: &mut String, word: &str) {
    if word.is_empty() {
        return;
    }
    if !description.is_empty() {
        description.push(' ');
    }
    description.push_str(word);
}

fn is_priority_emoji(emoji: &str) -> bool {
    matches!(
        emoji,
        PRIORITY_HIGHEST | PRIORITY_HIGH | PRIORITY_MEDIUM | PRIORITY_LOW | PRIORITY_LOWEST
    )
}

fn is_date_emoji(emoji: &str) -> bool {
    matches!(
        emoji,
        DATE_CREATED | DATE_DUE | DATE_SCHEDULED | DATE_START | DATE_DONE | DATE_CANCELLED
    )
}

/// `YYYY-MM-DD` (strict, calendar-valid).
fn is_iso_date(s: &str) -> bool {
    chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok()
}

/// Owned, IPC-ready projection of [`Signifiers`] — the wire shape used by
/// the host task command layer (single definition: field names and value
/// forms live here, not mirrored in the app crate). All date/id/text fields
/// are plain strings; priority serializes as its canonical name.
#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq, ts_rs::TS)]
pub struct OwnedSignifiers {
    pub priority: Option<String>,
    pub created: Option<String>,
    pub due: Option<String>,
    pub scheduled: Option<String>,
    pub start: Option<String>,
    pub done: Option<String>,
    pub cancelled: Option<String>,
    pub recurrence: Option<String>,
    pub id: Option<String>,
    pub depends_on: Vec<String>,
    pub on_completion: Option<String>,
    pub tags: Vec<String>,
}

impl Signifiers<'_> {
    /// Project the borrowed signifiers into the owned IPC shape.
    #[must_use]
    pub fn to_owned_signifiers(&self) -> OwnedSignifiers {
        OwnedSignifiers {
            priority: self.priority.map(|p| p.name().to_string()),
            created: self.created.map(String::from),
            due: self.due.map(String::from),
            scheduled: self.scheduled.map(String::from),
            start: self.start.map(String::from),
            done: self.done.map(String::from),
            cancelled: self.cancelled.map(String::from),
            recurrence: self.recurrence.clone(),
            id: self.id.map(String::from),
            depends_on: self.depends_on.iter().map(|s| s.to_string()).collect(),
            on_completion: self.on_completion.map(String::from),
            tags: self.tags.iter().map(|s| s.to_string()).collect(),
        }
    }
}

#[cfg(test)]
mod tests {

    use super::*;

    #[test]
    fn status_round_trip_covers_all_symbols() {
        for (c, expected) in [
            (' ', TaskStatus::Todo),
            ('/', TaskStatus::InProgress),
            ('?', TaskStatus::OnHold),
            ('x', TaskStatus::Done),
            ('X', TaskStatus::Done),
            ('-', TaskStatus::Cancelled),
        ] {
            assert_eq!(status_from_symbol(c), expected);
            assert_eq!(status_symbol(expected), if c == 'X' { 'x' } else { c });
        }
    }

    #[test]
    fn unknown_symbol_maps_to_todo() {
        assert_eq!(status_from_symbol('z'), TaskStatus::Todo);
    }

    #[test]
    fn status_names_are_snake_case() {
        assert_eq!(status_from_name("todo"), Some(TaskStatus::Todo));
        assert_eq!(
            status_from_name("in_progress"),
            Some(TaskStatus::InProgress)
        );
        assert_eq!(status_from_name("on_hold"), Some(TaskStatus::OnHold));
        assert_eq!(status_from_name("done"), Some(TaskStatus::Done));
        assert_eq!(status_from_name("cancelled"), Some(TaskStatus::Cancelled));
        assert_eq!(status_from_name("inprogress"), None); // the old Debug-derived bug
        assert_eq!(status_from_name("onhold"), None);
    }

    #[test]
    fn cycle_matches_settings_default() {
        let cycle = DEFAULT_STATUS_CYCLE;
        assert_eq!(
            next_in_cycle(TaskStatus::Todo, cycle),
            TaskStatus::InProgress
        );
        assert_eq!(
            next_in_cycle(TaskStatus::InProgress, cycle),
            TaskStatus::Done
        );
        assert_eq!(next_in_cycle(TaskStatus::Done, cycle), TaskStatus::Todo);
    }

    #[test]
    fn cycle_with_done_only_skips_in_progress() {
        let cycle = [TaskStatus::Done];
        assert_eq!(next_in_cycle(TaskStatus::Todo, &cycle), TaskStatus::Done);
        assert_eq!(next_in_cycle(TaskStatus::Done, &cycle), TaskStatus::Todo);
        // In-progress tasks fall into the cycle from the start.
        assert_eq!(
            next_in_cycle(TaskStatus::InProgress, &cycle),
            TaskStatus::Done
        );
    }

    #[test]
    fn priority_round_trip_is_first_wins() {
        assert_eq!(priority_from_emoji("🔺"), Some(TaskPriority::Highest));
        assert_eq!(priority_emoji(TaskPriority::Highest), Some("🔺"));
        assert_eq!(priority_emoji(TaskPriority::None), None);
        // First-wins, matching the scanner: later emoji do not override.
        let sigs = parse_signifiers("a 🔽 b 🔺");
        assert_eq!(sigs.priority, Some(TaskPriority::Low));
    }

    #[test]
    fn parses_full_signifier_set_first_wins() {
        let sigs = parse_signifiers(
            "Fix bug ⏫ 📅2024-01-07 📅2024-02-01 ⏳2024-01-05 🛫2024-01-01 \
             🔁every 2 weeks on Friday 🆔task-1 ⛔build-3 🏁keep #work #urgent",
        );
        assert_eq!(sigs.priority, Some(TaskPriority::High));
        assert_eq!(sigs.due, Some("2024-01-07")); // first date wins
        assert_eq!(sigs.scheduled, Some("2024-01-05"));
        assert_eq!(sigs.start, Some("2024-01-01"));
        assert_eq!(sigs.recurrence.as_deref(), Some("every 2 weeks on Friday"));
        assert_eq!(sigs.id, Some("task-1"));
        assert_eq!(sigs.depends_on, vec!["build-3"]);
        assert_eq!(sigs.on_completion, Some("keep"));
        assert_eq!(sigs.tags, vec!["work", "urgent"]); // no '#' prefix
    }

    #[test]
    fn done_and_cancelled_dates_and_recurrence_absorption() {
        let sigs = parse_signifiers("Ship ✅ 2024-01-07 ❌ 2024-01-06 🔁every day");
        assert_eq!(sigs.done, Some("2024-01-07"));
        assert_eq!(sigs.cancelled, Some("2024-01-06"));
        assert_eq!(sigs.recurrence.as_deref(), Some("every day"));
    }

    #[test]
    fn non_signifier_words_stay_descriptive() {
        let sigs = parse_signifiers("plain text 🔺 high priority");
        assert_eq!(sigs.priority, Some(TaskPriority::Highest));
        // parse_signifiers does not compute the description — line.rs does.
        assert!(sigs.tags.is_empty());
        assert_eq!(sigs.due, None);
    }

    #[test]
    fn legacy_tokens_are_not_recognized() {
        // Fabricated tokens were removed (roadmap §2.2) — they parse as
        // plain text, not priorities.
        let sigs = parse_signifiers("🔴 p1 🟡 p2");
        assert_eq!(sigs.priority, None);
    }
}
