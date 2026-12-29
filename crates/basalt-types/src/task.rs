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

/// On-completion action from `🏁` (`keep` | `delete`), a 1-byte enum so the
/// common core of `TaskData` stays compact. Unknown spellings are preserved
/// as `Other` for forward compatibility.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskOnCompletion {
    #[default]
    Keep,
    Delete,
    Other,
}

impl TaskOnCompletion {
    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "keep" => Some(Self::Keep),
            "delete" => Some(Self::Delete),
            _ => Some(Self::Other),
        }
    }

    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Keep => "keep",
            Self::Delete => "delete",
            Self::Other => "other",
        }
    }
}

/// Cold task fields boxed out of the hot [`TaskData`] core: dates, recurrence,
/// dependency identity and completion action. Most tasks carry none of these,
/// so keeping them behind one optional box halves the per-task footprint.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct TaskExtras {
    pub created: Option<NaiveDate>,
    pub scheduled: Option<NaiveDate>,
    pub start: Option<NaiveDate>,
    pub due: Option<NaiveDate>,
    pub done: Option<NaiveDate>,
    pub cancelled: Option<NaiveDate>,
    pub recurrence: Option<String>,
    pub recurrence_when_done: bool,
    pub id: Option<String>,
    pub depends_on: Vec<String>,
    pub on_completion: Option<TaskOnCompletion>,
}

/// A single task extracted from a markdown checkbox line.
///
/// Parsed by `basalt-parser::task_scan` during the ADR-012 metadata scan;
/// stored in `FileMetadata.tasks` alongside tags, links, and headings.
#[derive(Debug, Clone, Default)]
pub struct TaskData {
    /// Task description with signifiers and their values stripped,
    /// whitespace-collapsed and trimmed.
    pub description: String,

    /// Tags found on the task line (e.g. `#work`, `#urgent`).
    pub tags: StringList,

    /// DataView-facing fields, boxed to keep `TaskData` compact.
    pub extra: Option<Box<TaskViewData>>,

    /// Cold fields: dates, recurrence, IDs/dependencies, completion action.
    pub cold: Option<Box<TaskExtras>>,

    /// 1-indexed line number in the source file.
    pub line: u32,

    /// Checkbox status type derived from the character between `[` and `]`.
    pub status: TaskStatus,

    /// Priority level from the first priority emoji signifier.
    pub priority: TaskPriority,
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

    fn extras(&self) -> Option<&TaskExtras> {
        self.cold.as_deref()
    }

    /// Mutable cold extras, creating the box on first write.
    pub fn extras_mut(&mut self) -> &mut TaskExtras {
        self.cold.get_or_insert_with(Default::default)
    }

    pub fn created(&self) -> Option<NaiveDate> {
        self.extras().and_then(|e| e.created)
    }
    pub fn scheduled(&self) -> Option<NaiveDate> {
        self.extras().and_then(|e| e.scheduled)
    }
    pub fn start(&self) -> Option<NaiveDate> {
        self.extras().and_then(|e| e.start)
    }
    pub fn due(&self) -> Option<NaiveDate> {
        self.extras().and_then(|e| e.due)
    }
    pub fn done(&self) -> Option<NaiveDate> {
        self.extras().and_then(|e| e.done)
    }
    pub fn cancelled(&self) -> Option<NaiveDate> {
        self.extras().and_then(|e| e.cancelled)
    }
    pub fn recurrence(&self) -> Option<&str> {
        self.extras().and_then(|e| e.recurrence.as_deref())
    }
    pub fn recurrence_when_done(&self) -> bool {
        self.extras().is_some_and(|e| e.recurrence_when_done)
    }
    pub fn id(&self) -> Option<&str> {
        self.extras().and_then(|e| e.id.as_deref())
    }
    pub fn depends_on(&self) -> &[String] {
        self.extras().map_or(&[], |e| e.depends_on.as_slice())
    }
    pub fn on_completion(&self) -> Option<TaskOnCompletion> {
        self.extras().and_then(|e| e.on_completion)
    }

    pub fn set_created(&mut self, date: Option<NaiveDate>) {
        self.extras_mut().created = date;
    }
    pub fn set_scheduled(&mut self, date: Option<NaiveDate>) {
        self.extras_mut().scheduled = date;
    }
    pub fn set_start(&mut self, date: Option<NaiveDate>) {
        self.extras_mut().start = date;
    }
    pub fn set_due(&mut self, date: Option<NaiveDate>) {
        self.extras_mut().due = date;
    }
    pub fn set_done(&mut self, date: Option<NaiveDate>) {
        self.extras_mut().done = date;
    }
    pub fn set_cancelled(&mut self, date: Option<NaiveDate>) {
        self.extras_mut().cancelled = date;
    }
    pub fn set_recurrence(&mut self, rule: impl Into<String>, when_done: bool) {
        let extras = self.extras_mut();
        extras.recurrence = Some(rule.into());
        extras.recurrence_when_done = when_done;
    }
    pub fn set_id(&mut self, id: impl Into<String>) {
        self.extras_mut().id = Some(id.into());
    }
    pub fn push_dependency(&mut self, dep: impl Into<String>) {
        self.extras_mut().depends_on.push(dep.into());
    }
    pub fn set_on_completion(&mut self, action: TaskOnCompletion) {
        self.extras_mut().on_completion = Some(action);
    }

    /// Builder: set the task's line number.
    #[must_use]
    pub fn with_line(mut self, line: u32) -> Self {
        self.line = line;
        self
    }
    #[must_use]
    pub fn with_due(mut self, due: Option<NaiveDate>) -> Self {
        self.set_due(due);
        self
    }
    #[must_use]
    pub fn with_scheduled(mut self, scheduled: Option<NaiveDate>) -> Self {
        self.set_scheduled(scheduled);
        self
    }
    #[must_use]
    pub fn with_start(mut self, start: Option<NaiveDate>) -> Self {
        self.set_start(start);
        self
    }
    #[must_use]
    pub fn with_created(mut self, created: Option<NaiveDate>) -> Self {
        self.set_created(created);
        self
    }
    #[must_use]
    pub fn with_recurrence(mut self, rule: impl Into<String>) -> Self {
        self.set_recurrence(rule, false);
        self
    }
    #[must_use]
    pub fn with_id(mut self, id: impl Into<String>) -> Self {
        self.set_id(id);
        self
    }
    #[must_use]
    pub fn with_depends_on<I, S>(mut self, deps: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let extras = self.extras_mut();
        extras.depends_on = deps.into_iter().map(Into::into).collect();
        self
    }
    #[must_use]
    pub fn with_on_completion(mut self, action: TaskOnCompletion) -> Self {
        self.set_on_completion(action);
        self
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
        self.due().or(self.scheduled()).or(self.start())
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

impl PartialEq for TaskData {
    fn eq(&self, other: &Self) -> bool {
        self.line == other.line
            && self.description == other.description
            && self.status == other.status
            && self.priority == other.priority
            && self.tags == other.tags
            && self.extra == other.extra
            && self.created() == other.created()
            && self.scheduled() == other.scheduled()
            && self.start() == other.start()
            && self.due() == other.due()
            && self.done() == other.done()
            && self.cancelled() == other.cancelled()
            && self.recurrence() == other.recurrence()
            && self.recurrence_when_done() == other.recurrence_when_done()
            && self.id() == other.id()
            && self.depends_on() == other.depends_on()
            && self.on_completion() == other.on_completion()
    }
}

#[derive(Serialize)]
struct TaskDataWireRef<'a> {
    line: u32,
    description: &'a str,
    status: TaskStatus,
    priority: TaskPriority,
    created: Option<NaiveDate>,
    scheduled: Option<NaiveDate>,
    start: Option<NaiveDate>,
    due: Option<NaiveDate>,
    done: Option<NaiveDate>,
    cancelled: Option<NaiveDate>,
    recurrence: Option<&'a str>,
    recurrence_when_done: bool,
    tags: &'a StringList,
    id: Option<&'a str>,
    depends_on: &'a [String],
    on_completion: Option<&'a str>,
    extra: Option<&'a TaskViewData>,
}

impl Serialize for TaskData {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        TaskDataWireRef {
            line: self.line,
            description: &self.description,
            status: self.status,
            priority: self.priority,
            created: self.created(),
            scheduled: self.scheduled(),
            start: self.start(),
            due: self.due(),
            done: self.done(),
            cancelled: self.cancelled(),
            recurrence: self.recurrence(),
            recurrence_when_done: self.recurrence_when_done(),
            tags: &self.tags,
            id: self.id(),
            depends_on: self.depends_on(),
            on_completion: self.on_completion().map(TaskOnCompletion::as_str),
            extra: self.extra.as_deref(),
        }
        .serialize(serializer)
    }
}

#[derive(Deserialize)]
struct TaskDataWire {
    line: u32,
    description: String,
    status: TaskStatus,
    priority: TaskPriority,
    created: Option<NaiveDate>,
    scheduled: Option<NaiveDate>,
    start: Option<NaiveDate>,
    due: Option<NaiveDate>,
    done: Option<NaiveDate>,
    cancelled: Option<NaiveDate>,
    recurrence: Option<String>,
    recurrence_when_done: bool,
    tags: StringList,
    id: Option<String>,
    depends_on: Vec<String>,
    on_completion: Option<Box<str>>,
    #[serde(default)]
    extra: Option<Box<TaskViewData>>,
}

impl<'de> Deserialize<'de> for TaskData {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let wire = TaskDataWire::deserialize(deserializer)?;
        let on_completion = wire
            .on_completion
            .as_deref()
            .map(|raw| TaskOnCompletion::parse(raw).unwrap_or_default());
        let cold = TaskExtras {
            created: wire.created,
            scheduled: wire.scheduled,
            start: wire.start,
            due: wire.due,
            done: wire.done,
            cancelled: wire.cancelled,
            recurrence: wire.recurrence,
            recurrence_when_done: wire.recurrence_when_done,
            id: wire.id,
            depends_on: wire.depends_on,
            on_completion,
        };
        let has_cold = cold.created.is_some()
            || cold.scheduled.is_some()
            || cold.start.is_some()
            || cold.due.is_some()
            || cold.done.is_some()
            || cold.cancelled.is_some()
            || cold.recurrence.is_some()
            || cold.recurrence_when_done
            || cold.id.is_some()
            || !cold.depends_on.is_empty()
            || cold.on_completion.is_some();
        Ok(TaskData {
            line: wire.line,
            description: wire.description,
            status: wire.status,
            priority: wire.priority,
            tags: wire.tags,
            extra: wire.extra,
            cold: has_cold.then(|| Box::new(cold)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{TaskPriority, TaskStatus};
    use chrono::NaiveDate;

    /// Task lists live inside `FileMetadata`, so this rides along in every
    /// note's footprint (ADR-052).
    #[test]
    fn task_data_stays_within_64_bytes() {
        assert!(
            std::mem::size_of::<super::TaskData>() <= 64,
            "TaskData grew to {} bytes",
            std::mem::size_of::<super::TaskData>()
        );
    }

    #[test]
    fn task_data_json_round_trips_with_cold_fields() {
        let task = super::TaskData {
            line: 2,
            description: "Ship".into(),
            status: TaskStatus::Done,
            priority: TaskPriority::High,
            tags: vec!["work".into()].into(),
            ..Default::default()
        }
        .with_created(Some(NaiveDate::from_ymd_opt(2024, 1, 1).unwrap()))
        .with_due(Some(NaiveDate::from_ymd_opt(2024, 1, 7).unwrap()))
        .with_recurrence("every week")
        .with_id("ship-1")
        .with_depends_on(["build-3"])
        .with_on_completion(super::TaskOnCompletion::Delete);
        let json = serde_json::to_value(&task).unwrap();
        assert_eq!(json["recurrence"], "every week");
        assert_eq!(json["id"], "ship-1");
        assert_eq!(json["depends_on"][0], "build-3");
        assert_eq!(json["on_completion"], "delete");
        let back: super::TaskData = serde_json::from_value(json).unwrap();
        assert_eq!(back, task);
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

        t.set_due(Some(due));
        t.set_scheduled(Some(scheduled));
        t.set_start(Some(start));
        assert_eq!(t.happens(), Some(due));

        t.set_due(None);
        assert_eq!(t.happens(), Some(scheduled));

        t.set_scheduled(None);
        assert_eq!(t.happens(), Some(start));

        t.set_start(None);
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
        assert!(!d.recurrence_when_done());
    }

    fn task(status: TaskStatus) -> super::TaskData {
        super::TaskData {
            line: 1,
            status,
            ..Default::default()
        }
    }
}
