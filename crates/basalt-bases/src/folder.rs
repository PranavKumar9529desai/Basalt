//! Folder-scoped Bases evaluation (`folder base`).
//!
//! Evaluates immediate notes, assets, and immediate subfolders inside one
//! folder without touching disk unless a `<folderName>.base` already exists.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use basalt_tables::{build_page_row_full, PageRow};
use basalt_vault::tree::{natural_cmp, path_timestamps};
use basalt_vault::Vault;

use crate::query::{
    evaluate_base, this_row, BaseError, BaseResult, BaseRowError, CandidateRow,
    FolderCandidateSummary,
};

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
    pub(crate) fn to_base_sort(&self) -> crate::config::BaseSort {
        crate::config::BaseSort {
            property: self.property.clone(),
            direction: match self.direction {
                FolderSortDirection::Asc => crate::config::SortDirection::Asc,
                FolderSortDirection::Desc => crate::config::SortDirection::Desc,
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

    pub(crate) fn is_manual_active(&self, effective_sort: &[crate::config::BaseSort]) -> bool {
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

pub(crate) fn compare_manual_names(
    left_name: &str,
    left_title: &str,
    right_name: &str,
    right_title: &str,
    positions: &HashMap<&str, usize>,
) -> std::cmp::Ordering {
    match (positions.get(left_name), positions.get(right_name)) {
        (Some(l), Some(r)) => l.cmp(r),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => {
            natural_cmp(left_title, right_title).then_with(|| natural_cmp(left_name, right_name))
        }
    }
}

/// Output of evaluating a `folder base` with persisted `WorkspaceDb` state.
#[derive(Debug, Clone)]
pub struct FolderBaseEvaluation {
    pub result: BaseResult,
    /// Present when `manual_order` contained stale child names that were lazily pruned.
    pub pruned_manual_order: Option<Vec<String>>,
}

/// Default virtual view used when a folder has no `<folderName>.base` on disk.
pub const DEFAULT_FOLDER_BASE: &str = "views:\n  - name: Default view\n    type: cards\n";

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

/// Run a folder-scoped Base query and return a single page.
#[allow(clippy::too_many_arguments)]
pub fn run_folder_base(
    vault: &Vault,
    vault_root: Option<&Path>,
    folder_path: &str,
    source: Option<&str>,
    exclude_path: Option<&str>,
    backing_base_path: Option<&str>,
    view_name: Option<&str>,
    page: usize,
    page_size: usize,
) -> Result<BaseResult, BaseError> {
    run_folder_base_with_search(
        vault,
        vault_root,
        folder_path,
        source,
        exclude_path,
        backing_base_path,
        view_name,
        page,
        page_size,
        None,
    )
}

/// Same as [`run_folder_base`], with an in-base search applied before limit and paging.
#[allow(clippy::too_many_arguments)]
pub fn run_folder_base_with_search(
    vault: &Vault,
    vault_root: Option<&Path>,
    folder_path: &str,
    source: Option<&str>,
    exclude_path: Option<&str>,
    backing_base_path: Option<&str>,
    view_name: Option<&str>,
    page: usize,
    page_size: usize,
    search: Option<&str>,
) -> Result<BaseResult, BaseError> {
    let empty_subs = HashMap::new();
    let eval = run_folder_base_with_state(
        vault,
        vault_root,
        folder_path,
        source,
        exclude_path,
        backing_base_path,
        view_name,
        page,
        page_size,
        search,
        None,
        &empty_subs,
    )?;
    Ok(eval.result)
}

/// Evaluate a `folder base` using persisted `WorkspaceDb` state for the folder
/// and its immediate subfolders (for `FolderCard` `preview_children` ordering).
#[allow(clippy::too_many_arguments)]
pub fn run_folder_base_with_state(
    vault: &Vault,
    vault_root: Option<&Path>,
    folder_path: &str,
    source: Option<&str>,
    exclude_path: Option<&str>,
    backing_base_path: Option<&str>,
    view_name: Option<&str>,
    page: usize,
    page_size: usize,
    search: Option<&str>,
    folder_state: Option<&FolderBaseState>,
    subfolder_states: &HashMap<String, FolderBaseState>,
) -> Result<FolderBaseEvaluation, BaseError> {
    let normalized = normalize_folder_path(folder_path);
    let effective_source = source.unwrap_or(DEFAULT_FOLDER_BASE);
    let mut this = this_row(vault, backing_base_path);
    if backing_base_path.is_none() {
        this.path = normalized.clone();
    } else if !this.path.is_empty() {
        this.backlinks = vault.backlink_sources(&this.path);
    }

    let (candidates, errors) = collect_folder_candidates(
        vault,
        vault_root,
        &normalized,
        exclude_path,
        subfolder_states,
    );

    let (effective_state, pruned_manual_order) =
        prune_folder_state(folder_state, &candidates);

    let result = evaluate_base(
        effective_source,
        view_name,
        this,
        candidates,
        errors,
        page,
        page_size,
        search,
        backing_base_path.map(str::to_string),
        Some(&effective_state),
    )?;
    Ok(FolderBaseEvaluation {
        result,
        pruned_manual_order,
    })
}

fn prune_folder_state(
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

fn is_hidden_segment(name: &str) -> bool {
    name.is_empty() || name.starts_with('.') || name == "node_modules"
}

#[derive(Default)]
struct SubdirContents {
    mtime: Option<u64>,
    ctime: Option<u64>,
    files: Vec<String>,
    subdirs: HashSet<String>,
}

fn record_subdir_entry(
    subdirs: &mut BTreeMap<String, SubdirContents>,
    path: &str,
    prefix: &str,
) {
    let Some(rest) = (if prefix.is_empty() {
        Some(path)
    } else {
        path.strip_prefix(prefix)
    }) else {
        return;
    };
    let Some((dir_name, tail)) = rest.split_once('/') else {
        return;
    };
    if is_hidden_segment(dir_name) {
        return;
    }
    let subdir = if prefix.is_empty() {
        dir_name.to_string()
    } else {
        format!("{prefix}{dir_name}")
    };
    let entry = subdirs.entry(subdir).or_default();
    if tail.is_empty() {
        return;
    }
    if let Some((nested_dir, _)) = tail.split_once('/') {
        if !is_hidden_segment(nested_dir) {
            entry.subdirs.insert(nested_dir.to_string());
        }
        return;
    }
    if is_hidden_segment(tail) {
        return;
    }
    let self_base_len = dir_name.len() + ".base".len();
    if tail.len() == self_base_len
        && tail.starts_with(dir_name)
        && tail.ends_with(".base")
    {
        return;
    }
    entry.files.push(path.to_string());
}

fn is_immediate_file(path: &str, prefix: &str) -> bool {
    let Some(rest) = (if prefix.is_empty() {
        Some(path)
    } else {
        path.strip_prefix(prefix)
    }) else {
        return false;
    };
    !rest.is_empty() && !rest.contains('/')
}

fn collect_folder_candidates(
    vault: &Vault,
    vault_root: Option<&Path>,
    normalized_folder: &str,
    exclude_path: Option<&str>,
    subfolder_states: &HashMap<String, FolderBaseState>,
) -> (Vec<CandidateRow>, Vec<BaseRowError>) {
    let prefix = if normalized_folder.is_empty() {
        String::new()
    } else {
        format!("{normalized_folder}/")
    };
    let mut errors = Vec::new();
    let mut candidates = Vec::new();
    let mut note_paths = HashSet::new();
    let mut subdirs: BTreeMap<String, SubdirContents> = BTreeMap::new();

    for (_id, path, meta) in vault.notes() {
        note_paths.insert(path.to_string());
        if exclude_path.is_some_and(|ex| ex == path) {
            continue;
        }
        if is_immediate_file(path, &prefix) {
            match build_page_row_full(vault, path, Some(meta)) {
                Ok(row) => candidates.push(CandidateRow {
                    row,
                    is_folder: false,
                    folder_summary: None,
                }),
                Err(error) => errors.push(BaseRowError {
                    path: path.to_string(),
                    message: error.to_string(),
                }),
            }
        } else {
            record_subdir_entry(&mut subdirs, path, &prefix);
        }
    }

    for asset in vault.asset_index.iter() {
        if note_paths.contains(&asset.path) {
            continue;
        }
        if exclude_path.is_some_and(|ex| ex == asset.path) {
            continue;
        }
        if is_immediate_file(&asset.path, &prefix) {
            match build_page_row_full(vault, &asset.path, None) {
                Ok(row) => candidates.push(CandidateRow {
                    row,
                    is_folder: false,
                    folder_summary: None,
                }),
                Err(error) => errors.push(BaseRowError {
                    path: asset.path.clone(),
                    message: error.to_string(),
                }),
            }
        } else {
            record_subdir_entry(&mut subdirs, &asset.path, &prefix);
        }
    }

    if let Some(root) = vault_root {
        let folder_abs = if normalized_folder.is_empty() {
            root.to_path_buf()
        } else {
            root.join(normalized_folder)
        };
        if let Ok(entries) = std::fs::read_dir(&folder_abs) {
            for entry in entries.flatten() {
                if !entry.file_type().is_ok_and(|ft| ft.is_dir()) {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if is_hidden_segment(&name) {
                    continue;
                }
                let subdir = if prefix.is_empty() {
                    name
                } else {
                    format!("{prefix}{name}")
                };
                let (mtime, ctime) = path_timestamps(&entry.path());
                let contents = subdirs.entry(subdir).or_default();
                contents.mtime = mtime;
                contents.ctime = ctime;
            }
        }
    }

    let backlinks = vault.all_backlinks();
    for candidate in &mut candidates {
        if let Some(sources) = backlinks.get(&candidate.row.path) {
            candidate.row.backlinks = sources.clone();
        }
    }

    for (subdir_path, mut contents) in subdirs {
        sort_preview_files(
            &mut contents.files,
            subfolder_states.get(&subdir_path),
            vault,
            vault_root,
        );
        let child_count = (contents.files.len() + contents.subdirs.len()) as u32;
        contents.files.truncate(3);
        candidates.push(CandidateRow {
            row: PageRow {
                path: subdir_path,
                mtime: contents.mtime,
                ctime: contents.ctime,
                ..PageRow::default()
            },
            is_folder: true,
            folder_summary: Some(FolderCandidateSummary {
                child_count,
                preview_children: contents.files,
            }),
        });
    }

    (candidates, errors)
}

fn child_name_of(path: &str) -> &str {
    Path::new(path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
}

fn title_of(path: &str) -> &str {
    Path::new(path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
}

fn ext_of(path: &str) -> &str {
    Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
}

fn file_timestamps(path: &str, vault: &Vault, vault_root: Option<&Path>) -> (Option<u64>, Option<u64>) {
    if let Some((mtime, ctime)) = vault.get_timestamps(path) {
        if mtime.is_some() || ctime.is_some() {
            return (mtime, ctime);
        }
    }
    vault_root
        .map(|root| path_timestamps(&root.join(path)))
        .unwrap_or((None, None))
}

fn sort_preview_files(
    files: &mut [String],
    sub_state: Option<&FolderBaseState>,
    vault: &Vault,
    vault_root: Option<&Path>,
) {
    let Some(state) = sub_state else {
        files.sort_by(|a, b| natural_cmp(a, b));
        return;
    };
    let sort_specs: Vec<crate::config::BaseSort> = state
        .sort
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .map(FolderBaseSort::to_base_sort)
        .collect();
    if state.is_manual_active(&sort_specs) {
        let positions = state.manual_positions();
        files.sort_by(|a, b| {
            compare_manual_names(
                child_name_of(a),
                title_of(a),
                child_name_of(b),
                title_of(b),
                &positions,
            )
        });
        return;
    }

    let Some(sort_entry) = state.sort.as_ref().and_then(|s| s.first()) else {
        files.sort_by(|a, b| natural_cmp(a, b));
        return;
    };
    let asc = matches!(sort_entry.direction, FolderSortDirection::Asc);
    match sort_entry.property.as_str() {
        "file.name" => {
            files.sort_by(|a, b| {
                let cmp = natural_cmp(title_of(a), title_of(b))
                    .then_with(|| natural_cmp(child_name_of(a), child_name_of(b)));
                if asc { cmp } else { cmp.reverse() }
            });
        }
        "file.ext" => {
            files.sort_by(|a, b| {
                let cmp = natural_cmp(ext_of(a), ext_of(b)).then_with(|| natural_cmp(a, b));
                if asc { cmp } else { cmp.reverse() }
            });
        }
        "file.mtime" | "file.ctime" => {
            let use_mtime = sort_entry.property == "file.mtime";
            let times: HashMap<String, Option<u64>> = files
                .iter()
                .map(|path| {
                    let (mtime, ctime) = file_timestamps(path, vault, vault_root);
                    (path.clone(), if use_mtime { mtime } else { ctime })
                })
                .collect();
            files.sort_by(|a, b| {
                let ta = times.get(a).copied().flatten();
                let tb = times.get(b).copied().flatten();
                match (ta, tb) {
                    (None, None) => natural_cmp(a, b),
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (Some(va), Some(vb)) => {
                        let cmp = va.cmp(&vb);
                        let ord = if asc { cmp } else { cmp.reverse() };
                        ord.then_with(|| natural_cmp(a, b))
                    }
                }
            });
        }
        _ => files.sort_by(|a, b| natural_cmp(a, b)),
    }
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
    use basalt_types::asset::{AssetInfo, FileType};
    use basalt_types::TypedValue;

    fn sample_vault() -> Vault {
        let mut vault = Vault::new();
        vault.add_note("projects/alpha.md", "# Alpha");
        vault.add_note("projects/beta.md", "# Beta");
        vault.add_note("projects/sub/nested.md", "# Nested");
        vault.add_note("projects/sub/deep/deeper.md", "# Deeper");
        vault.add_note("projects_other/outside.md", "# Outside");
        vault.add_note("root.md", "# Root");
        vault.upsert_asset(AssetInfo {
            path: "projects/projects.base".to_string(),
            file_name: "projects.base".to_string(),
            file_type: FileType::Other,
            mime_type: "text/yaml".to_string(),
            size_bytes: 20,
            content_hash: "h1".to_string(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        vault.upsert_asset(AssetInfo {
            path: "projects/other.base".to_string(),
            file_name: "other.base".to_string(),
            file_type: FileType::Other,
            mime_type: "text/yaml".to_string(),
            size_bytes: 20,
            content_hash: "h2".to_string(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        vault
    }

    #[test]
    fn virtual_folder_base_evaluates_immediate_notes_and_subfolders_including_empty_dirs() {
        let vault = sample_vault();
        let temp_dir = std::env::temp_dir().join(format!(
            "basalt-folder-base-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(temp_dir.join("projects/empty-sub")).unwrap();
        std::fs::create_dir_all(temp_dir.join("projects/.hidden")).unwrap();

        let result = run_folder_base(
            &vault,
            Some(&temp_dir),
            "projects",
            None,
            Some("projects/projects.base"),
            None,
            None,
            0,
            50,
        )
        .unwrap();

        assert_eq!(result.view_type, "cards");
        assert_eq!(result.backing_base_path, None);

        let rows: Vec<(&str, bool)> = result
            .rows
            .iter()
            .map(|r| (r.path.as_str(), r.is_folder.unwrap_or(false)))
            .collect();
        assert_eq!(
            rows,
            vec![
                ("projects/empty-sub", true),
                ("projects/sub", true),
                ("projects/alpha.md", false),
                ("projects/beta.md", false),
                ("projects/other.base", false),
            ]
        );

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn folder_base_loads_custom_source_and_excludes_self_base() {
        let vault = sample_vault();
        let source = "views:\n  - name: Board\n    type: list\n";
        let result = run_folder_base(
            &vault,
            None,
            "projects",
            Some(source),
            Some("projects/projects.base"),
            Some("projects/projects.base"),
            None,
            0,
            50,
        )
        .unwrap();

        assert_eq!(result.view, "Board");
        assert_eq!(result.view_type, "list");
        assert_eq!(
            result.backing_base_path.as_deref(),
            Some("projects/projects.base")
        );
        assert!(result
            .rows
            .iter()
            .all(|row| row.path != "projects/projects.base"));
        assert!(result
            .rows
            .iter()
            .any(|row| row.path == "projects/other.base"));
    }

    #[test]
    fn dotted_subfolder_name_preserves_full_name_in_file_name_cell() {
        let mut vault = Vault::new();
        vault.add_note("projects/v1.0/readme.md", "# v1");
        let result = run_folder_base(
            &vault,
            None,
            "projects",
            None,
            None,
            None,
            None,
            0,
            50,
        )
        .unwrap();

        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.rows[0].path, "projects/v1.0");
        assert_eq!(result.rows[0].is_folder, Some(true));
        assert_eq!(
            result.rows[0].cells.get("file.name"),
            Some(&TypedValue::Text {
                value: "v1.0".to_string()
            })
        );
    }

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
    fn folder_rows_expose_child_count_and_natural_ordered_preview_children() {
        let mut vault = Vault::new();
        // Normal folder `docs` has 4 notes + 1 asset + 1 immediate subfolder + hidden + self .base
        vault.add_note("root/docs/note10.md", "# 10");
        vault.add_note("root/docs/note2.md", "# 2");
        vault.add_note("root/docs/Alpha.md", "# Alpha");
        vault.add_note("root/docs/zeta.md", "# Zeta");
        vault.add_note("root/docs/.hidden.md", "# Hidden");
        vault.add_note("root/docs/.hidden-dir/secret.md", "# Secret");
        vault.add_note("root/docs/nested/child.md", "# Nested");
        vault.upsert_asset(AssetInfo {
            path: "root/docs/docs.base".to_string(),
            file_name: "docs.base".to_string(),
            file_type: FileType::Other,
            mime_type: "text/yaml".to_string(),
            size_bytes: 10,
            content_hash: "h-self".to_string(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        vault.upsert_asset(AssetInfo {
            path: "root/docs/01-cover.png".to_string(),
            file_name: "01-cover.png".to_string(),
            file_type: FileType::Image,
            mime_type: "image/png".to_string(),
            size_bytes: 10,
            content_hash: "h-img".to_string(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        // Folder with only subfolders
        vault.add_note("root/only-subs/sub-a/a.md", "# A");
        vault.add_note("root/only-subs/sub-b/b.md", "# B");
        // Immediate note in `root`
        vault.add_note("root/readme.md", "# Root readme");

        let temp_dir = std::env::temp_dir().join(format!(
            "basalt-folder-preview-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(temp_dir.join("root/empty-dir")).unwrap();

        let result = run_folder_base(
            &vault,
            Some(&temp_dir),
            "root",
            None,
            None,
            None,
            None,
            0,
            50,
        )
        .unwrap();

        let by_path: std::collections::HashMap<&str, &crate::BaseRow> =
            result.rows.iter().map(|r| (r.path.as_str(), r)).collect();

        let docs = by_path["root/docs"];
        assert_eq!(docs.is_folder, Some(true));
        // 4 notes + 1 png + 1 nested subfolder = 6 (excludes .hidden.md, .hidden-dir, docs.base)
        assert_eq!(docs.child_count, Some(6));
        assert_eq!(
            docs.preview_children.as_deref(),
            Some(
                [
                    "root/docs/01-cover.png".to_string(),
                    "root/docs/Alpha.md".to_string(),
                    "root/docs/note2.md".to_string(),
                ]
                .as_slice()
            )
        );

        let only_subs = by_path["root/only-subs"];
        assert_eq!(only_subs.is_folder, Some(true));
        assert_eq!(only_subs.child_count, Some(2));
        assert_eq!(only_subs.preview_children.as_deref(), Some(&[][..]));

        let empty_dir = by_path["root/empty-dir"];
        assert_eq!(empty_dir.is_folder, Some(true));
        assert_eq!(empty_dir.child_count, Some(0));
        assert_eq!(empty_dir.preview_children.as_deref(), Some(&[][..]));

        let readme = by_path["root/readme.md"];
        assert_eq!(readme.is_folder, None);
        assert_eq!(readme.child_count, None);
        assert_eq!(readme.preview_children, None);
        let serialized = serde_json::to_value(readme).unwrap();
        assert!(serialized.get("child_count").is_none());
        assert!(serialized.get("preview_children").is_none());

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn manual_order_interleaves_folders_and_notes_appends_untracked_naturally_and_prunes_missing() {
        let mut vault = Vault::new();
        vault.add_note("proj/zeta.md", "# Zeta");
        vault.add_note("proj/note10.md", "# 10");
        vault.add_note("proj/note2.md", "# 2");
        vault.add_note("proj/sub-a/inner.md", "# Inner A");
        vault.add_note("proj/sub-b/inner.md", "# Inner B");

        let state = FolderBaseState {
            view_type: Some("list".to_string()),
            sort: Some(vec![FolderBaseSort {
                property: "manual".to_string(),
                direction: FolderSortDirection::Asc,
            }]),
            folders_first: Some(true),
            manual_order: Some(vec![
                "zeta.md".to_string(),
                "deleted.md".to_string(),
                "sub-b".to_string(),
            ]),
        };

        let eval = run_folder_base_with_state(
            &vault,
            None,
            "proj",
            None,
            None,
            None,
            None,
            0,
            50,
            None,
            Some(&state),
            &HashMap::new(),
        )
        .unwrap();

        assert_eq!(eval.result.view_type, "list");
        assert_eq!(
            eval.pruned_manual_order.as_deref(),
            Some(&["zeta.md".to_string(), "sub-b".to_string()][..])
        );
        let paths: Vec<&str> = eval.result.rows.iter().map(|r| r.path.as_str()).collect();
        // Tracked first in manual_order (zeta.md, sub-b), then untracked in natural title order (note2, note10, sub-a)
        assert_eq!(
            paths,
            vec![
                "proj/zeta.md",
                "proj/sub-b",
                "proj/note2.md",
                "proj/note10.md",
                "proj/sub-a",
            ]
        );
    }

    #[test]
    fn preview_children_respects_subfolder_saved_order() {
        let mut vault = Vault::new();
        vault.add_note("root/docs/alpha.md", "# Alpha");
        vault.add_note("root/docs/beta.md", "# Beta");
        vault.add_note("root/docs/gamma.md", "# Gamma");
        vault.add_note("root/docs/zeta.md", "# Zeta");
        vault.add_note("root/docs/nested/child.md", "# Nested");

        let mut subfolder_states = HashMap::new();
        subfolder_states.insert(
            "root/docs".to_string(),
            FolderBaseState {
                sort: Some(vec![FolderBaseSort {
                    property: "manual".to_string(),
                    direction: FolderSortDirection::Asc,
                }]),
                manual_order: Some(vec![
                    "nested".to_string(),
                    "zeta.md".to_string(),
                    "gamma.md".to_string(),
                ]),
                ..Default::default()
            },
        );

        let eval = run_folder_base_with_state(
            &vault,
            None,
            "root",
            None,
            None,
            None,
            None,
            0,
            50,
            None,
            None,
            &subfolder_states,
        )
        .unwrap();

        let docs = eval
            .result
            .rows
            .iter()
            .find(|r| r.path == "root/docs")
            .expect("docs row");
        assert_eq!(
            docs.preview_children.as_deref(),
            Some(
                [
                    "root/docs/zeta.md".to_string(),
                    "root/docs/gamma.md".to_string(),
                    "root/docs/alpha.md".to_string(),
                ]
                .as_slice()
            )
        );
    }
}
