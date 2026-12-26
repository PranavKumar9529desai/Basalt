//! `.base` YAML parsing.
//!
//! The raw document is kept intact: `to_string` returns the exact source text,
//! so parse → save cannot churn unknown keys, ordering, quoting, or comments.
//! Typed views are a read-only projection for the query engine.

use std::collections::BTreeMap;

use basalt_types::canonicalize;
pub use basalt_types::de_canonicalize;
use serde_yaml_ng::{Mapping, Value};

/// Schema generation this parser implements. The format had two breaking
/// rewrites (1.9.1 camelCase, 1.9.2 chained functions); keeping the version
/// explicit lets a future parser migrate older documents instead of guessing.
pub const BASE_FORMAT_VERSION: u8 = 1;

const TOP_LEVEL_KEYS: &[&str] = &[
    "views",
    "filters",
    "properties",
    "formulas",
    "summaries",
    "source",
    "display",
    "newItemFolder",
    "newItemTemplate",
];
const VIEW_KEYS: &[&str] = &[
    "type",
    "name",
    "source",
    "filters",
    "groupBy",
    "groupOrder",
    "order",
    "sort",
    "limit",
    "summaries",
];

/// Errors raised while reading a `.base` document.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum BaseConfigError {
    #[error("invalid .base YAML: {0}")]
    Yaml(String),
    #[error("invalid .base config: {0}")]
    Shape(String),
}

fn shape(message: impl Into<String>) -> BaseConfigError {
    BaseConfigError::Shape(message.into())
}

/// A parsed `.base` document.
#[derive(Debug, Clone)]
pub struct BaseConfig {
    source: String,
    raw: Mapping,
    views: Vec<BaseViewConfig>,
    global_filters: Option<Value>,
    display_names: BTreeMap<String, String>,
    formulas: BTreeMap<String, String>,
    /// Base-level custom summary formulas over `values`.
    summaries: BTreeMap<String, String>,
    base_source: BaseSource,
}

/// One view entry. Only the keys the table engine consumes are typed; every
/// other key stays in the raw document for round-trip fidelity.
#[derive(Debug, Clone, Default)]
pub struct BaseViewConfig {
    pub name: String,
    pub view_type: String,
    /// Optional per-view row source override; `None` inherits the top-level
    /// `BaseConfig.base_source`.
    pub source: Option<BaseSource>,
    pub filters: Option<Value>,
    pub sort: Vec<BaseSort>,
    pub order: Option<Vec<String>>,
    pub limit: usize,
    pub group_by: Option<BaseGroupBy>,
    /// Explicit group order/visibility. Values are kept as YAML scalars so a
    /// group key can be matched by its typed value; `[]` hides all groups.
    pub group_order: Option<Vec<Value>>,
    /// Property id → summary name.
    pub summaries: BTreeMap<String, String>,
    /// Raw view data-bag: the app's per-view layout options (`cardSize`,
    /// `image`, `imageFit`, `imageAspectRatio`, `rowHeight`, `columnSize`, …)
    /// plus any unrecognized keys. Values are preserved verbatim.
    pub data: Mapping,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
pub struct BaseSort {
    pub property: String,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
pub struct BaseGroupBy {
    pub property: String,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum SortDirection {
    Asc,
    Desc,
}

#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS,
)]
#[serde(rename_all = "lowercase")]
pub enum BaseSource {
    #[default]
    Files,
    Tasks,
}

impl BaseSource {
    fn from_name(name: &str) -> Result<Self, BaseConfigError> {
        match name.to_ascii_lowercase().as_str() {
            "files" => Ok(Self::Files),
            "tasks" => Ok(Self::Tasks),
            other => Err(shape(format!("unsupported source: {other}"))),
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Files => "files",
            Self::Tasks => "tasks",
        }
    }
}

/// A toolbar edit to one view of a `.base` document.
///
/// Each field is a raw YAML value so the JSON transport can distinguish an
/// omitted field (no change) from an explicit `null` (clear the setting).
#[derive(Debug, Clone, Default, serde::Deserialize, ts_rs::TS)]
#[serde(default, deny_unknown_fields)]
pub struct BaseConfigPatch {
    /// View name to edit; the first view when omitted.
    #[ts(optional)]
    pub view: Option<String>,
    #[ts(as = "Option<PatchValue>", optional)]
    pub filters: PatchValue,
    #[ts(as = "Option<PatchValue>", optional)]
    pub sort: PatchValue,
    #[ts(as = "Option<PatchValue>", optional)]
    pub group_by: PatchValue,
    #[ts(as = "Option<PatchValue>", optional)]
    pub group_order: PatchValue,
    #[ts(as = "Option<PatchValue>", optional)]
    pub order: PatchValue,
    #[ts(as = "Option<PatchValue>", optional)]
    pub limit: PatchValue,
    #[ts(as = "Option<PatchValue>", optional)]
    pub summaries: PatchValue,
    /// Set or clear top-level `filters` (`All views`).
    #[ts(as = "Option<PatchValue>", optional)]
    pub global_filters: PatchValue,
    /// Set the target view's row source (`files` | `tasks`); `null` clears
    /// the per-view override so the view inherits top-level `source`.
    #[ts(as = "Option<PatchValue>", optional)]
    pub source: PatchValue,
    /// Switch the target view's layout type (`cards` | `table` | `list` | `kanban`).
    #[ts(optional)]
    pub view_type: Option<String>,
    /// Merge or clear per-view layout options (`cardSize`, `rowHeight`, `image`, `foldersFirst`, `limit`, ...).
    #[ts(as = "Option<PatchValue>", optional)]
    pub view_data: PatchValue,
    /// Merge, delete (`null` entry), or clear (`null`) top-level `formulas`.
    #[ts(as = "Option<PatchValue>", optional)]
    pub formulas: PatchValue,
    /// Merge, delete (`null` entry), or clear (`null`) top-level `properties` (`displayName`, `summary`, ...).
    #[ts(as = "Option<PatchValue>", optional)]
    pub properties: PatchValue,
    /// Add a view when set. `name`/`type` are required.
    #[ts(optional, type = "unknown")]
    pub add_view: Option<Value>,
    /// Rename a view. `{ "from": name, "to": name }`.
    #[ts(optional, type = "unknown")]
    pub rename_view: Option<Value>,
    /// Delete a named view. The last view cannot be deleted.
    #[ts(optional)]
    pub delete_view: Option<String>,
    /// Duplicate a view (`"name"` or `{ "from": name, "to"?: name }`).
    #[ts(optional, type = "unknown")]
    pub duplicate_view: Option<Value>,
    /// Reorder views to match this exact list of view names.
    #[ts(optional)]
    pub reorder_views: Option<Vec<String>>,
}

/// Distinguishes an omitted field from an explicit JSON/YAML `null`, which
/// means "clear this setting". `Option<T>` cannot: serde maps null to `None`.
#[derive(Debug, Clone, Default, serde::Deserialize, ts_rs::TS)]
#[serde(untagged)]
pub enum PatchValue {
    Set(#[ts(type = "unknown")] Value),
    #[default]
    Missing,
}

impl PatchValue {
    pub(crate) fn value(&self) -> Option<&Value> {
        match self {
            Self::Missing => None,
            Self::Set(value) => Some(value),
        }
    }
}

impl BaseConfigPatch {
    /// Effective view name to query after this patch is applied.
    pub fn target_view(&self) -> Option<String> {
        if let Some(deleted) = &self.delete_view {
            if self.view.as_deref() == Some(deleted.as_str()) {
                return None;
            }
        }
        if let Some(rename) = self.rename_view.as_ref().and_then(Value::as_mapping) {
            let from = get(rename, "from").and_then(Value::as_str);
            let to = get(rename, "to").and_then(Value::as_str);
            if let (Some(from), Some(to)) = (from, to) {
                if self.view.as_deref() == Some(from) {
                    return Some(to.to_string());
                }
            }
        }
        self.view.clone()
    }
}

impl BaseConfig {
    /// Parse a `.base` document. An empty file is the documented default: one
    /// table view named "Default view".
    pub fn parse(source: &str) -> Result<Self, BaseConfigError> {
        if source.trim().is_empty() {
            return Ok(Self {
                source: source.to_string(),
                raw: Mapping::new(),
                views: vec![default_view()],
                global_filters: None,
                base_source: BaseSource::Files,
                display_names: BTreeMap::new(),
                formulas: BTreeMap::new(),
                summaries: BTreeMap::new(),
            });
        }

        let value: Value = serde_yaml_ng::from_str(source)
            .map_err(|error| BaseConfigError::Yaml(error.to_string()))?;
        let raw = match value {
            Value::Mapping(mapping) => mapping,
            Value::Null => Mapping::new(),
            _ => return Err(shape("the document root must be an object")),
        };

        let views = parse_views(&raw)?;
        let global_filters = match get(&raw, "filters") {
            None | Some(Value::Null) => None,
            Some(value) => {
                validate_filter(value, "filters")?;
                Some(value.clone())
            }
        };
        let display_names = parse_display_names(&raw)?;
        let formulas = parse_formulas(&raw)?;
        let summaries = parse_string_map(&raw, "summaries")?;
        let base_source = match get(&raw, "source") {
            None | Some(Value::Null) => BaseSource::Files,
            Some(Value::String(s)) => BaseSource::from_name(s)?,
            Some(_) => return Err(shape("source must be a string")),
        };

        Ok(Self {
            source: source.to_string(),
            raw,
            views,
            global_filters,
            display_names,
            formulas,
            summaries,
            base_source,
        })
    }

    /// Serialize the config the way Obsidian writes it: unknown keys first,
    /// then named keys in a fixed order, with property ids de-canonicalized.
    /// A parse → serialize → parse cycle reaches a fixed point after the first
    /// write.
    pub fn to_yaml(&self) -> Result<String, BaseConfigError> {
        let document = serialize(self)?;
        serde_yaml_ng::to_string(&document)
            .map_err(|error| BaseConfigError::Yaml(error.to_string()))
    }

    pub fn views(&self) -> &[BaseViewConfig] {
        &self.views
    }

    pub fn global_filters(&self) -> Option<&Value> {
        self.global_filters.as_ref()
    }

    pub fn display_name(&self, property: &str) -> Option<&str> {
        self.display_names
            .get(property)
            .or_else(|| self.display_names.get(&canonicalize(property)))
            .or_else(|| self.display_names.get(&de_canonicalize(property)))
            .map(String::as_str)
    }

    pub fn formulas(&self) -> &BTreeMap<String, String> {
        &self.formulas
    }

    pub fn summaries(&self) -> &BTreeMap<String, String> {
        &self.summaries
    }

    pub fn base_source(&self) -> BaseSource {
        self.base_source
    }

    /// Effective row source for `view`: its per-view override when present,
    /// otherwise the top-level `base_source`.
    pub fn effective_source(&self, view: &BaseViewConfig) -> BaseSource {
        view.source.unwrap_or(self.base_source)
    }

    pub fn format_version(&self) -> u8 {
        BASE_FORMAT_VERSION
    }

    pub fn raw(&self) -> &Mapping {
        &self.raw
    }

    /// Apply a toolbar patch and return the serialized document. Unknown keys
    /// and per-view data-bag options survive because serialization is owned by
    /// `serialize`, not by the caller.
    pub fn patch(&self, patch: &BaseConfigPatch) -> Result<String, BaseConfigError> {
        let mut next = self.clone();
        apply_view_lifecycle(&mut next, patch)?;
        apply_global_fields(&mut next, patch)?;
        let index = match &patch.view {
            Some(name) => next
                .views
                .iter()
                .position(|view| &view.name == name)
                .or_else(|| patch.delete_view.as_ref().map(|_| 0))
                .ok_or_else(|| missing_view(name))?,
            None => 0,
        };
        let base_source = next.base_source;
        apply_view_fields(&mut next.views[index], patch, index, base_source)?;
        next.to_yaml()
    }
}

fn missing_view(name: &str) -> BaseConfigError {
    shape(format!("view not found: {name}"))
}

fn duplicate_view(name: &str) -> BaseConfigError {
    shape(format!("a view named `{name}` already exists"))
}

/// Apply the add/rename/delete part of a config patch. Settings are applied
/// separately so each function stays within the Rust size budget.
fn apply_view_lifecycle(
    config: &mut BaseConfig,
    patch: &BaseConfigPatch,
) -> Result<(), BaseConfigError> {
    if let Some(new_view) = &patch.add_view {
        let mapping = new_view
            .as_mapping()
            .ok_or_else(|| shape("add_view must be an object"))?;
        let name = get(mapping, "name")
            .and_then(Value::as_str)
            .ok_or_else(|| shape("add_view.name must be a string"))?;
        let view_type = get(mapping, "type")
            .and_then(Value::as_str)
            .ok_or_else(|| shape("add_view.type must be a string"))?;
        if !crate::is_supported_view_type(view_type) {
            return Err(shape(format!("unsupported view type: {view_type}")));
        }
        if config.views.iter().any(|view| view.name == name) {
            return Err(duplicate_view(name));
        }
        let view_source = match get(mapping, "source") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) => Some(BaseSource::from_name(s)?),
            Some(_) => return Err(shape("add_view.source must be a string")),
        };
        let effective = view_source.unwrap_or(config.base_source);
        config.views.push(BaseViewConfig {
            name: name.to_string(),
            view_type: view_type.to_string(),
            source: view_source,
            order: crate::catalog::seed_order(effective, None),
            ..BaseViewConfig::default()
        });
    }

    if let Some(rename) = &patch.rename_view {
        let mapping = rename
            .as_mapping()
            .ok_or_else(|| shape("rename_view must be an object"))?;
        let from = get(mapping, "from")
            .and_then(Value::as_str)
            .ok_or_else(|| shape("rename_view.from must be a string"))?;
        let to = get(mapping, "to")
            .and_then(Value::as_str)
            .ok_or_else(|| shape("rename_view.to must be a string"))?;
        if !config.views.iter().any(|view| view.name == from) {
            return Err(missing_view(from));
        }
        if from != to && config.views.iter().any(|view| view.name == to) {
            return Err(duplicate_view(to));
        }
        config
            .views
            .iter_mut()
            .find(|view| view.name == from)
            .expect("checked above")
            .name = to.to_string();
    }

    if let Some(name) = &patch.delete_view {
        let index = config
            .views
            .iter()
            .position(|view| &view.name == name)
            .ok_or_else(|| missing_view(name))?;
        if config.views.len() == 1 {
            return Err(shape("cannot delete the last view"));
        }
        config.views.remove(index);
    }

    if let Some(dup) = &patch.duplicate_view {
        apply_duplicate_view(config, dup)?;
    }

    if let Some(order) = &patch.reorder_views {
        apply_reorder_views(config, order)?;
    }
    Ok(())
}

fn apply_duplicate_view(config: &mut BaseConfig, dup: &Value) -> Result<(), BaseConfigError> {
    let (from, explicit_to) = match dup {
        Value::String(from) => (from.as_str(), None),
        Value::Mapping(mapping) => {
            let from = get(mapping, "from")
                .and_then(Value::as_str)
                .ok_or_else(|| shape("duplicate_view.from must be a string"))?;
            let to = match get(mapping, "to") {
                None | Some(Value::Null) => None,
                Some(val) => Some(
                    val.as_str()
                        .ok_or_else(|| shape("duplicate_view.to must be a string"))?,
                ),
            };
            (from, to)
        }
        _ => return Err(shape("duplicate_view must be a string or an object")),
    };
    let pos = config
        .views
        .iter()
        .position(|view| view.name == from)
        .ok_or_else(|| missing_view(from))?;
    let target_name = match explicit_to {
        Some(to) => {
            if config.views.iter().any(|view| view.name == to) {
                return Err(duplicate_view(to));
            }
            to.to_string()
        }
        None => next_copy_name(&config.views, from),
    };
    let mut cloned = config.views[pos].clone();
    cloned.name = target_name;
    config.views.insert(pos + 1, cloned);
    Ok(())
}

fn next_copy_name(views: &[BaseViewConfig], base: &str) -> String {
    let first = format!("{base} copy");
    if !views.iter().any(|v| v.name == first) {
        return first;
    }
    let mut n = 2usize;
    loop {
        let candidate = format!("{base} copy {n}");
        if !views.iter().any(|v| v.name == candidate) {
            return candidate;
        }
        n += 1;
    }
}

fn apply_reorder_views(config: &mut BaseConfig, order: &[String]) -> Result<(), BaseConfigError> {
    if order.len() != config.views.len() {
        return Err(shape("reorder_views must list every view exactly once"));
    }
    let mut seen = std::collections::HashSet::with_capacity(order.len());
    let mut reordered = Vec::with_capacity(order.len());
    for name in order {
        if !seen.insert(name.as_str()) {
            return Err(shape(format!("duplicate view in reorder_views: {name}")));
        }
        let view = config
            .views
            .iter()
            .find(|v| &v.name == name)
            .ok_or_else(|| missing_view(name))?;
        reordered.push(view.clone());
    }
    config.views = reordered;
    Ok(())
}

fn apply_global_fields(
    config: &mut BaseConfig,
    patch: &BaseConfigPatch,
) -> Result<(), BaseConfigError> {
    if let Some(filters) = patch.global_filters.value() {
        match filters {
            Value::Null => config.global_filters = None,
            other => {
                validate_filter(other, "filters")?;
                crate::filter::lower_filter(other)
                    .map_err(|error| shape(format!("invalid global filter expression: {error}")))?;
                config.global_filters = Some(other.clone());
            }
        }
    }
    if let Some(formulas) = patch.formulas.value() {
        apply_formulas_patch(&mut config.formulas, formulas)?;
    }
    if let Some(properties) = patch.properties.value() {
        apply_properties_patch(config, properties)?;
    }
    Ok(())
}

pub(crate) fn apply_formulas_patch(
    formulas: &mut BTreeMap<String, String>,
    value: &Value,
) -> Result<(), BaseConfigError> {
    match value {
        Value::Null => formulas.clear(),
        Value::Mapping(mapping) => {
            for (name, expr) in mapping {
                let name = name
                    .as_str()
                    .ok_or_else(|| shape("formulas keys must be strings"))?;
                if expr.is_null() {
                    formulas.remove(name);
                } else {
                    let expr_str = expr
                        .as_str()
                        .ok_or_else(|| shape("formulas values must be strings or null"))?;
                    crate::filter::lower_expression(expr_str)
                        .map_err(|e| shape(format!("invalid formula `{name}`: {e}")))?;
                    formulas.insert(name.to_string(), expr_str.to_string());
                }
            }
            crate::formula::FormulaSet::compile(formulas)
                .map_err(|e| shape(format!("invalid formulas: {e}")))?;
        }
        _ => return Err(shape("formulas must be an object or null")),
    }
    Ok(())
}

fn apply_properties_patch(config: &mut BaseConfig, value: &Value) -> Result<(), BaseConfigError> {
    match value {
        Value::Null => {
            config.display_names.clear();
            config.raw.remove(key("properties"));
            config.raw.remove(key("display"));
            return Ok(());
        }
        Value::Mapping(mapping) => {
            let raw_props = ensure_raw_mapping(&mut config.raw, "properties");
            for (prop_key, prop_val) in mapping {
                let prop_name = prop_key
                    .as_str()
                    .ok_or_else(|| shape("properties keys must be strings"))?;
                if prop_val.is_null() {
                    config.display_names.remove(prop_name);
                    raw_props.remove(key(prop_name));
                    continue;
                }
                let prop_map = prop_val.as_mapping().ok_or_else(|| {
                    shape(format!("properties.{prop_name} must be an object or null"))
                })?;
                let target_map = ensure_raw_mapping(raw_props, prop_name);
                for (field_k, field_v) in prop_map {
                    let field_name = field_k.as_str().ok_or_else(|| {
                        shape(format!("properties.{prop_name} keys must be strings"))
                    })?;
                    if field_name == "displayName" {
                        if field_v.is_null() {
                            config.display_names.remove(prop_name);
                            target_map.remove(key("displayName"));
                        } else {
                            let display = field_v.as_str().ok_or_else(|| {
                                shape(format!(
                                    "properties.{prop_name}.displayName must be a string"
                                ))
                            })?;
                            config
                                .display_names
                                .insert(prop_name.to_string(), display.to_string());
                            target_map.insert(key("displayName"), text(display));
                        }
                    } else if field_v.is_null() {
                        target_map.remove(key(field_name));
                    } else {
                        target_map.insert(key(field_name), field_v.clone());
                    }
                }
            }
        }
        _ => return Err(shape("properties must be an object or null")),
    }
    Ok(())
}

fn ensure_raw_mapping<'a>(parent: &'a mut Mapping, name: &str) -> &'a mut Mapping {
    let k = key(name);
    if !parent.get(&k).is_some_and(Value::is_mapping) {
        parent.insert(k.clone(), Value::Mapping(Mapping::new()));
    }
    parent
        .get_mut(&k)
        .and_then(Value::as_mapping_mut)
        .expect("inserted mapping")
}

/// Apply the settings part of a config patch to one view.
fn apply_view_fields(
    view: &mut BaseViewConfig,
    patch: &BaseConfigPatch,
    index: usize,
    base_source: BaseSource,
) -> Result<(), BaseConfigError> {
    if let Some(source) = patch.source.value() {
        let prev_effective = view.source.unwrap_or(base_source);
        let next_source = match source {
            Value::Null => None,
            Value::String(s) => {
                let parsed = BaseSource::from_name(s)?;
                if parsed == base_source {
                    None
                } else {
                    Some(parsed)
                }
            }
            _ => return Err(shape("source must be a string")),
        };
        view.source = next_source;
        let next_effective = view.source.unwrap_or(base_source);
        if next_effective != prev_effective {
            crate::catalog::transition_view_for_source(view, prev_effective, next_effective);
        }
    }
    if let Some(view_type) = &patch.view_type {
        if !crate::is_supported_view_type(view_type) {
            return Err(shape(format!("unsupported view type: {view_type}")));
        }
        view.view_type = view_type.clone();
    }
    if let Some(view_data) = patch.view_data.value() {
        apply_view_data_patch(view, view_data)?;
    }
    if let Some(filters) = patch.filters.value() {
        match filters {
            Value::Null => view.filters = None,
            other => {
                validate_filter(other, "filters")?;
                crate::filter::lower_filter(other)
                    .map_err(|error| shape(format!("invalid filter expression: {error}")))?;
                view.filters = Some(other.clone());
            }
        }
    }
    if let Some(sort) = patch.sort.value() {
        view.sort = if sort.is_null() {
            Vec::new()
        } else {
            let mut holder = Mapping::new();
            holder.insert(key("sort"), sort.clone());
            parse_sort(&holder, index)?
        };
    }
    if let Some(group) = patch.group_by.value() {
        view.group_by = if group.is_null() {
            None
        } else {
            let mut holder = Mapping::new();
            holder.insert(key("groupBy"), group.clone());
            parse_group_by(&holder, index)?
        };
    }
    if let Some(order) = patch.group_order.value() {
        view.group_order = match order {
            Value::Null => None,
            Value::Sequence(items) => Some(items.clone()),
            _ => return Err(shape("groupOrder must be an array or null")),
        };
    }
    if let Some(order) = patch.order.value() {
        view.order = match order {
            Value::Null => None,
            Value::Sequence(items) => Some(
                items
                    .iter()
                    .map(|item| {
                        item.as_str()
                            .map(canonicalize)
                            .ok_or_else(|| shape("order entries must be strings"))
                    })
                    .collect::<Result<Vec<_>, _>>()?,
            ),
            _ => return Err(shape("order must be an array or null")),
        };
    }
    if let Some(limit) = patch.limit.value() {
        view.limit = match limit {
            Value::Null => 0,
            Value::Number(number) => number
                .as_u64()
                .ok_or_else(|| shape("limit must be a non-negative integer"))?
                as usize,
            _ => return Err(shape("limit must be a non-negative integer or null")),
        };
    }
    if let Some(summaries) = patch.summaries.value() {
        view.summaries = match summaries {
            Value::Null => BTreeMap::new(),
            Value::Mapping(mapping) => {
                let mut parsed = BTreeMap::new();
                for (name, value) in mapping {
                    let (Some(name), Some(value)) = (name.as_str(), value.as_str()) else {
                        return Err(shape("summaries values must be strings"));
                    };
                    parsed.insert(canonicalize(name), value.to_string());
                }
                parsed
            }
            _ => return Err(shape("summaries must be an object or null")),
        };
    }
    Ok(())
}

fn apply_view_data_patch(view: &mut BaseViewConfig, value: &Value) -> Result<(), BaseConfigError> {
    match value {
        Value::Null => view.data.clear(),
        Value::Mapping(mapping) => {
            for (k, v) in mapping {
                let k_str = k
                    .as_str()
                    .ok_or_else(|| shape("view_data keys must be strings"))?;
                if k_str == "limit" {
                    view.limit = match v {
                        Value::Null => 0,
                        Value::Number(n) => n
                            .as_u64()
                            .ok_or_else(|| shape("limit must be a non-negative integer"))?
                            as usize,
                        _ => return Err(shape("limit must be a non-negative integer or null")),
                    };
                    continue;
                }
                if VIEW_KEYS.contains(&k_str) {
                    return Err(shape(format!(
                        "view_data cannot set reserved view key `{k_str}`"
                    )));
                }
                if v.is_null() {
                    view.data.remove(key(k_str));
                } else {
                    view.data.insert(key(k_str), v.clone());
                }
            }
        }
        _ => return Err(shape("view_data must be an object or null")),
    }
    Ok(())
}

/// The document as written. Byte-identical to the input, which is the
/// round-trip contract for unknown keys and key order.
impl std::fmt::Display for BaseConfig {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.source)
    }
}

fn key(name: &str) -> Value {
    Value::String(name.to_string())
}

fn text(value: &str) -> Value {
    Value::String(value.to_string())
}

fn direction(direction: SortDirection) -> Value {
    text(match direction {
        SortDirection::Asc => "ASC",
        SortDirection::Desc => "DESC",
    })
}

fn string_map_into(entries: &BTreeMap<String, String>, de_canonicalize_keys: bool) -> Value {
    let mut mapping = Mapping::new();
    for (name, source) in entries {
        let written = if de_canonicalize_keys {
            de_canonicalize(name)
        } else {
            name.clone()
        };
        mapping.insert(key(&written), text(source));
    }
    Value::Mapping(mapping)
}

fn serialize(config: &BaseConfig) -> Result<Mapping, BaseConfigError> {
    let mut out = Mapping::new();
    for (name, value) in &config.raw {
        let Some(name) = name.as_str() else { continue };
        if !TOP_LEVEL_KEYS.contains(&name) {
            out.insert(key(name), value.clone());
        }
    }

    if let Some(filters) = config.global_filters() {
        out.insert(key("filters"), filters.clone());
    }
    if config.base_source() == BaseSource::Tasks {
        out.insert(key("source"), text("tasks"));
    }
    if !config.formulas().is_empty() {
        out.insert(key("formulas"), string_map_into(config.formulas(), false));
    }
    if !config.summaries().is_empty() {
        out.insert(key("summaries"), string_map_into(config.summaries(), false));
    }

    let mut properties = Mapping::new();
    let raw_properties = get(&config.raw, "properties").and_then(Value::as_mapping);
    let mut names: Vec<String> = config.display_names.keys().cloned().collect();
    if let Some(raw_properties) = raw_properties {
        for (name, _) in raw_properties {
            if let Some(name) = name.as_str() {
                names.push(canonicalize(name));
            }
        }
    }
    names.sort();
    names.dedup();
    for name in names {
        let written = de_canonicalize(&name);
        let mut entry = raw_properties
            .and_then(|mapping| {
                get(mapping, &name).or_else(|| {
                    mapping.iter().find_map(|(k, v)| {
                        k.as_str()
                            .filter(|raw| canonicalize(raw) == name)
                            .map(|_| v)
                    })
                })
            })
            .and_then(Value::as_mapping)
            .cloned()
            .unwrap_or_default();
        if let Some(display) = config.display_name(&name) {
            entry.insert(key("displayName"), text(display));
        }
        if !entry.is_empty() {
            properties.insert(key(&written), Value::Mapping(entry));
        }
    }
    if !properties.is_empty() {
        out.insert(key("properties"), Value::Mapping(properties));
    }

    let mut views = Vec::with_capacity(config.views().len());
    for view in config.views() {
        let mut entry = Mapping::new();
        entry.insert(key("type"), text(&view.view_type));
        entry.insert(key("name"), text(&view.name));
        let effective = config.effective_source(view);
        if effective != config.base_source() {
            entry.insert(key("source"), text(effective.as_str()));
        }
        if let Some(filters) = &view.filters {
            entry.insert(key("filters"), filters.clone());
        }
        if let Some(group) = &view.group_by {
            let mut group_entry = Mapping::new();
            group_entry.insert(key("property"), text(&de_canonicalize(&group.property)));
            group_entry.insert(key("direction"), direction(group.direction));
            entry.insert(key("groupBy"), Value::Mapping(group_entry));
        }
        if let Some(order) = &view.group_order {
            entry.insert(key("groupOrder"), Value::Sequence(order.to_vec()));
        }
        if let Some(order) = &view.order {
            entry.insert(
                key("order"),
                Value::Sequence(order.iter().map(|id| text(&de_canonicalize(id))).collect()),
            );
        }
        if !view.sort.is_empty() {
            let mut sort = Vec::with_capacity(view.sort.len());
            for item in &view.sort {
                let mut sort_entry = Mapping::new();
                sort_entry.insert(key("property"), text(&de_canonicalize(&item.property)));
                sort_entry.insert(key("direction"), direction(item.direction));
                sort.push(Value::Mapping(sort_entry));
            }
            entry.insert(key("sort"), Value::Sequence(sort));
        }
        if view.limit > 0 {
            entry.insert(key("limit"), Value::Number((view.limit as u64).into()));
        }
        if !view.summaries.is_empty() {
            entry.insert(key("summaries"), string_map_into(&view.summaries, true));
        }
        // Per-view `data`-bag options and any unknown keys survive verbatim.
        for (name, value) in &view.data {
            entry.insert(key(name.as_str().unwrap_or_default()), value.clone());
        }
        views.push(Value::Mapping(entry));
    }
    if !views.is_empty() {
        out.insert(key("views"), Value::Sequence(views));
    }

    for name in ["newItemFolder", "newItemTemplate"] {
        if let Some(value) = get(&config.raw, name) {
            out.insert(key(name), value.clone());
        }
    }
    Ok(out)
}

fn default_view() -> BaseViewConfig {
    BaseViewConfig {
        name: "Default view".to_string(),
        view_type: "table".to_string(),
        ..BaseViewConfig::default()
    }
}

fn get<'a>(mapping: &'a Mapping, key: &str) -> Option<&'a Value> {
    mapping.get(Value::String(key.to_string()))
}

fn parse_views(raw: &Mapping) -> Result<Vec<BaseViewConfig>, BaseConfigError> {
    let Some(value) = get(raw, "views") else {
        return Ok(vec![default_view()]);
    };
    if value.is_null() {
        return Ok(vec![default_view()]);
    }
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape("`views` must be an array"))?;
    if sequence.is_empty() {
        return Ok(vec![default_view()]);
    }
    sequence
        .iter()
        .enumerate()
        .map(|(index, view)| parse_view(view, index))
        .collect()
}

fn parse_view(value: &Value, index: usize) -> Result<BaseViewConfig, BaseConfigError> {
    let mapping = value
        .as_mapping()
        .ok_or_else(|| shape(format!("views[{index}] must be an object")))?;
    let name = required_string(mapping, "name", index)?;
    let view_type = required_string(mapping, "type", index)?;
    let source = match get(mapping, "source") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(BaseSource::from_name(s)?),
        Some(_) => return Err(shape(format!("views[{index}].source must be a string"))),
    };

    let filters = match get(mapping, "filters") {
        None | Some(Value::Null) => None,
        Some(value) => {
            validate_filter(value, &format!("views[{index}].filters"))?;
            Some(value.clone())
        }
    };
    let sort = parse_sort(mapping, index)?;
    let order = parse_order(mapping, index)?;
    let limit = parse_limit(mapping, index)?;
    let group_by = parse_group_by(mapping, index)?;
    let group_order = parse_group_order(mapping, index)?;
    let summaries = parse_string_map(mapping, "summaries")?;
    let data = data_bag(mapping);

    Ok(BaseViewConfig {
        name,
        view_type,
        source,
        filters,
        sort,
        order,
        limit,
        group_by,
        group_order,
        summaries,
        data,
    })
}

/// The view's data-bag: every key the typed config does not consume, kept
/// verbatim so serialization round-trips unknown view options.
fn data_bag(mapping: &Mapping) -> Mapping {
    let mut out = Mapping::new();
    for (key, value) in mapping {
        let Some(key) = key.as_str() else {
            continue;
        };
        if VIEW_KEYS.contains(&key) {
            continue;
        }
        out.insert(Value::String(key.to_string()), value.clone());
    }
    out
}

fn required_string(mapping: &Mapping, key: &str, index: usize) -> Result<String, BaseConfigError> {
    get(mapping, key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| shape(format!("views[{index}].{key} must be a string")))
}

fn parse_sort(mapping: &Mapping, index: usize) -> Result<Vec<BaseSort>, BaseConfigError> {
    let Some(value) = get(mapping, "sort") else {
        return Ok(Vec::new());
    };
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape(format!("views[{index}].sort must be an array")))?;
    sequence
        .iter()
        .enumerate()
        .map(|(sort_index, entry)| {
            let entry = entry.as_mapping().ok_or_else(|| {
                shape(format!(
                    "views[{index}].sort[{sort_index}] must be an object"
                ))
            })?;
            let property = get(entry, "property")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    shape(format!(
                        "views[{index}].sort[{sort_index}].property must be a string"
                    ))
                })?;
            let direction = parse_direction(entry, index, sort_index)?;
            Ok(BaseSort {
                property: canonicalize(property),
                direction,
            })
        })
        .collect()
}

fn parse_direction(
    mapping: &Mapping,
    index: usize,
    sort_index: usize,
) -> Result<SortDirection, BaseConfigError> {
    match get(mapping, "direction") {
        None | Some(Value::Null) => Ok(SortDirection::Asc),
        Some(value) => {
            let raw = value.as_str().ok_or_else(|| {
                shape(format!(
                    "views[{index}].sort[{sort_index}].direction must be ASC or DESC"
                ))
            })?;
            direction_from(raw)
        }
    }
}

fn direction_from(raw: &str) -> Result<SortDirection, BaseConfigError> {
    if raw.eq_ignore_ascii_case("asc") {
        Ok(SortDirection::Asc)
    } else if raw.eq_ignore_ascii_case("desc") {
        Ok(SortDirection::Desc)
    } else {
        Err(shape(format!(
            "sort direction must be ASC or DESC, got {raw}"
        )))
    }
}

fn parse_order(mapping: &Mapping, index: usize) -> Result<Option<Vec<String>>, BaseConfigError> {
    let Some(value) = get(mapping, "order") else {
        return Ok(None);
    };
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape(format!("views[{index}].order must be an array")))?;
    let mut order = Vec::with_capacity(sequence.len());
    for entry in sequence {
        let property = entry
            .as_str()
            .ok_or_else(|| shape(format!("views[{index}].order entries must be strings")))?;
        // Stored files use short ids for note properties and `file` for the
        // implicit file object; restore the runtime/catalog spelling.
        order.push(canonicalize(property));
    }
    Ok(Some(order))
}

fn parse_limit(mapping: &Mapping, index: usize) -> Result<usize, BaseConfigError> {
    match get(mapping, "limit") {
        None | Some(Value::Null) => Ok(0),
        Some(value) => value.as_u64().map(|limit| limit as usize).ok_or_else(|| {
            shape(format!(
                "views[{index}].limit must be a non-negative integer"
            ))
        }),
    }
}

pub(crate) fn parse_group_by_value(
    value: &Value,
    index: usize,
) -> Result<BaseGroupBy, BaseConfigError> {
    let group = value
        .as_mapping()
        .ok_or_else(|| shape(format!("views[{index}].groupBy must be an object")))?;
    let property = get(group, "property")
        .and_then(Value::as_str)
        .ok_or_else(|| shape(format!("views[{index}].groupBy.property must be a string")))?;
    let direction = match get(group, "direction") {
        None | Some(Value::Null) => SortDirection::Asc,
        Some(value) => direction_from(
            value
                .as_str()
                .ok_or_else(|| shape(format!("views[{index}].groupBy.direction is invalid")))?,
        )?,
    };
    Ok(BaseGroupBy {
        property: canonicalize(property),
        direction,
    })
}

fn parse_group_by(mapping: &Mapping, index: usize) -> Result<Option<BaseGroupBy>, BaseConfigError> {
    let Some(value) = get(mapping, "groupBy") else {
        return Ok(None);
    };
    parse_group_by_value(value, index).map(Some)
}

/// `groupOrder` is a list of scalar group values. The raw YAML nodes are kept
/// so numbers, booleans and the `null` (no-value) marker stay distinguishable.
fn parse_group_order(
    mapping: &Mapping,
    index: usize,
) -> Result<Option<Vec<Value>>, BaseConfigError> {
    let Some(value) = get(mapping, "groupOrder") else {
        return Ok(None);
    };
    if value.is_null() {
        return Ok(None);
    }
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape(format!("views[{index}].groupOrder must be an array")))?;
    Ok(Some(sequence.clone()))
}

fn parse_display_names(raw: &Mapping) -> Result<BTreeMap<String, String>, BaseConfigError> {
    let mut names = BTreeMap::new();
    // Legacy `display` map migrates into property display names; an explicit
    // `properties.<id>.displayName` wins.
    if let Some(display) = get(raw, "display") {
        let display = display
            .as_mapping()
            .ok_or_else(|| shape("`display` must be an object"))?;
        for (key, value) in display {
            let (Some(key), Some(value)) = (key.as_str(), value.as_str()) else {
                return Err(shape("`display` values must be strings"));
            };
            names.insert(canonicalize(key), value.to_string());
        }
    }
    if let Some(properties) = get(raw, "properties") {
        let properties = properties
            .as_mapping()
            .ok_or_else(|| shape("`properties` must be an object"))?;
        for (key, value) in properties {
            let Some(key) = key.as_str() else {
                return Err(shape("`properties` keys must be strings"));
            };
            if value.is_null() {
                continue;
            }
            let property = value
                .as_mapping()
                .ok_or_else(|| shape(format!("properties.{key} must be an object")))?;
            if let Some(display) = get(property, "displayName") {
                let display = display.as_str().ok_or_else(|| {
                    shape(format!("properties.{key}.displayName must be a string"))
                })?;
                names.insert(canonicalize(key), display.to_string());
            }
        }
    }
    Ok(names)
}

fn parse_formulas(raw: &Mapping) -> Result<BTreeMap<String, String>, BaseConfigError> {
    let mut formulas = BTreeMap::new();
    let Some(value) = get(raw, "formulas") else {
        return Ok(formulas);
    };
    let mapping = value
        .as_mapping()
        .ok_or_else(|| shape("`formulas` must be an object"))?;
    for (key, value) in mapping {
        let (Some(key), Some(value)) = (key.as_str(), value.as_str()) else {
            return Err(shape("`formulas` values must be strings"));
        };
        formulas.insert(key.to_string(), value.to_string());
    }
    Ok(formulas)
}

fn parse_string_map(
    mapping: &Mapping,
    key: &str,
) -> Result<BTreeMap<String, String>, BaseConfigError> {
    let mut result = BTreeMap::new();
    let Some(value) = get(mapping, key) else {
        return Ok(result);
    };
    let entries = value
        .as_mapping()
        .ok_or_else(|| shape(format!("`{key}` must be an object")))?;
    for (name, source) in entries {
        let (Some(name), Some(source)) = (name.as_str(), source.as_str()) else {
            return Err(shape(format!("`{key}` values must be strings")));
        };
        result.insert(name.to_string(), source.to_string());
    }
    Ok(result)
}

/// A filter is a string expression or an object with **exactly one** of
/// `and`/`or`/`not`; the conjunction's value is an array of filters.
pub(crate) fn validate_filter(value: &Value, path: &str) -> Result<(), BaseConfigError> {
    match value {
        Value::String(_) => Ok(()),
        Value::Mapping(mapping) => {
            if mapping.len() != 1 {
                return Err(shape(format!(
                    "{path} must contain exactly one of `and`, `or`, or `not`"
                )));
            }
            let (key, value) = mapping.iter().next().expect("length checked");
            let key = key
                .as_str()
                .ok_or_else(|| shape(format!("{path} keys must be strings")))?;
            if !matches!(key, "and" | "or" | "not") {
                return Err(shape(format!(
                    "{path} may only use `and`, `or`, or `not`, got `{key}`"
                )));
            }
            let children = value
                .as_sequence()
                .ok_or_else(|| shape(format!("{path}.{key} must be an array of filters")))?;
            for (index, child) in children.iter().enumerate() {
                validate_filter(child, &format!("{path}.{key}[{index}]"))?;
            }
            Ok(())
        }
        _ => Err(shape(format!(
            "{path} must be an expression string or an object"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOURCE: &str = "\
# a comment that must survive
futureKey: keep me
filters:
  and:
    - 'file.ext == \"md\"'
    - or:
        - 'status == \"done\"'
        - not:
            - 'file.hasTag(\"draft\")'
views:
  - name: My table
    type: table
    futureViewOption: 42
    order:
      - status
    sort:
      - property: status
        direction: DESC
    limit: 25
properties:
  status:
    displayName: State
    futurePropertyOption: true
";

    #[test]
    fn round_trip_preserves_source_bytes() {
        let config = BaseConfig::parse(SOURCE).expect("parse");
        assert_eq!(config.to_string(), SOURCE);
        assert_eq!(config.views().len(), 1);
        assert_eq!(config.views()[0].name, "My table");
        assert_eq!(config.views()[0].limit, 25);
        assert_eq!(config.display_name("status"), Some("State"));
    }

    #[test]
    fn empty_document_gets_default_view() {
        let config = BaseConfig::parse("").expect("parse");
        assert_eq!(config.views().len(), 1);
        assert_eq!(config.views()[0].name, "Default view");
        assert_eq!(config.views()[0].view_type, "table");
    }

    #[test]
    fn rejects_filters_with_two_conjunction_keys() {
        let source = "filters:\n  and: []\n  or: []\n";
        assert!(BaseConfig::parse(source).is_err());
    }

    #[test]
    fn parses_group_order_scalars_without_churning_source() {
        let source =
            "views:\n  - name: Board\n    type: kanban\n    groupOrder: [todo, done, null, 3]\n";
        let config = BaseConfig::parse(source).expect("parse");
        let order = config.views()[0].group_order.as_ref().expect("groupOrder");
        assert_eq!(order.len(), 4);
        assert_eq!(config.to_string(), source);
    }

    #[test]
    fn patch_edits_a_view_and_keeps_unknown_keys() {
        let patch: BaseConfigPatch = serde_json::from_str(
            r#"{"sort":[{"property":"status","direction":"DESC"}],"limit":5,"order":["status"]}"#,
        )
        .expect("patch json");
        let written = BaseConfig::parse(SOURCE)
            .expect("parse")
            .patch(&patch)
            .expect("patch");
        assert!(written.contains("futureKey: keep me"));
        assert!(written.contains("futureViewOption: 42"));
        assert!(written.contains("direction: DESC"));
        assert!(written.contains("limit: 5"));
        let reparsed = BaseConfig::parse(&written).expect("reparse");
        assert_eq!(reparsed.views()[0].limit, 5);
        assert_eq!(reparsed.views()[0].sort[0].property, "status");
    }

    #[test]
    fn explicit_null_clears_a_setting() {
        let source = "views:\n  - name: T\n    type: table\n    limit: 9\n    sort:\n      - property: status\n        direction: ASC\n";
        let patch: BaseConfigPatch =
            serde_json::from_str(r#"{"limit":null,"sort":null}"#).expect("patch json");
        let written = BaseConfig::parse(source).unwrap().patch(&patch).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(reparsed.views()[0].limit, 0);
        assert!(reparsed.views()[0].sort.is_empty());
    }

    #[test]
    fn patch_rejects_unparseable_filter_expressions() {
        let patch: BaseConfigPatch = serde_json::from_str(r#"{"filters":"status =="}"#).unwrap();
        let source = "views:\n  - name: T\n    type: table\n";
        let config = BaseConfig::parse(source).unwrap();
        assert!(config.patch(&patch).is_err());
        assert_eq!(config.to_string(), source);
    }

    #[test]
    fn patch_accepts_valid_filter_expressions() {
        let patch: BaseConfigPatch =
            serde_json::from_str(r#"{"filters":"status == \"done\""}"#).unwrap();
        let written = BaseConfig::parse("views:\n  - name: T\n    type: table\n")
            .unwrap()
            .patch(&patch)
            .unwrap();
        assert!(written.contains("status == \"done\""));
    }

    #[test]
    fn patch_renames_and_deletes_views() {
        let source = "views:\n  - name: One\n    type: table\n  - name: Two\n    type: cards\n";
        let rename: BaseConfigPatch =
            serde_json::from_str(r#"{"rename_view":{"from":"One","to":"First"}}"#).unwrap();
        let renamed = BaseConfig::parse(source).unwrap().patch(&rename).unwrap();
        let names: Vec<_> = BaseConfig::parse(&renamed)
            .unwrap()
            .views()
            .iter()
            .map(|view| view.name.clone())
            .collect();
        assert_eq!(names, ["First", "Two"]);

        let delete: BaseConfigPatch =
            serde_json::from_str(r#"{"delete_view":"Two","view":"Two"}"#).unwrap();
        let deleted = BaseConfig::parse(&renamed).unwrap().patch(&delete).unwrap();
        assert_eq!(BaseConfig::parse(&deleted).unwrap().views().len(), 1);

        let last: BaseConfigPatch = serde_json::from_str(r#"{"delete_view":"First"}"#).unwrap();
        assert!(BaseConfig::parse(&deleted).unwrap().patch(&last).is_err());
    }

    #[test]
    fn patch_can_add_a_view() {
        let patch: BaseConfigPatch =
            serde_json::from_str(r#"{"add_view":{"name":"Gallery","type":"cards"}}"#).unwrap();
        let written = BaseConfig::parse(SOURCE).unwrap().patch(&patch).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(reparsed.views().len(), 2);
        assert_eq!(reparsed.views()[1].view_type, "cards");
    }

    #[test]
    fn patch_edits_global_filters_view_type_and_view_data_preserving_unknown_keys() {
        let patch: BaseConfigPatch = serde_json::from_str(
            r#"{
                "global_filters": "status != \"archived\"",
                "view_type": "cards",
                "view_data": {
                    "cardSize": 260,
                    "rowHeight": "tall",
                    "image": "cover",
                    "imageFit": "cover",
                    "imageAspectRatio": 1.5,
                    "foldersFirst": true,
                    "limit": 40
                }
            }"#,
        )
        .unwrap();
        let written = BaseConfig::parse(SOURCE).unwrap().patch(&patch).unwrap();
        assert!(written.contains("futureKey: keep me"));
        assert!(written.contains("futureViewOption: 42"));
        assert!(written.contains("futurePropertyOption: true"));

        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.global_filters().and_then(Value::as_str),
            Some("status != \"archived\"")
        );
        let view = &reparsed.views()[0];
        assert_eq!(view.view_type, "cards");
        assert_eq!(view.limit, 40);
        assert_eq!(
            get(&view.data, "cardSize").and_then(Value::as_u64),
            Some(260)
        );
        assert_eq!(
            get(&view.data, "rowHeight").and_then(Value::as_str),
            Some("tall")
        );
        assert_eq!(
            get(&view.data, "image").and_then(Value::as_str),
            Some("cover")
        );
        assert_eq!(
            get(&view.data, "foldersFirst").and_then(Value::as_bool),
            Some(true)
        );
        assert_eq!(
            get(&view.data, "futureViewOption").and_then(Value::as_u64),
            Some(42)
        );

        // Removing one view_data key with null preserves other keys.
        let remove_key: BaseConfigPatch =
            serde_json::from_str(r#"{"global_filters": null, "view_data": {"cardSize": null}}"#)
                .unwrap();
        let written2 = reparsed.patch(&remove_key).unwrap();
        let reparsed2 = BaseConfig::parse(&written2).unwrap();
        assert!(reparsed2.global_filters().is_none());
        assert!(get(&reparsed2.views()[0].data, "cardSize").is_none());
        assert_eq!(
            get(&reparsed2.views()[0].data, "futureViewOption").and_then(Value::as_u64),
            Some(42)
        );
    }

    #[test]
    fn patch_edits_formulas_and_properties_preserving_unknown_property_keys() {
        let patch: BaseConfigPatch = serde_json::from_str(
            r#"{
                "formulas": {"score": "rating * 2", "label": "formula.score"},
                "properties": {
                    "status": {"displayName": "Workflow", "summary": "count"},
                    "priority": {"displayName": "Prio"}
                }
            }"#,
        )
        .unwrap();
        let written = BaseConfig::parse(SOURCE).unwrap().patch(&patch).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.formulas().get("score").map(String::as_str),
            Some("rating * 2")
        );
        assert_eq!(reparsed.display_name("status"), Some("Workflow"));
        assert_eq!(reparsed.display_name("priority"), Some("Prio"));
        let raw_props = get(reparsed.raw(), "properties")
            .and_then(Value::as_mapping)
            .unwrap();
        let status_map = get(raw_props, "status")
            .and_then(Value::as_mapping)
            .unwrap();
        assert_eq!(
            get(status_map, "summary").and_then(Value::as_str),
            Some("count")
        );
        assert_eq!(
            get(status_map, "futurePropertyOption").and_then(Value::as_bool),
            Some(true)
        );

        // Clearing displayName with null removes it from display_name().
        let clear_display: BaseConfigPatch = serde_json::from_str(
            r#"{"formulas": {"label": null}, "properties": {"status": {"displayName": null}}}"#,
        )
        .unwrap();
        let written2 = reparsed.patch(&clear_display).unwrap();
        let reparsed2 = BaseConfig::parse(&written2).unwrap();
        assert!(!reparsed2.formulas().contains_key("label"));
        assert!(reparsed2.formulas().contains_key("score"));
        assert_eq!(reparsed2.display_name("status"), None);

        // Circular formulas are rejected.
        let cycle: BaseConfigPatch =
            serde_json::from_str(r#"{"formulas": {"a": "formula.b + 1", "b": "formula.a + 1"}}"#)
                .unwrap();
        assert!(reparsed2.patch(&cycle).is_err());
    }

    #[test]
    fn patch_duplicates_and_reorders_views() {
        let source = "views:\n  - name: One\n    type: cards\n    cardSize: 200\n  - name: Two\n    type: table\n";
        let dup: BaseConfigPatch =
            serde_json::from_str(r#"{"duplicate_view":{"from":"One","to":"One Copy"}}"#).unwrap();
        let written = BaseConfig::parse(source).unwrap().patch(&dup).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        let names: Vec<_> = reparsed.views().iter().map(|v| v.name.as_str()).collect();
        assert_eq!(names, ["One", "One Copy", "Two"]);
        assert_eq!(
            get(&reparsed.views()[1].data, "cardSize").and_then(Value::as_u64),
            Some(200)
        );

        let reorder: BaseConfigPatch =
            serde_json::from_str(r#"{"reorder_views":["Two","One Copy","One"]}"#).unwrap();
        let written2 = reparsed.patch(&reorder).unwrap();
        let reparsed2 = BaseConfig::parse(&written2).unwrap();
        let names2: Vec<_> = reparsed2.views().iter().map(|v| v.name.as_str()).collect();
        assert_eq!(names2, ["Two", "One Copy", "One"]);

        let bad_reorder: BaseConfigPatch =
            serde_json::from_str(r#"{"reorder_views":["Two","Missing"]}"#).unwrap();
        assert!(reparsed2.patch(&bad_reorder).is_err());
    }

    #[test]
    fn source_defaults_to_files_and_round_trips_tasks() {
        let plain = BaseConfig::parse(SOURCE).unwrap();
        assert_eq!(plain.base_source(), BaseSource::Files);
        assert_eq!(plain.effective_source(&plain.views()[0]), BaseSource::Files);
        assert!(!plain.to_yaml().unwrap().contains("source:"));

        let tasks =
            BaseConfig::parse("source: tasks\nviews:\n  - name: T\n    type: table\n").unwrap();
        assert_eq!(tasks.base_source(), BaseSource::Tasks);
        assert_eq!(tasks.effective_source(&tasks.views()[0]), BaseSource::Tasks);
        assert!(tasks.to_yaml().unwrap().contains("source: tasks"));

        // Patching `source` targets the selected view, leaving top-level fallback intact.
        let patch: BaseConfigPatch = serde_json::from_str(r#"{"source":"tasks"}"#).unwrap();
        let written = plain.patch(&patch).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(reparsed.base_source(), BaseSource::Files);
        assert_eq!(
            reparsed.effective_source(&reparsed.views()[0]),
            BaseSource::Tasks
        );
        assert!(written.contains("source: tasks"));
        assert!(!reparsed.views()[0].data.contains_key(key("source")));

        // Clearing a view override falls back to top-level `source`.
        let clear: BaseConfigPatch = serde_json::from_str(r#"{"source":null}"#).unwrap();
        let cleared = reparsed.patch(&clear).unwrap();
        let cleared_cfg = BaseConfig::parse(&cleared).unwrap();
        assert_eq!(
            cleared_cfg.effective_source(&cleared_cfg.views()[0]),
            BaseSource::Files
        );
        assert!(!cleared.contains("source:"));

        // Explicit `files` override on a view under top-level `source: tasks` survives round-trip.
        let to_files: BaseConfigPatch = serde_json::from_str(r#"{"source":"files"}"#).unwrap();
        let overridden = tasks.patch(&to_files).unwrap();
        let overridden_cfg = BaseConfig::parse(&overridden).unwrap();
        assert_eq!(overridden_cfg.base_source(), BaseSource::Tasks);
        assert_eq!(
            overridden_cfg.effective_source(&overridden_cfg.views()[0]),
            BaseSource::Files
        );
        assert!(overridden.contains("source: files"));

        assert!(BaseConfig::parse("source: bogus\n").is_err());
        assert!(BaseConfig::parse("views:\n  - name: T\n    type: table\n    source: bogus\n").is_err());
    }

    #[test]
    fn source_switch_smart_seeds_and_prunes_incompatible_fields() {
        // No-order view seeds the tasks defaults on switch to tasks, and
        // the identity-only default on switch back to files.
        let plain = BaseConfig::parse("views:\n  - name: T\n    type: table\n").unwrap();
        let to_tasks: BaseConfigPatch = serde_json::from_str(r#"{"source":"tasks"}"#).unwrap();
        let written = plain.patch(&to_tasks).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(crate::catalog::default_order(BaseSource::Tasks))
        );
        let to_files: BaseConfigPatch = serde_json::from_str(r#"{"source":"files"}"#).unwrap();
        let back = reparsed.patch(&to_files).unwrap();
        let reparsed = BaseConfig::parse(&back).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(crate::catalog::default_order(BaseSource::Files))
        );

        // Customised Files order with no task columns smart-seeds Tasks defaults.
        let custom_files = BaseConfig::parse(
            "views:\n  - name: T\n    type: table\n    order: [file.link, file.name, aliases, date]\n    sort:\n      - property: file.name\n        direction: ASC\n    groupBy:\n      property: tasks.total\n      direction: ASC\n    groupOrder: ['1', '2']\n    summaries:\n      tasks.total: sum\n      file.size: sum\n",
        )
        .unwrap();
        let written = custom_files.patch(&to_tasks).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(crate::catalog::default_order(BaseSource::Tasks))
        );
        assert_eq!(reparsed.views()[0].sort.len(), 1);
        assert_eq!(reparsed.views()[0].sort[0].property, "file.name");
        assert!(reparsed.views()[0].group_by.is_none());
        assert!(reparsed.views()[0].group_order.is_none());
        assert!(!reparsed.views()[0].summaries.contains_key("tasks.total"));
        assert!(reparsed.views()[0].summaries.contains_key("file.size"));

        // A customised order that already has task columns is preserved.
        let custom =
            BaseConfig::parse("views:\n  - name: T\n    type: table\n    order: [due, status]\n")
                .unwrap();
        let written = custom.patch(&to_tasks).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(vec!["due".to_string(), "status".to_string()])
        );

        // Switching Tasks -> Files drops strict task-only columns while keeping shared ones.
        let tasks_mixed = BaseConfig::parse(
            "views:\n  - name: T\n    type: table\n    source: tasks\n    order: [description, due, status, file.name]\n    sort:\n      - property: due\n        direction: ASC\n      - property: file.name\n        direction: ASC\n    groupBy:\n      property: completed\n      direction: ASC\n    groupOrder: [true, false]\n    summaries:\n      line: count\n      status: unique\n",
        )
        .unwrap();
        let back_to_files = tasks_mixed.patch(&to_files).unwrap();
        let reparsed = BaseConfig::parse(&back_to_files).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(vec!["status".to_string(), "file.name".to_string()])
        );
        assert_eq!(reparsed.views()[0].sort.len(), 1);
        assert_eq!(reparsed.views()[0].sort[0].property, "file.name");
        assert!(reparsed.views()[0].group_by.is_none());
        assert!(reparsed.views()[0].group_order.is_none());
        assert!(!reparsed.views()[0].summaries.contains_key("line"));
        assert!(reparsed.views()[0].summaries.contains_key("status"));

        // Re-selecting the current source does not reseed anything.
        let written = custom.patch(&to_files).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(vec!["due".to_string(), "status".to_string()])
        );

        // A view added under the tasks source starts with its defaults.
        let tasks =
            BaseConfig::parse("source: tasks\nviews:\n  - name: T\n    type: table\n").unwrap();
        let add: BaseConfigPatch =
            serde_json::from_str(r#"{"add_view":{"name":"New","type":"table"}}"#).unwrap();
        let written = tasks.patch(&add).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.views()[1].order,
            Some(crate::catalog::default_order(BaseSource::Tasks))
        );

        // An explicit order in the same patch as the switch wins.
        let both: BaseConfigPatch =
            serde_json::from_str(r#"{"source":"tasks","order":["status"]}"#).unwrap();
        let written = plain.patch(&both).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(reparsed.views()[0].order, Some(vec!["status".to_string()]));
    }

    #[test]
    fn file_alias_canonicalizes_across_order_group_sort_and_roundtrips() {
        let source = "views:\n  - name: T\n    type: table\n    order: [file, file.name]\n    groupBy:\n      property: file\n      direction: ASC\n    sort:\n      - property: file\n        direction: DESC\n";
        let config = BaseConfig::parse(source).unwrap();
        let view = &config.views()[0];
        assert_eq!(
            view.order,
            Some(vec!["file.file".to_string(), "file.name".to_string()])
        );
        assert_eq!(
            view.group_by.as_ref().map(|g| g.property.as_str()),
            Some("file.file")
        );
        assert_eq!(view.sort[0].property, "file.file");

        let written = config.to_yaml().unwrap();
        assert!(written.contains("- file\n"));
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(
            reparsed.views()[0].order,
            Some(vec!["file.file".to_string(), "file.name".to_string()])
        );
        assert_eq!(
            reparsed.views()[0].group_by.as_ref().map(|g| g.property.as_str()),
            Some("file.file")
        );
        assert_eq!(reparsed.views()[0].sort[0].property, "file.file");

        let patch: BaseConfigPatch = serde_json::from_str(
            r#"{"order":["file.file"],"group_by":{"property":"file","direction":"asc"},"sort":[{"property":"file.file","direction":"asc"}]}"#,
        )
        .unwrap();
        let written = BaseConfig::parse(source).unwrap().patch(&patch).unwrap();
        let reparsed = BaseConfig::parse(&written).unwrap();
        assert_eq!(reparsed.views()[0].order, Some(vec!["file.file".to_string()]));
        assert_eq!(
            reparsed.views()[0].group_by.as_ref().map(|g| g.property.as_str()),
            Some("file.file")
        );
        assert_eq!(reparsed.views()[0].sort[0].property, "file.file");
    }
}
