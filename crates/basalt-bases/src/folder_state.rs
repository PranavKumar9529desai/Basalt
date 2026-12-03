//! Persisted folder-base state, path normalization, natural name sorting,
//! and Obsidian `.base` YAML export helpers.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use basalt_vault::tree::natural_cmp;

use crate::config::{BaseSort, SortDirection};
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

/// Output of evaluating a `folder base` with persisted `WorkspaceDb` state.
#[derive(Debug, Clone)]
pub struct FolderBaseEvaluation {
    pub result: BaseResult,
    /// Present when `manual_order` contained stale child names that were lazily pruned.
    pub pruned_manual_order: Option<Vec<String>>,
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

pub(crate) fn compare_manual_names(
    left_name: &str,
    left_title: &str,
    right_name: &str,
    right_title: &str,
    positions: &HashMap<&str, usize>,
) -> Ordering {
    match (positions.get(left_name), positions.get(right_name)) {
        (Some(l), Some(r)) => l.cmp(r),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => compare_natural_file_names(left_title, left_name, right_title, right_name),
    }
}

pub(crate) fn prune_folder_state(
    folder_state: Option<&FolderBaseState>,
    candidates: &[CandidateRow],
) -> (FolderBaseState, Option<Vec<String>>) {
    let Some(state) = folder_state else {
        return (FolderBaseState::default(), None);
    };
    let Some(order) = &state.manual_order else {
        return (state.clone(), None);
    };
    let existing: HashSet<&str> = candidates.iter().map(|c| c.row.file_name()).collect();
    let pruned: Vec<String> = order
        .iter()
        .filter(|name| existing.contains(name.as_str()))
        .cloned()
        .collect();
    if pruned.len() == order.len() {
        return (state.clone(), None);
    }
    let mut next = state.clone();
    next.manual_order = Some(pruned.clone());
    (next, Some(pruned))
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

#[derive(serde::Serialize)]
struct ExportedSort<'a> {
    property: &'a str,
    direction: &'static str,
}

#[derive(serde::Serialize)]
struct ExportedView<'a> {
    name: &'static str,
    #[serde(rename = "type")]
    view_type: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sort: Vec<ExportedSort<'a>>,
}

#[derive(serde::Serialize)]
struct ExportedFolderBase<'a> {
    filters: String,
    views: Vec<ExportedView<'a>>,
}

/// Render an Obsidian-compatible `.base` YAML document for a `folder base`.
pub fn render_folder_base_yaml(
    folder_path: &str,
    state: &FolderBaseState,
) -> Result<String, BaseError> {
    let normalized = normalize_folder_path(folder_path);
    let view_type = state
        .view_type
        .as_deref()
        .filter(|vt| crate::is_supported_view_type(vt))
        .unwrap_or("cards");

    let sort = state
        .sort
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .filter(|entry| entry.property != "manual")
        .map(|entry| ExportedSort {
            property: entry.property.as_str(),
            direction: match entry.direction {
                FolderSortDirection::Asc => "ASC",
                FolderSortDirection::Desc => "DESC",
            },
        })
        .collect();

    let escaped = normalized.replace('\\', "\\\\").replace('"', "\\\"");
    let doc = ExportedFolderBase {
        filters: format!("file.inFolder(\"{escaped}\")"),
        views: vec![ExportedView {
            name: "Default view",
            view_type,
            sort,
        }],
    };

    serde_yaml_ng::to_string(&doc)
        .map_err(|error| BaseError::Config(crate::config::BaseConfigError::Yaml(error.to_string())))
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
            manual_order: Some(vec!["a.md".to_string()]),
        };

        let yaml = render_folder_base_yaml("folder://projects/", &state).unwrap();
        assert!(!yaml.contains("manual"));
        assert!(yaml.contains("type: list"));
        assert!(yaml.contains("file.inFolder(\"projects\")"));
        assert!(yaml.contains("property: file.mtime"));
        assert!(yaml.contains("direction: DESC"));
    }
}
