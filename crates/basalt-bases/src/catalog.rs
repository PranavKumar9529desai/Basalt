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

mod defs;

use defs::{
    StaticDef, FILE_DEFS, TASK_ADVANCED_DEFS, TASK_AGGREGATE_DEFS, TASK_INTERNAL_DEFS,
    TASK_MAIN_DEFS,
};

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
    InlineField,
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
    let normalized = basalt_types::canonicalize(id);
    if source == BaseSource::Tasks && normalized == "text" {
        "description".to_string()
    } else {
        normalized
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

/// Whether `id` belongs to a property that is valid on `source`.
///
/// Strict task-only built-ins (`description`, `text`, `due`, `completed`,
/// `checked`, `fullyCompleted`, and mutator internal keys) are rejected on
/// `Files`; common frontmatter names (`status`, `priority`, `tags`) stay
/// compatible. File-only task aggregates (`tasks.total|done|open`) are
/// rejected on `Tasks`.
pub fn is_source_compatible(source: BaseSource, id: &str) -> bool {
    let lower = basalt_types::canonicalize(id).to_ascii_lowercase();
    match source {
        BaseSource::Files => {
            if lower == "text" {
                return false;
            }
            const SHARED_TASK_FRONTMATTER: &[&str] = &["status", "priority", "tags"];
            if SHARED_TASK_FRONTMATTER.contains(&lower.as_str()) {
                return true;
            }
            !TASK_MAIN_DEFS
                .iter()
                .chain(TASK_ADVANCED_DEFS.iter())
                .chain(TASK_INTERNAL_DEFS.iter())
                .any(|def| def.id.eq_ignore_ascii_case(&lower))
        }
        BaseSource::Tasks => !TASK_AGGREGATE_DEFS
            .iter()
            .any(|def| def.id.eq_ignore_ascii_case(&lower)),
    }
}

/// Whether `id` is a task-specific column (used to decide if a Files view
/// already has task columns before smart-seeding Tasks defaults).
fn is_task_column(id: &str) -> bool {
    let lower = basalt_types::canonicalize(id).to_ascii_lowercase();
    if lower == "text" {
        return true;
    }
    TASK_MAIN_DEFS
        .iter()
        .chain(TASK_ADVANCED_DEFS.iter())
        .chain(TASK_INTERNAL_DEFS.iter())
        .any(|def| def.id.eq_ignore_ascii_case(&lower))
}

/// Transition a view's `order`, `sort`, `group_by`/`group_order`, and
/// `summaries` when its effective row source changes from `from` to `to`.
pub fn transition_view_for_source(
    view: &mut crate::config::BaseViewConfig,
    from: BaseSource,
    to: BaseSource,
) {
    if from == to {
        return;
    }
    if let Some(seeded) = seed_order(to, view.order.as_ref()) {
        view.order = Some(seeded);
    } else if let Some(current) = view.order.as_mut() {
        match to {
            BaseSource::Tasks => {
                if !current.iter().any(|id| is_task_column(id)) {
                    *current = default_order(BaseSource::Tasks);
                }
            }
            BaseSource::Files => {
                current.retain(|id| is_source_compatible(BaseSource::Files, id));
                if current.is_empty() {
                    *current = default_order(BaseSource::Files);
                }
            }
        }
    }
    view.sort.retain(|s| is_source_compatible(to, &s.property));
    if view
        .group_by
        .as_ref()
        .is_some_and(|g| !is_source_compatible(to, &g.property))
    {
        view.group_by = None;
        view.group_order = None;
    }
    view.summaries
        .retain(|k, _| is_source_compatible(to, k));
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

    // Advanced suppression is tasks-only: on the files row source those
    // names are ordinary frontmatter keys and stay available/editable.
    let advanced_ids: HashSet<String> = if source == BaseSource::Tasks {
        TASK_ADVANCED_DEFS
            .iter()
            .map(|def| def.id.to_string())
            .chain(
                crate::mutator::TASK_INTERNAL_KEYS
                    .iter()
                    .map(|id| id.to_string()),
            )
            .map(|id| id.to_ascii_lowercase())
            .collect()
    } else {
        HashSet::new()
    };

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
        let inline_task = source == BaseSource::Tasks
            && inline_keys.iter().any(|key| key.eq_ignore_ascii_case(id));
        let inline_body = source == BaseSource::Files && inline_keys.contains(id);
        let descriptor = PropertyDescriptor {
            id: id.clone(),
            label: display_label(config, id, &humanize_property_id(id)),
            kind: *kind,
            group: if inline_task {
                PropertyGroup::Task
            } else {
                PropertyGroup::Frontmatter
            },
            icon: kind_icon(*kind, inline_task).to_string(),
            editable: true,
            identity: false,
            origin: if inline_body {
                PropertyOrigin::InlineField
            } else if inline_task {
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
            kind: ColumnKind::Other,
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
            if descriptor.kind == ColumnKind::Other {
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
mod tests;
