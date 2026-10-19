use basalt_types::TaskData;
use chrono::NaiveDate;

use super::deps::TaskDepIndex;

pub(crate) fn contains_ignore_case(haystack: &str, needle: &str) -> bool {
    if haystack.is_ascii() && needle.is_ascii() {
        needle.is_empty()
            || (needle.len() <= haystack.len()
                && haystack
                    .as_bytes()
                    .windows(needle.len())
                    .any(|w| w.eq_ignore_ascii_case(needle.as_bytes())))
    } else {
        haystack.to_lowercase().contains(&needle.to_lowercase())
    }
}
pub(crate) fn equals_ignore_case(a: &str, b: &str) -> bool {
    if a.is_ascii() && b.is_ascii() {
        a.eq_ignore_ascii_case(b)
    } else {
        a.to_lowercase() == b.to_lowercase()
    }
}
pub(crate) fn priority_rank_from_name(name: &str) -> u8 {
    match name {
        "highest" => 0,
        "high" => 1,
        "medium" => 2,
        "none" => 3,
        "low" => 4,
        "lowest" => 5,
        _ => 3,
    }
}

pub(crate) enum TaskPredicate {
    And(Vec<Self>),
    Or(Vec<Self>),
    Not(Box<Self>),
    Leaf(Leaf),
}
pub(crate) enum Leaf {
    Status {
        op: StatusOp,
    },
    Priority {
        op: PriorityOp,
        rank: u8,
        name: String,
    },
    Date {
        field: DateField,
        op: DateOp,
        target: NaiveDate,
    },
    Text {
        field: TextField,
        op: TextOp,
        needle: String,
    },
    Tag {
        needle: String,
    },
    DependsOn {
        present: bool,
    },
    Recurrence {
        op: RecurrenceOp,
        needle: String,
    },
    Dependency {
        kind: DependencyKind,
        expected: bool,
    },
}
pub(crate) enum StatusOp {
    Done,
    NotDone,
    Equals(String),
    NotEquals(String),
}
pub(crate) enum PriorityOp {
    Equals,
    NotEquals,
    Above,
    Below,
}
pub(crate) enum DateField {
    Due,
    Scheduled,
    Start,
    Created,
    Happens,
}
pub(crate) enum DateOp {
    Equals,
    NotEquals,
    Before,
    OnOrBefore,
    After,
    OnOrAfter,
    Exists,
    IsEmpty,
}
pub(crate) enum TextField {
    Description,
    Path,
    Folder,
    Filename,
}
pub(crate) enum TextOp {
    Includes,
    Equals,
}
pub(crate) enum RecurrenceOp {
    Exists,
    IsEmpty,
    Includes,
}
pub(crate) enum DependencyKind {
    Blocked,
    Blocking,
}

impl TaskPredicate {
    pub(crate) fn matches(&self, path: &str, task: &TaskData, deps: Option<&TaskDepIndex>) -> bool {
        match self {
            Self::And(v) => v.iter().all(|p| p.matches(path, task, deps)),
            Self::Or(v) => v.iter().any(|p| p.matches(path, task, deps)),
            Self::Not(p) => !p.matches(path, task, deps),
            Self::Leaf(leaf) => match leaf {
                Leaf::Status { op } => match op {
                    StatusOp::Done => task.is_done(),
                    StatusOp::NotDone => task.is_todo(),
                    StatusOp::Equals(s) => task.status.name() == s,
                    StatusOp::NotEquals(s) => task.status.name() != s,
                },
                Leaf::Priority { op, rank, name } => match op {
                    PriorityOp::Equals => task.priority.name() == name,
                    PriorityOp::NotEquals => task.priority.name() != name,
                    PriorityOp::Above => task.priority.numeric() < *rank,
                    PriorityOp::Below => task.priority.numeric() > *rank,
                },
                Leaf::Date { field, op, target } => {
                    let value = match field {
                        DateField::Due => task.due,
                        DateField::Scheduled => task.scheduled,
                        DateField::Start => task.start,
                        DateField::Created => task.created,
                        DateField::Happens => task.happens(),
                    };
                    match (value, op) {
                        (None, DateOp::IsEmpty) => true,
                        (None, DateOp::Exists) => false,
                        (None, _) => false,
                        (Some(_), DateOp::Exists) => true,
                        (Some(_), DateOp::IsEmpty) => false,
                        (Some(d), DateOp::Equals) => d == *target,
                        (Some(d), DateOp::NotEquals) => d != *target,
                        (Some(d), DateOp::Before) => d < *target,
                        (Some(d), DateOp::OnOrBefore) => d <= *target,
                        (Some(d), DateOp::After) => d > *target,
                        (Some(d), DateOp::OnOrAfter) => d >= *target,
                    }
                }
                Leaf::Text { field, op, needle } => {
                    let value = match field {
                        TextField::Description => task.description.as_str(),
                        TextField::Path => path,
                        TextField::Folder => path.rfind('/').map(|i| &path[..i]).unwrap_or(""),
                        TextField::Filename => basalt_types::stem_of(path)
                            .unwrap_or_else(|| path.rsplit('/').next().unwrap_or(path)),
                    };
                    match op {
                        TextOp::Includes => contains_ignore_case(value, needle),
                        TextOp::Equals => equals_ignore_case(value, needle),
                    }
                }
                Leaf::Tag { needle } => task.tags.iter().any(|t| {
                    let t = t.trim_start_matches('#');
                    t == needle || (t.starts_with(needle) && t[needle.len()..].starts_with('/'))
                }),
                Leaf::DependsOn { present } => !task.depends_on.is_empty() == *present,
                Leaf::Recurrence { op, needle } => match op {
                    RecurrenceOp::Exists => task.recurrence.is_some(),
                    RecurrenceOp::IsEmpty => task.recurrence.is_none(),
                    RecurrenceOp::Includes => task
                        .recurrence
                        .as_deref()
                        .is_some_and(|r| contains_ignore_case(r, needle)),
                },
                Leaf::Dependency { kind, expected } => {
                    debug_assert!(deps.is_some(), "TaskPredicate::matches needs a dep index");
                    deps.is_some_and(|d| match kind {
                        DependencyKind::Blocked => d.is_blocked(task),
                        DependencyKind::Blocking => d.is_blocking(task),
                    }) == *expected
                }
            },
        }
    }
    pub(crate) fn needs_deps(&self) -> bool {
        match self {
            Self::And(v) | Self::Or(v) => v.iter().any(Self::needs_deps),
            Self::Not(p) => p.needs_deps(),
            Self::Leaf(Leaf::Dependency { .. }) => true,
            Self::Leaf(_) => false,
        }
    }
}
