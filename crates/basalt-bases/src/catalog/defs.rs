//! Static descriptor tables for the property catalog.
//! Row-source built-ins, file properties, task fields, read-only
//! internals and aggregates, kept apart from catalog construction.

use crate::catalog::PropertyGroup;
use crate::columns::ColumnKind;

pub(super) struct StaticDef {
    pub(super) id: &'static str,
    pub(super) label: &'static str,
    pub(super) kind: ColumnKind,
    pub(super) group: PropertyGroup,
    pub(super) icon: &'static str,
    pub(super) editable: bool,
}

const fn def(
    id: &'static str,
    label: &'static str,
    kind: ColumnKind,
    group: PropertyGroup,
    icon: &'static str,
    editable: bool,
) -> StaticDef {
    StaticDef {
        id,
        label,
        kind,
        group,
        icon,
        editable,
    }
}

use ColumnKind::{Bool, Date, List, Number, Other, Text};

pub(super) const FILE_DEFS: &[StaticDef] = &[
    def(
        "file.name",
        "File name",
        Text,
        PropertyGroup::File,
        "file-text",
        false,
    ),
    def(
        "file.file",
        "File",
        ColumnKind::Link,
        PropertyGroup::File,
        "link",
        false,
    ),
    def(
        "file.basename",
        "File base name",
        Text,
        PropertyGroup::File,
        "file-text",
        false,
    ),
    def(
        "file.fullname",
        "File full name",
        Text,
        PropertyGroup::File,
        "file-text",
        false,
    ),
    def(
        "file.path",
        "File path",
        Text,
        PropertyGroup::File,
        "file-text",
        false,
    ),
    def(
        "file.folder",
        "Folder",
        Text,
        PropertyGroup::File,
        "folder",
        false,
    ),
    def(
        "file.ext",
        "File extension",
        Text,
        PropertyGroup::File,
        "file-code",
        false,
    ),
    def(
        "file.link",
        "File link",
        ColumnKind::Link,
        PropertyGroup::File,
        "link",
        false,
    ),
    def(
        "file.size",
        "File size",
        Number,
        PropertyGroup::File,
        "math",
        false,
    ),
    def(
        "file.ctime",
        "Created time",
        Date,
        PropertyGroup::File,
        "clock",
        false,
    ),
    def(
        "file.mtime",
        "Modified time",
        Date,
        PropertyGroup::File,
        "clock",
        false,
    ),
    def(
        "file.cday",
        "Created day",
        Date,
        PropertyGroup::File,
        "calendar-days",
        false,
    ),
    def(
        "file.mday",
        "Modified day",
        Date,
        PropertyGroup::File,
        "calendar-range",
        false,
    ),
    def(
        "file.tags",
        "File tags",
        List,
        PropertyGroup::File,
        "tag",
        true,
    ),
    def(
        "file.links",
        "File links",
        List,
        PropertyGroup::File,
        "link",
        false,
    ),
    def(
        "file.backlinks",
        "File backlinks",
        List,
        PropertyGroup::File,
        "link",
        false,
    ),
    def(
        "file.embeds",
        "File embeds",
        List,
        PropertyGroup::File,
        "file-code",
        false,
    ),
];

pub(super) const TASK_MAIN_DEFS: &[StaticDef] = &[
    def(
        "description",
        "Task",
        Text,
        PropertyGroup::Task,
        "list-todo",
        true,
    ),
    def(
        "status",
        "Status",
        Text,
        PropertyGroup::Task,
        "circle-dot",
        true,
    ),
    def("due", "Due", Date, PropertyGroup::Task, "calendar", true),
    def(
        "priority",
        "Priority",
        Text,
        PropertyGroup::Task,
        "flag",
        true,
    ),
    def("tags", "Tags", List, PropertyGroup::Task, "tag", true),
    def(
        "created",
        "Created",
        Date,
        PropertyGroup::Task,
        "file-plus",
        true,
    ),
    def(
        "start",
        "Start",
        Date,
        PropertyGroup::Task,
        "calendar-days",
        true,
    ),
    def(
        "scheduled",
        "Scheduled",
        Date,
        PropertyGroup::Task,
        "calendar-range",
        true,
    ),
    def(
        "completion",
        "Completed date",
        Date,
        PropertyGroup::Task,
        "history",
        true,
    ),
    def(
        "recurrence",
        "Recurrence",
        Text,
        PropertyGroup::Task,
        "refresh",
        true,
    ),
    def(
        "completed",
        "Done",
        Bool,
        PropertyGroup::Task,
        "check",
        true,
    ),
];

/// Advanced task descriptors beyond the mutator's internal keys.
/// `checked` is any status other than the empty marker; it stays writable
/// because the mutator maps it to Done/Todo exactly as documented.
/// `fullyCompleted` is derived from subtasks, so Bases never offers it as
/// editable even though the mutator would collapse a write to Done/Todo.
pub(super) const TASK_ADVANCED_DEFS: &[StaticDef] = &[
    def(
        "checked",
        "Checked",
        Bool,
        PropertyGroup::Advanced,
        "checkbox",
        true,
    ),
    def(
        "fullyCompleted",
        "Fully completed",
        Bool,
        PropertyGroup::Advanced,
        "square-check",
        false,
    ),
];

pub(super) const TASK_AGGREGATE_DEFS: &[StaticDef] = &[
    def(
        "tasks.total",
        "Tasks (total)",
        Number,
        PropertyGroup::File,
        "list-todo",
        false,
    ),
    def(
        "tasks.done",
        "Tasks (done)",
        Number,
        PropertyGroup::File,
        "check",
        false,
    ),
    def(
        "tasks.open",
        "Tasks (open)",
        Number,
        PropertyGroup::File,
        "circle-dot",
        false,
    ),
];

/// The mutator's read-only internal keys, as Advanced descriptors. A test
/// pins this id set to `TASK_INTERNAL_KEYS` so the two cannot drift.
pub(super) const TASK_INTERNAL_DEFS: &[StaticDef] = &[
    def(
        "line",
        "Line",
        Number,
        PropertyGroup::Advanced,
        "hash",
        false,
    ),
    def(
        "path",
        "Path",
        Text,
        PropertyGroup::Advanced,
        "file-text",
        false,
    ),
    def(
        "task",
        "Task marker",
        Bool,
        PropertyGroup::Advanced,
        "list",
        false,
    ),
    def(
        "annotated",
        "Annotated",
        Bool,
        PropertyGroup::Advanced,
        "pin",
        false,
    ),
    def(
        "outlinks",
        "Outlinks",
        List,
        PropertyGroup::Advanced,
        "link",
        false,
    ),
    def(
        "section",
        "Section",
        Other,
        PropertyGroup::Advanced,
        "list-tree",
        false,
    ),
    def("id", "ID", Text, PropertyGroup::Advanced, "hash", false),
    def(
        "dependsOn",
        "Depends on",
        Other,
        PropertyGroup::Advanced,
        "link",
        false,
    ),
];
