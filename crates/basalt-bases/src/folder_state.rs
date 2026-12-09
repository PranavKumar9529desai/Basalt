//! Persisted folder-base state, path normalization, natural name sorting,
//! and Obsidian `.base` YAML export helpers.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap};

use basalt_vault::tree::natural_cmp;
use serde_yaml_ng::Value as YamlValue;

use crate::config::{
    apply_formulas_patch, de_canonicalize, parse_group_by_value, validate_filter, BaseConfigError,
    BaseConfigPatch, BaseGroupBy, BaseSort, SortDirection,
};
use crate::query::{BaseError, BaseResult, CandidateRow};

/// Sort direction for persisted folder base state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum FolderSortDirection {
    Asc,
    Desc,
}

/// Sort entry persisted for a `folder base` in `WorkspaceDb`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
pub struct FolderBaseSort {
    pub property: String,
    pub direction: FolderSortDirection,
}

impl FolderBaseSort {
    pub(crate) fn to_base_sort(&self) -> BaseSort {
        BaseSort {
            property: self.property.clone(),
            direction: match self.direction {
                FolderSortDirection::Asc => SortDirection::Asc,
                FolderSortDirection::Desc => SortDirection::Desc,
            },
        }
    }
}

/// Persisted per-folder customization for a `folder base` (ADR-0121).
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
pub struct FolderBaseState {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub view_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sort: Option<Vec<FolderBaseSort>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folders_first: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub manual_order: Option<Vec<String>>,
}

impl FolderBaseState {
    /// Whether this folder state carries any non-default customization.
    pub fn is_empty(&self) -> bool {
        self.view_type.is_none()
            && self.sort.is_none()
            && self.folders_first.is_none()
            && self.manual_order.is_none()
    }

    pub(crate) fn is_manual_active(&self, effective_sort: &[BaseSort]) -> bool {
        if let Some(first) = effective_sort.first() {
            return first.property == "manual";
        }
        self.sort.is_none() && self.manual_order.is_some()
    }

    /// Row-key positions: file rows key by vault path, task rows by path-and-line.
    pub(crate) fn manual_positions(&self) -> HashMap<&str, usize> {
        self.manual_order
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .enumerate()
            .map(|(index, name)| (name.as_str(), index))
            .collect()
    }
}

/// Full persisted view config for a virtual `folder base` (`ADR-0121` + `ADR-0128`),
/// flattening [`FolderBaseState`] for backward-compatible `WorkspaceDb` JSON storage.
/// Re-exported from `basalt-bases` once `lib.rs` / #327 wires `FolderBaseStatePatch`.
#[allow(dead_code)]
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
pub struct FolderBaseViewState {
    #[serde(flatten)]
    pub base: FolderBaseState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "unknown")]
    pub filters: Option<YamlValue>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "unknown")]
    pub global_filters: Option<YamlValue>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub order: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub group_by: Option<BaseGroupBy>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "unknown")]
    pub group_order: Option<Vec<YamlValue>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub limit: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub summaries: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "Record<string, unknown>")]
    pub view_data: Option<BTreeMap<String, YamlValue>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub formulas: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub display_names: Option<BTreeMap<String, String>>,
}

#[allow(dead_code)]
impl FolderBaseViewState {
    /// Whether this folder view state carries any non-default customization.
    pub fn is_empty(&self) -> bool {
        self.base.is_empty()
            && self.filters.is_none()
            && self.global_filters.is_none()
            && self.order.is_none()
            && self.group_by.is_none()
            && self.group_order.is_none()
            && self.limit.is_none()
            && self.summaries.is_none()
            && self.view_data.is_none()
            && self.formulas.is_none()
            && self.display_names.is_none()
    }

    /// Apply a [`BaseConfigPatch`] onto this virtual `folder base` state.
    pub fn apply_config_patch(&mut self, patch: &BaseConfigPatch) -> Result<(), BaseConfigError> {
        if let Some(vt) = &patch.view_type {
            if !crate::is_supported_view_type(vt) {
                return Err(BaseConfigError::Shape(format!(
                    "unsupported view type: {vt}"
                )));
            }
            self.base.view_type = Some(vt.clone());
        }
        if let Some(filters) = patch.filters.value() {
            self.filters = parse_optional_filter(filters, "filters")?;
        }
        if let Some(global) = patch.global_filters.value() {
            self.global_filters = parse_optional_filter(global, "filters")?;
        }
        if let Some(order) = patch.order.value() {
            self.order = match order {
                YamlValue::Null => None,
                YamlValue::Sequence(items) => Some(
                    items
                        .iter()
                        .map(|item| {
                            item.as_str().map(de_canonicalize).ok_or_else(|| {
                                BaseConfigError::Shape("order entries must be strings".into())
                            })
                        })
                        .collect::<Result<Vec<_>, _>>()?,
                ),
                _ => {
                    return Err(BaseConfigError::Shape(
                        "order must be an array or null".into(),
                    ))
                }
            };
        }
        if let Some(group) = patch.group_by.value() {
            self.group_by = if group.is_null() {
                None
            } else {
                Some(parse_group_by_value(group, 0)?)
            };
        }
        if let Some(group_order) = patch.group_order.value() {
            self.group_order = match group_order {
                YamlValue::Null => None,
                YamlValue::Sequence(items) => Some(items.clone()),
                _ => {
                    return Err(BaseConfigError::Shape(
                        "groupOrder must be an array or null".into(),
                    ))
                }
            };
        }
        if let Some(limit) = patch.limit.value() {
            self.limit = match limit {
                YamlValue::Null => None,
                YamlValue::Number(n) => Some(n.as_u64().ok_or_else(|| {
                    BaseConfigError::Shape("limit must be a non-negative integer".into())
                })? as usize),
                _ => {
                    return Err(BaseConfigError::Shape(
                        "limit must be a non-negative integer or null".into(),
                    ))
                }
            };
        }
        if let Some(summaries) = patch.summaries.value() {
            self.summaries = parse_optional_string_map(summaries, "summaries")?;
        }
        if let Some(view_data) = patch.view_data.value() {
            self.apply_view_data(view_data)?;
        }
        if let Some(formulas) = patch.formulas.value() {
            if formulas.is_null() {
                self.formulas = None;
            } else {
                let mut map = self.formulas.take().unwrap_or_default();
                apply_formulas_patch(&mut map, formulas)?;
                self.formulas = if map.is_empty() { None } else { Some(map) };
            }
        }
        if let Some(props) = patch.properties.value() {
            self.apply_properties_patch(props)?;
        }
        Ok(())
    }

    fn apply_view_data(&mut self, value: &YamlValue) -> Result<(), BaseConfigError> {
        match value {
            YamlValue::Null => self.view_data = None,
            YamlValue::Mapping(mapping) => {
                let mut data = self.view_data.take().unwrap_or_default();
                for (k, v) in mapping {
                    let k_str = k.as_str().ok_or_else(|| {
                        BaseConfigError::Shape("view_data keys must be strings".into())
                    })?;
                    if k_str == "foldersFirst" {
                        self.base.folders_first = v.as_bool();
                    }
                    if v.is_null() {
                        data.remove(k_str);
                    } else {
                        data.insert(k_str.to_string(), v.clone());
                    }
                }
                self.view_data = if data.is_empty() { None } else { Some(data) };
            }
            _ => {
                return Err(BaseConfigError::Shape(
                    "view_data must be an object or null".into(),
                ))
            }
        }
        Ok(())
    }

    fn apply_properties_patch(&mut self, value: &YamlValue) -> Result<(), BaseConfigError> {
        match value {
            YamlValue::Null => self.display_names = None,
            YamlValue::Mapping(mapping) => {
                let mut names = self.display_names.take().unwrap_or_default();
                for (prop_k, prop_v) in mapping {
                    let prop_name = prop_k.as_str().ok_or_else(|| {
                        BaseConfigError::Shape("properties keys must be strings".into())
                    })?;
                    if prop_v.is_null() {
                        names.remove(prop_name);
                        continue;
                    }
                    let prop_map = prop_v.as_mapping().ok_or_else(|| {
                        BaseConfigError::Shape(format!(
                            "properties.{prop_name} must be an object or null"
                        ))
                    })?;
                    if let Some(display) = prop_map.get(YamlValue::String("displayName".into())) {
                        if display.is_null() {
                            names.remove(prop_name);
                        } else {
                            let s = display.as_str().ok_or_else(|| {
                                BaseConfigError::Shape(format!(
                                    "properties.{prop_name}.displayName must be a string"
                                ))
                            })?;
                            names.insert(prop_name.to_string(), s.to_string());
                        }
                    }
                }
                self.display_names = if names.is_empty() { None } else { Some(names) };
            }
            _ => {
                return Err(BaseConfigError::Shape(
                    "properties must be an object or null".into(),
                ))
            }
        }
        Ok(())
    }
}

/// Output of evaluating a `folder base` with persisted `WorkspaceDb` state.
#[derive(Debug, Clone)]
pub struct FolderBaseEvaluation {
    pub result: BaseResult,
    /// Present when persisted `manual_order` changed during evaluation:
    /// legacy child names migrated to row keys and stale entries pruned.
    /// Callers persist this back so storage converges to the row-key format.
    pub migrated_manual_order: Option<Vec<String>>,
}

/// Compare two entries by natural display title, tie-breaking on natural file name.
pub(crate) fn compare_natural_file_names(
    left_title: &str,
    left_name: &str,
    right_title: &str,
    right_name: &str,
) -> Ordering {
    natural_cmp(left_title, right_title).then_with(|| natural_cmp(left_name, right_name))
}

pub(crate) fn compare_manual_keys(
    left_key: &str,
    left_title: &str,
    left_name: &str,
    right_key: &str,
    right_title: &str,
    right_name: &str,
    positions: &HashMap<&str, usize>,
) -> Ordering {
    match (positions.get(left_key), positions.get(right_key)) {
        (Some(l), Some(r)) => l.cmp(r),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => compare_natural_file_names(left_title, left_name, right_title, right_name),
    }
}

/// Migrate a folder state's persisted manual order to row keys against the
/// current candidates. Returns the effective state plus, when the stored
/// order changed (legacy child names converted or stale entries dropped),
/// the migrated row-key list for the caller to persist back.
pub(crate) fn migrate_folder_state(
    folder_state: Option<&FolderBaseState>,
    candidates: &[CandidateRow],
) -> (FolderBaseState, Option<Vec<String>>) {
    let Some(state) = folder_state else {
        return (FolderBaseState::default(), None);
    };
    let Some(order) = &state.manual_order else {
        return (state.clone(), None);
    };
    let pairs: Vec<(String, String)> = candidates
        .iter()
        .map(|c| {
            (
                c.row_id.clone(),
                crate::manual_order_migration::file_name_of_row_key(&c.row_id).to_string(),
            )
        })
        .collect();
    let (migrated, changed) = crate::manual_order_migration::migrate_manual_order(order, &pairs);
    if !changed {
        return (state.clone(), None);
    }
    let mut next = state.clone();
    next.manual_order = Some(migrated.clone());
    (next, Some(migrated))
}

/// Normalize a folder path (strip optional `folder://`, convert backslashes, trim `/`).
pub fn normalize_folder_path(folder_path: &str) -> String {
    folder_path
        .strip_prefix("folder://")
        .unwrap_or(folder_path)
        .replace('\\', "/")
        .trim_matches('/')
        .to_string()
}

/// Vault-relative path to `<folderName>.base` inside `folder_path`, or `None` for root.
pub fn folder_base_path(folder_path: &str) -> Option<String> {
    let normalized = normalize_folder_path(folder_path);
    if normalized.is_empty() {
        return None;
    }
    let folder_name = normalized.rsplit('/').next()?;
    if folder_name.is_empty() {
        return None;
    }
    Some(format!("{normalized}/{folder_name}.base"))
}

#[allow(dead_code)]
fn parse_optional_filter(
    value: &YamlValue,
    path: &str,
) -> Result<Option<YamlValue>, BaseConfigError> {
    if value.is_null() {
        return Ok(None);
    }
    validate_filter(value, path)?;
    crate::filter::lower_filter(value)
        .map_err(|e| BaseConfigError::Shape(format!("invalid filter expression: {e}")))?;
    Ok(Some(value.clone()))
}

#[allow(dead_code)]
fn parse_optional_string_map(
    value: &YamlValue,
    field: &str,
) -> Result<Option<BTreeMap<String, String>>, BaseConfigError> {
    match value {
        YamlValue::Null => Ok(None),
        YamlValue::Mapping(mapping) => {
            let mut out = BTreeMap::new();
            for (k, v) in mapping {
                let (Some(k), Some(v)) = (k.as_str(), v.as_str()) else {
                    return Err(BaseConfigError::Shape(format!(
                        "{field} values must be strings"
                    )));
                };
                out.insert(k.to_string(), v.to_string());
            }
            Ok(Some(out))
        }
        _ => Err(BaseConfigError::Shape(format!(
            "{field} must be an object or null"
        ))),
    }
}

/// Render an Obsidian-compatible `.base` YAML document for a `folder base`.
pub fn render_folder_base_yaml(
    folder_path: &str,
    state: &FolderBaseState,
) -> Result<String, BaseError> {
    let view_state = FolderBaseViewState {
        base: state.clone(),
        ..Default::default()
    };
    render_folder_base_view_yaml(folder_path, &view_state)
}

/// Render an Obsidian-compatible `.base` YAML document for a full [`FolderBaseViewState`].
pub fn render_folder_base_view_yaml(
    folder_path: &str,
    state: &FolderBaseViewState,
) -> Result<String, BaseError> {
    use serde_yaml_ng::Mapping;

    let normalized = normalize_folder_path(folder_path);
    let view_type = state
        .base
        .view_type
        .as_deref()
        .filter(|vt| crate::is_supported_view_type(vt))
        .unwrap_or("cards");

    let escaped = normalized.replace('\\', "\\\\").replace('"', "\\\"");
    let folder_filter = YamlValue::String(format!("file.inFolder(\"{escaped}\")"));
    let root_filter = match &state.global_filters {
        Some(global) => {
            let mut and_map = Mapping::new();
            and_map.insert(
                YamlValue::String("and".into()),
                YamlValue::Sequence(vec![folder_filter, global.clone()]),
            );
            YamlValue::Mapping(and_map)
        }
        None => folder_filter,
    };

    let mut doc = Mapping::new();
    doc.insert(YamlValue::String("filters".into()), root_filter);

    if let Some(formulas) = &state.formulas {
        if !formulas.is_empty() {
            let mut map = Mapping::new();
            for (k, v) in formulas {
                map.insert(YamlValue::String(k.clone()), YamlValue::String(v.clone()));
            }
            doc.insert(
                YamlValue::String("formulas".into()),
                YamlValue::Mapping(map),
            );
        }
    }
    if let Some(display_names) = &state.display_names {
        if !display_names.is_empty() {
            let mut props = Mapping::new();
            for (k, v) in display_names {
                let mut entry = Mapping::new();
                entry.insert(
                    YamlValue::String("displayName".into()),
                    YamlValue::String(v.clone()),
                );
                props.insert(
                    YamlValue::String(de_canonicalize(k)),
                    YamlValue::Mapping(entry),
                );
            }
            doc.insert(
                YamlValue::String("properties".into()),
                YamlValue::Mapping(props),
            );
        }
    }

    let mut view = Mapping::new();
    view.insert(
        YamlValue::String("name".into()),
        YamlValue::String("Default view".into()),
    );
    view.insert(
        YamlValue::String("type".into()),
        YamlValue::String(view_type.to_string()),
    );
    if let Some(filters) = &state.filters {
        view.insert(YamlValue::String("filters".into()), filters.clone());
    }
    if let Some(group_by) = &state.group_by {
        let mut g = Mapping::new();
        g.insert(
            YamlValue::String("property".into()),
            YamlValue::String(de_canonicalize(&group_by.property)),
        );
        g.insert(
            YamlValue::String("direction".into()),
            YamlValue::String(match group_by.direction {
                SortDirection::Asc => "ASC".into(),
                SortDirection::Desc => "DESC".into(),
            }),
        );
        view.insert(YamlValue::String("groupBy".into()), YamlValue::Mapping(g));
    }
    if let Some(group_order) = &state.group_order {
        view.insert(
            YamlValue::String("groupOrder".into()),
            YamlValue::Sequence(group_order.clone()),
        );
    }
    if let Some(order) = &state.order {
        view.insert(
            YamlValue::String("order".into()),
            YamlValue::Sequence(
                order
                    .iter()
                    .map(|p| YamlValue::String(de_canonicalize(p)))
                    .collect(),
            ),
        );
    }
    let sort_items: Vec<YamlValue> = state
        .base
        .sort
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .filter(|entry| entry.property != "manual")
        .map(|entry| {
            let mut m = Mapping::new();
            m.insert(
                YamlValue::String("property".into()),
                YamlValue::String(de_canonicalize(&entry.property)),
            );
            m.insert(
                YamlValue::String("direction".into()),
                YamlValue::String(match entry.direction {
                    FolderSortDirection::Asc => "ASC".into(),
                    FolderSortDirection::Desc => "DESC".into(),
                }),
            );
            YamlValue::Mapping(m)
        })
        .collect();
    if !sort_items.is_empty() {
        view.insert(
            YamlValue::String("sort".into()),
            YamlValue::Sequence(sort_items),
        );
    }
    if let Some(limit) = state.limit {
        if limit > 0 {
            view.insert(
                YamlValue::String("limit".into()),
                YamlValue::Number((limit as u64).into()),
            );
        }
    }
    if let Some(summaries) = &state.summaries {
        if !summaries.is_empty() {
            let mut m = Mapping::new();
            for (k, v) in summaries {
                m.insert(
                    YamlValue::String(de_canonicalize(k)),
                    YamlValue::String(v.clone()),
                );
            }
            view.insert(YamlValue::String("summaries".into()), YamlValue::Mapping(m));
        }
    }
    if let Some(view_data) = &state.view_data {
        for (k, v) in view_data {
            view.insert(YamlValue::String(k.clone()), v.clone());
        }
    }

    doc.insert(
        YamlValue::String("views".into()),
        YamlValue::Sequence(vec![YamlValue::Mapping(view)]),
    );

    serde_yaml_ng::to_string(&YamlValue::Mapping(doc))
        .map_err(|error| BaseError::Config(BaseConfigError::Yaml(error.to_string())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_base_path_computes_self_config_path() {
        assert_eq!(folder_base_path(""), None);
        assert_eq!(folder_base_path("/"), None);
        assert_eq!(
            folder_base_path("projects"),
            Some("projects/projects.base".to_string())
        );
        assert_eq!(
            folder_base_path("folder://projects/sub/"),
            Some("projects/sub/sub.base".to_string())
        );
    }

    #[test]
    fn render_folder_base_yaml_omits_manual_sort() {
        let state = FolderBaseState {
            view_type: Some("list".to_string()),
            sort: Some(vec![
                FolderBaseSort {
                    property: "manual".to_string(),
                    direction: FolderSortDirection::Asc,
                },
                FolderBaseSort {
                    property: "file.mtime".to_string(),
                    direction: FolderSortDirection::Desc,
                },
            ]),
            folders_first: Some(false),
            manual_order: Some(vec!["projects/a.md".to_string()]),
        };

        let yaml = render_folder_base_yaml("folder://projects/", &state).unwrap();
        assert!(!yaml.contains("manual"));
        assert!(yaml.contains("type: list"));
        assert!(yaml.contains("file.inFolder(\"projects\")"));
        assert!(yaml.contains("property: file.mtime"));
        assert!(yaml.contains("direction: DESC"));
    }

    #[test]
    fn folder_base_state_round_trips_full_view_config_through_json() {
        let mut view_data = BTreeMap::new();
        view_data.insert(
            "cardSize".to_string(),
            serde_yaml_ng::Value::Number(240.into()),
        );
        let mut formulas = BTreeMap::new();
        formulas.insert("score".to_string(), "rating * 2".to_string());
        let mut display_names = BTreeMap::new();
        display_names.insert("status".to_string(), "State".to_string());
        let mut summaries = BTreeMap::new();
        summaries.insert("rating".to_string(), "Average".to_string());

        let state = FolderBaseViewState {
            base: FolderBaseState {
                view_type: Some("table".to_string()),
                ..Default::default()
            },
            filters: Some(serde_yaml_ng::Value::String(
                "status == \"done\"".to_string(),
            )),
            order: Some(vec!["file.name".to_string(), "status".to_string()]),
            group_by: Some(crate::config::BaseGroupBy {
                property: "status".to_string(),
                direction: SortDirection::Asc,
            }),
            limit: Some(50),
            summaries: Some(summaries),
            view_data: Some(view_data),
            formulas: Some(formulas),
            display_names: Some(display_names),
            ..Default::default()
        };
        assert!(!state.is_empty());

        let json = serde_json::to_string(&state).unwrap();
        let decoded: FolderBaseViewState = serde_json::from_str(&json).unwrap();
        assert_eq!(decoded, state);

        let yaml = render_folder_base_view_yaml("folder://projects/", &decoded).unwrap();
        assert!(yaml.contains("type: table"));
        assert!(yaml.contains("cardSize: 240"));
        assert!(yaml.contains("limit: 50"));
        assert!(yaml.contains("displayName: State"));
        assert!(yaml.contains("score: rating * 2"));
        assert!(yaml.contains("status == \"done\""));
    }

    #[test]
    fn folder_base_state_apply_config_patch_updates_and_clears() {
        let mut state = FolderBaseViewState::default();
        assert!(state.is_empty());

        let patch: crate::config::BaseConfigPatch = serde_json::from_str(
            r#"{
                "view_type": "table",
                "filters": "status == \"active\"",
                "order": ["file.name", "status"],
                "group_by": {"property": "status", "direction": "DESC"},
                "limit": 25,
                "view_data": {"rowHeight": "tall"},
                "formulas": {"x": "1 + 2"},
                "properties": {"status": {"displayName": "State"}}
            }"#,
        )
        .unwrap();
        state.apply_config_patch(&patch).unwrap();
        assert_eq!(state.base.view_type.as_deref(), Some("table"));
        assert_eq!(state.limit, Some(25));
        assert_eq!(
            state.order.as_deref(),
            Some(&["file.name".to_string(), "status".to_string()][..])
        );
        assert_eq!(
            state
                .display_names
                .as_ref()
                .and_then(|m| m.get("status"))
                .map(String::as_str),
            Some("State")
        );

        let clear: crate::config::BaseConfigPatch = serde_json::from_str(
            r#"{"filters": null, "order": null, "group_by": null, "limit": null, "view_data": null, "formulas": null, "properties": null}"#,
        )
        .unwrap();
        state.apply_config_patch(&clear).unwrap();
        assert!(state.filters.is_none());
        assert!(state.order.is_none());
        assert!(state.group_by.is_none());
        assert!(state.limit.is_none());
        assert!(state.view_data.is_none());
        assert!(state.formulas.is_none());
        assert!(state.display_names.is_none());
    }
}
