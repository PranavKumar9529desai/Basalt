//! The property catalog: the single authority describing every base
//! property available for a row source. Descriptors carry label, kind,
//! picker group, icon key, editability, and identity role; the resolver
//! interprets a view's persisted column order against the catalog.
//! Query derivation, config seeding, and every picker consume this one
//! module instead of keeping parallel copies of the same knowledge.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use ts_rs::TS;

use crate::columns::ColumnKind;
use crate::config::{BaseConfig, BaseSource};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PropertyGroup {
    Task,
    File,
    Frontmatter,
    Formula,
    Advanced,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PropertyOrigin {
    Builtin,
    Frontmatter,
    InlineTask,
    Formula,
}

/// One available base property. `editable` is the picker/editor authority:
/// it must never claim a property the mutator refuses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct PropertyDescriptor {
    pub id: String,
    pub label: String,
    pub kind: ColumnKind,
    pub group: PropertyGroup,
    pub icon: String,
    pub editable: bool,
    pub identity: bool,
    pub origin: PropertyOrigin,
}

impl PropertyDescriptor {
    fn builtin(def: &StaticDef, identity: bool, config: &BaseConfig) -> Self {
        Self {
            id: def.id.to_string(),
            label: display_label(config, def.id, def.label),
            kind: def.kind,
            group: def.group,
            icon: def.icon.to_string(),
            editable: def.editable,
            identity,
            origin: PropertyOrigin::Builtin,
        }
    }
}

struct StaticDef {
    id: &'static str,
    label: &'static str,
    kind: ColumnKind,
    group: PropertyGroup,
    icon: &'static str,
    editable: bool,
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

const FILE_DEFS: &[StaticDef] = &[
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

const TASK_MAIN_DEFS: &[StaticDef] = &[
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
const TASK_ADVANCED_DEFS: &[StaticDef] = &[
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

const TASK_AGGREGATE_DEFS: &[StaticDef] = &[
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
const TASK_INTERNAL_DEFS: &[StaticDef] = &[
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

fn push_descriptor(
    seen: &mut HashSet<String>,
    out: &mut Vec<PropertyDescriptor>,
    descriptor: PropertyDescriptor,
) {
    if seen.insert(descriptor.id.to_ascii_lowercase()) {
        out.push(descriptor);
    }
}

fn display_label(config: &BaseConfig, id: &str, fallback: &str) -> String {
    config
        .display_name(id)
        .or_else(|| config.display_name(&id.to_ascii_lowercase()))
        .unwrap_or(fallback)
        .to_string()
}

/// Humanise a dynamic property id with no static label or display name:
/// separators become spaces, camelCase boundaries split, first letter
/// capitalised (`dependsOn` -> "Depends on", `created_at` -> "Created at").
pub fn humanize_property_id(id: &str) -> String {
    let mut words: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut prev: Option<char> = None;
    for ch in id.chars() {
        if ch == '_' || ch == '-' || ch == '.' {
            if !current.is_empty() {
                words.push(std::mem::take(&mut current));
            }
            prev = None;
            continue;
        }
        let boundary =
            ch.is_uppercase() && prev.is_some_and(|p| p.is_lowercase() || p.is_ascii_digit());
        if boundary && !current.is_empty() {
            words.push(std::mem::take(&mut current));
        }
        current.push(ch);
        prev = Some(ch);
    }
    if !current.is_empty() {
        words.push(current);
    }
    let joined = words
        .iter()
        .map(|word| word.to_lowercase())
        .collect::<Vec<_>>()
        .join(" ");
    let mut chars = joined.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => id.to_string(),
    }
}

fn kind_icon(kind: ColumnKind, inline: bool) -> &'static str {
    match kind {
        ColumnKind::Date => "calendar",
        ColumnKind::Bool => "checkbox",
        ColumnKind::Number => "math",
        ColumnKind::Link => "link",
        ColumnKind::List => "list",
        _ => {
            if inline {
                "pin"
            } else {
                "type"
            }
        }
    }
}

/// The one property that names a row for this row source.
pub fn identity_property(source: BaseSource) -> &'static str {
    match source {
        BaseSource::Files => "file.name",
        BaseSource::Tasks => "description",
    }
}

/// Default column order per row source, used when a view has no order.
pub fn default_order(source: BaseSource) -> Vec<String> {
    match source {
        BaseSource::Files => vec!["file.name".to_string()],
        BaseSource::Tasks => ["description", "status", "due", "priority", "file.name"]
            .iter()
            .map(|id| id.to_string())
            .collect(),
    }
}

fn canonical_id(source: BaseSource, id: &str) -> String {
    if source == BaseSource::Tasks && id == "text" {
        "description".to_string()
    } else {
        id.to_string()
    }
}

fn canonical_ids(source: BaseSource, order: &[String]) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut out = Vec::with_capacity(order.len());
    for id in order {
        let canonical = canonical_id(source, id);
        if seen.insert(canonical.clone()) {
            out.push(canonical);
        }
    }
    out
}

/// Resolve a persisted column order against a row source. Absent means the
/// source defaults; an explicit empty list means zero columns; a
/// customised list is preserved verbatim (aliases canonicalised, duplicates
/// dropped keeping first position).
pub fn resolve_order(source: BaseSource, order: Option<&Vec<String>>) -> Vec<String> {
    match order {
        None => default_order(source),
        Some(list) if list.is_empty() => Vec::new(),
        Some(list) => canonical_ids(source, list),
    }
}

/// The order to seed when an actual row-source change or view creation
/// happens, or `None` when the view's current order is customised (or
/// already the target source's defaults) and must not be rewritten.
pub fn seed_order(source: BaseSource, current: Option<&Vec<String>>) -> Option<Vec<String>> {
    let target = default_order(source);
    let Some(current) = current else {
        return Some(target);
    };
    if current.is_empty() {
        return Some(target);
    }
    // Compare under alias canonicalisation for both candidate defaults so a
    // hand-authored `text` spelling still fingerprints as the tasks default.
    let canon = canonical_ids(BaseSource::Tasks, current);
    if canon == default_order(BaseSource::Tasks) || canon == default_order(BaseSource::Files) {
        if canon == target {
            None
        } else {
            Some(target)
        }
    } else {
        None
    }
}

/// Build the ordered descriptor list for a row source: static Task group,
/// File group, dynamic frontmatter/inline properties in first-encounter
/// order, formulas, then the Advanced group last. On an id collision the
/// static (or task) descriptor wins and duplicates are omitted.
pub fn build_catalog(
    config: &BaseConfig,
    source: BaseSource,
    discovered: &[(String, ColumnKind)],
    inline_keys: &HashSet<String>,
    formula_names: &[String],
) -> Vec<PropertyDescriptor> {
    let identity = identity_property(source);
    let discovered_kind: HashMap<String, ColumnKind> = discovered
        .iter()
        .map(|(id, kind)| (id.to_ascii_lowercase(), *kind))
        .collect();
    let mut seen: HashSet<String> = HashSet::new();
    let mut out: Vec<PropertyDescriptor> = Vec::new();

    if source == BaseSource::Tasks {
        for def in TASK_MAIN_DEFS {
            let descriptor = PropertyDescriptor::builtin(def, def.id == identity, config);
            push_descriptor(&mut seen, &mut out, descriptor);
        }
    }
    for def in FILE_DEFS {
        let descriptor = PropertyDescriptor::builtin(def, def.id == identity, config);
        push_descriptor(&mut seen, &mut out, descriptor);
    }
    for def in TASK_AGGREGATE_DEFS {
        if discovered_kind.contains_key(def.id) {
            let descriptor = PropertyDescriptor::builtin(def, false, config);
            push_descriptor(&mut seen, &mut out, descriptor);
        }
    }

    let advanced_ids: HashSet<String> = TASK_ADVANCED_DEFS
        .iter()
        .map(|def| def.id.to_string())
        .chain(
            crate::mutator::TASK_INTERNAL_KEYS
                .iter()
                .map(|id| id.to_string()),
        )
        .map(|id| id.to_ascii_lowercase())
        .collect();

    for (id, kind) in discovered {
        let lower = id.to_ascii_lowercase();
        if seen.contains(&lower) || advanced_ids.contains(&lower) {
            continue;
        }
        if source == BaseSource::Tasks && lower == "text" {
            continue;
        }
        if lower == "file.name" {
            continue;
        }
        let inline = source == BaseSource::Tasks && inline_keys.contains(&lower);
        let descriptor = PropertyDescriptor {
            id: id.clone(),
            label: display_label(config, id, &humanize_property_id(id)),
            kind: *kind,
            group: if inline {
                PropertyGroup::Task
            } else {
                PropertyGroup::Frontmatter
            },
            icon: kind_icon(*kind, inline).to_string(),
            editable: !inline,
            identity: false,
            origin: if inline {
                PropertyOrigin::InlineTask
            } else {
                PropertyOrigin::Frontmatter
            },
        };
        push_descriptor(&mut seen, &mut out, descriptor);
    }

    for name in formula_names {
        let id = format!("formula.{name}");
        let descriptor = PropertyDescriptor {
            label: display_label(config, &id, name),
            id: id.clone(),
            kind: Other,
            group: PropertyGroup::Formula,
            icon: "calculator".to_string(),
            editable: false,
            identity: false,
            origin: PropertyOrigin::Formula,
        };
        push_descriptor(&mut seen, &mut out, descriptor);
    }

    if source == BaseSource::Tasks {
        for def in TASK_ADVANCED_DEFS.iter().chain(TASK_INTERNAL_DEFS.iter()) {
            let mut descriptor = PropertyDescriptor::builtin(def, false, config);
            if descriptor.kind == Other {
                if let Some(kind) = discovered_kind.get(&descriptor.id.to_ascii_lowercase()) {
                    descriptor.kind = *kind;
                }
            }
            push_descriptor(&mut seen, &mut out, descriptor);
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mutator::TASK_INTERNAL_KEYS;

    fn config() -> BaseConfig {
        BaseConfig::parse("views:\n  - name: V\n    type: table\n").expect("config")
    }

    fn discovered(pairs: &[(&str, ColumnKind)]) -> Vec<(String, ColumnKind)> {
        pairs
            .iter()
            .map(|(id, kind)| (id.to_string(), *kind))
            .collect()
    }

    #[test]
    fn resolver_matrix() {
        let tasks = BaseSource::Tasks;
        let files = BaseSource::Files;
        assert_eq!(resolve_order(tasks, None), default_order(tasks));
        assert_eq!(resolve_order(files, None), vec!["file.name"]);
        let empty: Vec<String> = Vec::new();
        assert!(resolve_order(tasks, Some(&empty)).is_empty());
        let custom = vec!["status".to_string(), "file.name".to_string()];
        assert_eq!(resolve_order(tasks, Some(&custom)), custom);
        // Alias canonicalised in place, duplicates dropped keeping position.
        let aliased = vec![
            "text".to_string(),
            "status".to_string(),
            "description".to_string(),
        ];
        assert_eq!(
            resolve_order(tasks, Some(&aliased)),
            vec!["description".to_string(), "status".to_string()]
        );
        // On files, `text` is an ordinary frontmatter key and is kept.
        assert_eq!(
            resolve_order(files, Some(&vec!["text".to_string()])),
            vec!["text".to_string()]
        );
    }

    #[test]
    fn seed_fingerprint_matrix() {
        let tasks = BaseSource::Tasks;
        let files = BaseSource::Files;
        // Absent and empty seed.
        assert_eq!(seed_order(tasks, None), Some(default_order(tasks)));
        assert_eq!(seed_order(tasks, Some(&vec![])), Some(default_order(tasks)));
        // Identity-only fingerprints as the files default.
        let identity_only = vec!["file.name".to_string()];
        assert_eq!(
            seed_order(tasks, Some(&identity_only)),
            Some(default_order(tasks))
        );
        // Other source's default reseeds; own default is a no-op.
        assert_eq!(
            seed_order(files, Some(&default_order(tasks))),
            Some(default_order(files))
        );
        assert_eq!(seed_order(tasks, Some(&default_order(tasks))), None);
        assert_eq!(seed_order(files, Some(&identity_only)), None);
        // Hand-authored text spelling fingerprints as the tasks default.
        let text_default = vec![
            "text".to_string(),
            "status".to_string(),
            "due".to_string(),
            "priority".to_string(),
            "file.name".to_string(),
        ];
        assert_eq!(
            seed_order(files, Some(&text_default)),
            Some(default_order(files))
        );
        // Customised orders are never rewritten.
        let custom = vec!["file.name".to_string(), "updated".to_string()];
        assert_eq!(seed_order(tasks, Some(&custom)), None);
        assert_eq!(seed_order(files, Some(&custom)), None);
    }

    #[test]
    fn tasks_catalog_is_unconditional_and_grouped() {
        let cfg = config();
        // No discovered properties at all: static task descriptors still exist.
        let catalog = build_catalog(&cfg, BaseSource::Tasks, &[], &HashSet::new(), &[]);
        let ids: Vec<&str> = catalog.iter().map(|d| d.id.as_str()).collect();
        assert_eq!(
            &ids[..5],
            &["description", "status", "due", "priority", "tags"]
        );
        let groups: Vec<PropertyGroup> = catalog.iter().map(|d| d.group).collect();
        // Task group first, File second, Advanced last.
        assert_eq!(groups[0], PropertyGroup::Task);
        let advanced_start = groups
            .iter()
            .position(|g| *g == PropertyGroup::Advanced)
            .expect("advanced");
        assert!(groups[..advanced_start]
            .iter()
            .all(|g| *g != PropertyGroup::Advanced));
        // Exactly one identity descriptor.
        let identities: Vec<&str> = catalog
            .iter()
            .filter(|d| d.identity)
            .map(|d| d.id.as_str())
            .collect();
        assert_eq!(identities, vec!["description"]);
        // `text` alias is never listed.
        assert!(!ids.contains(&"text"));
        // Done / Checked / Fully completed semantics are labelled honestly.
        let by_id = |id: &str| catalog.iter().find(|d| d.id == id).expect(id);
        assert_eq!(by_id("completed").label, "Done");
        assert_eq!(by_id("completed").group, PropertyGroup::Task);
        assert!(by_id("completed").editable);
        assert_eq!(by_id("checked").group, PropertyGroup::Advanced);
        assert_eq!(by_id("fullyCompleted").label, "Fully completed");
        assert!(!by_id("fullyCompleted").editable);
        // Every internal key is present, Advanced, read-only.
        for key in TASK_INTERNAL_KEYS {
            let descriptor = by_id(key);
            assert_eq!(descriptor.group, PropertyGroup::Advanced, "{key}");
            assert!(!descriptor.editable, "{key}");
        }
        // Every descriptor carries a label and an icon key.
        assert!(catalog
            .iter()
            .all(|d| !d.label.is_empty() && !d.icon.is_empty()));
    }

    #[test]
    fn dynamic_merge_inline_and_collision_rules() {
        let cfg = config();
        let found = discovered(&[
            ("status", Text),
            ("Status", Text),
            ("area", Text),
            ("dependsOn", Other),
            ("customField", Text),
            ("tasks.total", Number),
        ]);
        let inline_keys: HashSet<String> = ["customfield".to_string(), "dependson".to_string()]
            .into_iter()
            .collect();
        let catalog = build_catalog(
            &cfg,
            BaseSource::Tasks,
            &found,
            &inline_keys,
            &["score".to_string()],
        );
        let by_id = |id: &str| catalog.iter().find(|d| d.id == id);
        // Frontmatter duplicate of a task id is suppressed (task wins).
        assert_eq!(
            catalog
                .iter()
                .filter(|d| d.id.eq_ignore_ascii_case("status"))
                .count(),
            1
        );
        assert_eq!(by_id("status").expect("status").group, PropertyGroup::Task);
        // dependsOn stays Advanced despite being an inline field key.
        let depends = by_id("dependsOn").expect("dependsOn");
        assert_eq!(depends.group, PropertyGroup::Advanced);
        assert!(!depends.editable);
        // Genuine inline field: Task group, read-only, humanised label.
        let custom = by_id("customField").expect("customField");
        assert_eq!(custom.group, PropertyGroup::Task);
        assert_eq!(custom.origin, PropertyOrigin::InlineTask);
        assert!(!custom.editable);
        assert_eq!(custom.label, "Custom field");
        // Genuine frontmatter: editable, Frontmatter group.
        let area = by_id("area").expect("area");
        assert_eq!(area.group, PropertyGroup::Frontmatter);
        assert!(area.editable);
        // Aggregates pinned in the File group.
        let total = by_id("tasks.total").expect("tasks.total");
        assert_eq!(total.group, PropertyGroup::File);
        assert!(!total.editable);
        // Formulas listed with their bare name as label.
        let formula = by_id("formula.score").expect("formula.score");
        assert_eq!(formula.group, PropertyGroup::Formula);
        assert_eq!(formula.label, "score");
    }

    #[test]
    fn files_catalog_has_file_identity_only() {
        let cfg = config();
        let catalog = build_catalog(&cfg, BaseSource::Files, &[], &HashSet::new(), &[]);
        let identities: Vec<&str> = catalog
            .iter()
            .filter(|d| d.identity)
            .map(|d| d.id.as_str())
            .collect();
        assert_eq!(identities, vec!["file.name"]);
        assert!(catalog.iter().all(|d| d.group != PropertyGroup::Task));
        assert!(catalog.iter().all(|d| d.group != PropertyGroup::Advanced));
    }

    #[test]
    fn humanize_splits_separators_and_camel_case() {
        assert_eq!(humanize_property_id("dependsOn"), "Depends on");
        assert_eq!(humanize_property_id("created_at"), "Created at");
        assert_eq!(humanize_property_id("my-field"), "My field");
        assert_eq!(humanize_property_id("status"), "Status");
        assert_eq!(humanize_property_id("rating2"), "Rating2");
    }
}
