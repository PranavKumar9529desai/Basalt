use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use crate::{CompactString, InlineFields, StringList};
/// Canonical task-signifier emoji (ADR-040 §2.1) — the single Rust source
/// of truth. The fused scanner (`basalt-parser::task_scan`) and the
/// line-level grammar (`basalt-task`) both import these instead of
/// re-declaring them; the (unshareable) TS mirror lives in
/// `packages/editor/src/input/task-signifiers.ts`.
pub const PRIORITY_HIGHEST: &str = "🔺";
pub const PRIORITY_HIGH: &str = "⏫";
pub const PRIORITY_MEDIUM: &str = "🔼";
pub const PRIORITY_LOW: &str = "🔽";
pub const PRIORITY_LOWEST: &str = "⏬";
pub const DATE_START: &str = "🛫";
pub const DATE_DUE: &str = "📅";
pub const DATE_SCHEDULED: &str = "⏳";
pub const DATE_CREATED: &str = "➕";
pub const DATE_DONE: &str = "✅";
pub const DATE_CANCELLED: &str = "❌";
pub const RECURRENCE: &str = "🔁";
pub const TASK_ID: &str = "🆔";
pub const DEPENDS_ON: &str = "⛔";
pub const ON_COMPLETION: &str = "🏁";

/// All 15 signifiers in one array — the iteration surface for
/// "which signifier is at this position" checks.
pub const SIGNIFIER_EMOJIS: &[&str] = &[
    PRIORITY_HIGHEST,
    PRIORITY_HIGH,
    PRIORITY_MEDIUM,
    PRIORITY_LOW,
    PRIORITY_LOWEST,
    DATE_START,
    DATE_DUE,
    DATE_SCHEDULED,
    DATE_CREATED,
    DATE_DONE,
    DATE_CANCELLED,
    RECURRENCE,
    TASK_ID,
    DEPENDS_ON,
    ON_COMPLETION,
];

/// The tag signifier (the only non-emoji signifier).
pub const TAG: char = '#';

/// Whether a byte can be part of a tag name. Nested tags (`#a/b`) keep the
/// slash; hex colors and all-digit tokens are accepted — whether they
/// display as tags is the UI's call. Trailing punctuation (`.` `,` `;` …)
/// terminates the name and stays in the description.
///
/// THE single authority for the tag-token boundary, shared by
/// `basalt-parser`'s byte scanner and `basalt-task`'s line parser so
/// `#tag.` yields `tag` in both.
#[must_use]
pub const fn is_tag_name_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-' || b == b'/' || b > 127
}

/// Tag name from the slice starting right after `#`. Empty when nothing
/// follows the `#` that can start a name.
#[must_use]
pub fn tag_name_after_hash(bytes: &[u8]) -> &[u8] {
    let mut end = 0;
    while end < bytes.len() && is_tag_name_byte(bytes[end]) {
        end += 1;
    }
    &bytes[..end]
}

// ---------------------------------------------------------------------------
// Task marker validation — shared between basalt-parser and basalt-task
// ---------------------------------------------------------------------------

/// Whether `b` can start a task list marker: `-`, `*`, or a digit (for `N.`).
/// This is the single authority for the marker set (ADR-040 §2.1).
#[must_use]
pub const fn is_task_marker_start(b: u8) -> bool {
    matches!(b, b'-' | b'*' | b'0'..=b'9')
}

/// Validate a task marker at `marker_idx` given the line's `content_start`
/// (the first non-indent/blockquote byte). Returns `true` if the marker is
/// `-`/`*` at `content_start`, or a numbered list `N.` where the digits
/// start at `content_start`.
///
/// THE single authority for the marker rule, shared by `basalt-parser`'s
/// `is_task_checkbox` and `basalt-task`'s `is_valid_task_marker` so the
/// accepted marker set cannot drift.
#[must_use]
pub fn is_valid_task_marker(bytes: &[u8], marker_idx: usize, content_start: usize) -> bool {
    let marker = bytes[marker_idx];
    match marker {
        b'-' | b'*' => marker_idx == content_start,
        b'.' => {
            // Numbered list: walk back from the '.' to find the digit start.
            let mut k = marker_idx;
            while k > content_start && bytes[k - 1].is_ascii_digit() {
                k -= 1;
            }
            // The number must start right at content_start (e.g., "1. ", "10. ").
            k == content_start
        }
        _ => false,
    }
}

/// Checkbox status type of a task line (ADR-040 §2.2), derived from the
/// character between `[` and `]`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    #[default]
    Todo,
    InProgress,
    OnHold,
    Done,
    Cancelled,
    /// Checkbox-like content that is not a task. Not emitted by the Phase 1
    /// scanner; reserved for the query engine.
    NonTask,
}

/// Priority level of a task, from an inline emoji signifier (ADR-040 §2.3).
/// Defaults to `None` when no priority emoji is present.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskPriority {
    Highest,
    High,
    Medium,
    #[default]
    None,
    Low,
    Lowest,
}

impl TaskStatus {
    /// Wire/display name (matches the serde `snake_case` rename, NOT the
    /// `Debug` spelling — `InProgress`/`OnHold` debug to "inprogress"/
    /// "onhold", which is the status-filter bug this method exists to fix).
    #[must_use]
    pub const fn name(&self) -> &'static str {
        match self {
            Self::Todo => "todo",
            Self::InProgress => "in_progress",
            Self::OnHold => "on_hold",
            Self::Done => "done",
            Self::Cancelled => "cancelled",
            Self::NonTask => "non_task",
        }
    }

    /// Checkbox character → status (ADR-040 §2.2). Unknown symbols map to
    /// `Todo`. THE single authority: `basalt-parser`'s byte scanner and
    /// `basalt-task`'s line parser both delegate here, so the status map
    /// cannot drift between the two task grammars.
    #[must_use]
    pub const fn from_checkbox_char(c: char) -> Self {
        match c {
            '/' => Self::InProgress,
            '?' => Self::OnHold,
            'x' | 'X' => Self::Done,
            '-' => Self::Cancelled,
            _ => Self::Todo,
        }
    }
}

impl TaskPriority {
    /// Wire/display name (matches the serde `snake_case` rename).
    #[must_use]
    pub const fn name(&self) -> &'static str {
        match self {
            Self::Highest => "highest",
            Self::High => "high",
            Self::Medium => "medium",
            Self::None => "none",
            Self::Low => "low",
            Self::Lowest => "lowest",
        }
    }

    /// Stable numeric rank, 0 (highest) → 5 (lowest). Used for sorting and
    /// the urgency score.
    #[must_use]
    pub const fn numeric(&self) -> u8 {
        match self {
            Self::Highest => 0,
            Self::High => 1,
            Self::Medium => 2,
            Self::None => 3,
            Self::Low => 4,
            Self::Lowest => 5,
        }
    }

    /// Map a priority emoji signifier to its level.
    #[must_use]
    pub fn from_emoji(emoji: &str) -> Option<Self> {
        match emoji {
            PRIORITY_HIGHEST => Some(Self::Highest),
            PRIORITY_HIGH => Some(Self::High),
            PRIORITY_MEDIUM => Some(Self::Medium),
            PRIORITY_LOW => Some(Self::Low),
            PRIORITY_LOWEST => Some(Self::Lowest),
            _ => None,
        }
    }
}

/// A single task extracted from a markdown checkbox line.
///
/// Parsed by `basalt-parser::task_scan` during the ADR-034 metadata scan;
/// stored in `FileMetadata.tasks` alongside tags, links, and headings.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct TaskData {
    /// 1-indexed line number in the source file.
    pub line: u32,

    /// Task description with signifiers and their values stripped,
    /// whitespace-collapsed and trimmed.
    pub description: String,

    /// Checkbox status type derived from the character between `[` and `]`.
    pub status: TaskStatus,

    /// Priority level from the first priority emoji signifier.
    pub priority: TaskPriority,

    /// Dates extracted from signifiers. `None` when not present.
    pub created: Option<NaiveDate>,
    pub scheduled: Option<NaiveDate>,
    pub start: Option<NaiveDate>,
    pub due: Option<NaiveDate>,
    pub done: Option<NaiveDate>,
    pub cancelled: Option<NaiveDate>,

    /// Recurrence rule text after `🔁`, e.g. "every week on Monday".
    /// Stored verbatim; parsed by the recurrence engine on completion
    /// (Phase 2).
    pub recurrence: Option<String>,

    /// Whether the recurrence timing is "when done" (completion date) instead
    /// of the reference date.
    pub recurrence_when_done: bool,

    /// Tags found on the task line (e.g. `#work`, `#urgent`).
    pub tags: StringList,

    /// Task ID from `🆔`, for dependency tracking.
    pub id: Option<String>,

    /// Task IDs this task depends on, from `⛔` signifiers.
    pub depends_on: Vec<String>,

    /// On-completion action from `🏁` ("keep" | "delete").
    pub on_completion: Option<Box<str>>,

    /// DataView-facing fields, boxed to keep `TaskData` at its 160-byte
    /// cache/memory budget (most callers only need the core task columns).
    #[serde(default)]
    pub extra: Option<Box<TaskViewData>>,
}

/// Task fields needed only by DataView-style queries and section metadata.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct TaskViewData {
    /// Heading section containing the task (nearest preceding ATX heading),
    /// used by DQL `section` / `meta(section)`.
    pub section: Option<CompactString>,

    /// Inline fields written on the task line (`[key:: value]`), scoped to the
    /// task. DataView surfaces these as task fields (`p`, `annotation`, ...).
    pub inline_fields: InlineFields,

    /// Leading indentation in columns (tabs count as 4), used to derive
    /// `fully_completed` from nested subtasks.
    pub indent: u16,

    /// Task is complete and every nested subtask is complete. Derived after
    /// the scan; equals `completed` for flat task lists.
    pub fully_completed: bool,
}

impl TaskData {
    pub fn section(&self) -> Option<&str> {
        self.extra
            .as_ref()
            .and_then(|extra| extra.section.as_deref())
    }

    pub fn inline_fields(&self) -> &[(CompactString, CompactString)] {
        self.extra
            .as_ref()
            .map_or(&[], |extra| extra.inline_fields.as_slice())
    }

    pub fn indent(&self) -> u16 {
        self.extra.as_ref().map_or(0, |extra| extra.indent)
    }

    pub fn fully_completed(&self) -> bool {
        self.extra
            .as_ref()
            .is_some_and(|extra| extra.fully_completed)
    }

    /// Mutable access, creating the boxed view data on first write.
    pub fn extra_mut(&mut self) -> &mut TaskViewData {
        self.extra.get_or_insert_with(Default::default)
    }

    /// Whether this task counts as done for query filtering.
    #[must_use]
    pub fn is_done(&self) -> bool {
        matches!(
            self.status,
            TaskStatus::Done | TaskStatus::Cancelled | TaskStatus::NonTask
        )
    }

    /// DataView `completed`: the checkbox is checked with `x`/`X` (cancelled
    /// and non-task markers are not "completed").
    #[must_use]
    pub fn completed(&self) -> bool {
        matches!(self.status, TaskStatus::Done)
    }

    /// DataView `checked`: any status other than the empty `[ ]` marker.
    #[must_use]
    pub fn checked(&self) -> bool {
        !matches!(self.status, TaskStatus::Todo)
    }

    /// Whether this task matches the `not done` filter.
    #[must_use]
    pub fn is_todo(&self) -> bool {
        matches!(
            self.status,
            TaskStatus::Todo | TaskStatus::InProgress | TaskStatus::OnHold
        )
    }

    /// The "happens" date — earliest of due, scheduled, start.
    #[must_use]
    pub fn happens(&self) -> Option<NaiveDate> {
        self.due.or(self.scheduled).or(self.start)
    }

    /// The next checkbox character when the task is toggled forward.
    #[must_use]
    pub fn next_status_symbol(&self) -> char {
        match self.status {
            TaskStatus::Todo => '/',
            TaskStatus::InProgress => 'x',
            TaskStatus::OnHold => 'x',
            TaskStatus::Done => ' ',
            TaskStatus::Cancelled => ' ',
            TaskStatus::NonTask => ' ',
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{TaskPriority, TaskStatus};
    use chrono::NaiveDate;

    /// Task lists live inside `FileMetadata`, so this rides along in every
    /// note's footprint (ADR-079).
    #[test]
    fn task_data_stays_160_bytes() {
        assert_eq!(std::mem::size_of::<super::TaskData>(), 160);
    }

    #[test]
    fn priority_rank_order_matches_display_levels() {
        assert_eq!(TaskPriority::Highest.numeric(), 0);
        assert_eq!(TaskPriority::High.numeric(), 1);
        assert_eq!(TaskPriority::Medium.numeric(), 2);
        assert_eq!(TaskPriority::None.numeric(), 3);
        assert_eq!(TaskPriority::Low.numeric(), 4);
        assert_eq!(TaskPriority::Lowest.numeric(), 5);
    }

    #[test]
    fn priority_from_emoji_covers_all_levels() {
        assert_eq!(TaskPriority::from_emoji("🔺"), Some(TaskPriority::Highest));
        assert_eq!(TaskPriority::from_emoji("⏫"), Some(TaskPriority::High));
        assert_eq!(TaskPriority::from_emoji("🔼"), Some(TaskPriority::Medium));
        assert_eq!(TaskPriority::from_emoji("🔽"), Some(TaskPriority::Low));
        assert_eq!(TaskPriority::from_emoji("⏬"), Some(TaskPriority::Lowest));
        assert_eq!(TaskPriority::from_emoji("🚀"), None);
    }

    #[test]
    fn status_classification_matches_query_semantics() {
        let done = task(TaskStatus::Done);
        let cancelled = task(TaskStatus::Cancelled);
        let todo = task(TaskStatus::Todo);
        let in_progress = task(TaskStatus::InProgress);

        assert!(done.is_done() && !done.is_todo());
        assert!(cancelled.is_done());
        assert!(todo.is_todo() && !todo.is_done());
        assert!(in_progress.is_todo());
    }

    #[test]
    fn happens_uses_due_then_scheduled_then_start() {
        let mut t = task(TaskStatus::Todo);
        let due = NaiveDate::from_ymd_opt(2024, 1, 7).unwrap();
        let scheduled = NaiveDate::from_ymd_opt(2024, 1, 5).unwrap();
        let start = NaiveDate::from_ymd_opt(2024, 1, 1).unwrap();

        t.due = Some(due);
        t.scheduled = Some(scheduled);
        t.start = Some(start);
        assert_eq!(t.happens(), Some(due));

        t.due = None;
        assert_eq!(t.happens(), Some(scheduled));

        t.scheduled = None;
        assert_eq!(t.happens(), Some(start));

        t.start = None;
        assert_eq!(t.happens(), None);
    }

    #[test]
    fn next_symbol_cycles_through_statuses() {
        assert_eq!(task(TaskStatus::Todo).next_status_symbol(), '/');
        assert_eq!(task(TaskStatus::InProgress).next_status_symbol(), 'x');
        assert_eq!(task(TaskStatus::OnHold).next_status_symbol(), 'x');
        assert_eq!(task(TaskStatus::Done).next_status_symbol(), ' ');
        assert_eq!(task(TaskStatus::Cancelled).next_status_symbol(), ' ');
    }

    #[test]
    fn task_data_default_has_expected_defaults() {
        let d = super::TaskData::default();
        assert_eq!(d.line, 0);
        assert_eq!(d.description, "");
        assert_eq!(d.status, TaskStatus::Todo);
        assert_eq!(d.priority, TaskPriority::None);
        assert!(d.tags.is_empty());
        assert!(!d.recurrence_when_done);
    }

    fn task(status: TaskStatus) -> super::TaskData {
        super::TaskData {
            line: 1,
            status,
            ..Default::default()
        }
    }
}
