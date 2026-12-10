//! Folder-scoped Bases evaluation (`folder base`).
//!
//! Evaluates immediate notes, assets, and immediate subfolders inside one
//! folder without touching disk unless a `<folderName>.base` already exists.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use basalt_tables::{build_page_row_full, PageRow};
use basalt_vault::tree::{natural_cmp, path_timestamps};
use basalt_vault::Vault;

use crate::folder_state::{
    compare_manual_keys, compare_natural_file_names, migrate_folder_state, normalize_folder_path,
    FolderBaseEvaluation, FolderBaseSort, FolderBaseState, FolderSortDirection,
};
use crate::query::{
    evaluate_base, evaluate_base_window, this_row, BaseError, BaseResult, BaseRowError,
    CandidateRow, FolderCandidateSummary,
};

#[cfg(test)]
#[path = "folder_tests.rs"]
mod tests;

/// Default virtual view used when a folder has no `<folderName>.base` on disk.
pub const DEFAULT_FOLDER_BASE: &str = "views:\n  - name: Default view\n    type: cards\n";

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
    run_folder_base_inner(
        vault,
        vault_root,
        folder_path,
        source,
        exclude_path,
        backing_base_path,
        view_name,
        page,
        page_size,
        false,
        search,
        folder_state,
        subfolder_states,
    )
}

/// Evaluate a `folder base` with continuous `(offset, count)` windowing and no
/// 200/500-row page cap.
#[allow(clippy::too_many_arguments)]
pub fn run_folder_base_window(
    vault: &Vault,
    vault_root: Option<&Path>,
    folder_path: &str,
    source: Option<&str>,
    exclude_path: Option<&str>,
    backing_base_path: Option<&str>,
    view_name: Option<&str>,
    offset: usize,
    count: usize,
    search: Option<&str>,
    folder_state: Option<&FolderBaseState>,
    subfolder_states: &HashMap<String, FolderBaseState>,
) -> Result<FolderBaseEvaluation, BaseError> {
    run_folder_base_inner(
        vault,
        vault_root,
        folder_path,
        source,
        exclude_path,
        backing_base_path,
        view_name,
        offset,
        count,
        true,
        search,
        folder_state,
        subfolder_states,
    )
}

#[allow(clippy::too_many_arguments)]
fn run_folder_base_inner(
    vault: &Vault,
    vault_root: Option<&Path>,
    folder_path: &str,
    source: Option<&str>,
    exclude_path: Option<&str>,
    backing_base_path: Option<&str>,
    view_name: Option<&str>,
    offset_or_page: usize,
    count_or_page_size: usize,
    is_window: bool,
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

    let include_backlinks = backing_base_path.is_some() && effective_source.contains("backlinks");
    let (candidates, errors) = collect_folder_candidates(
        vault,
        vault_root,
        &normalized,
        exclude_path,
        subfolder_states,
        include_backlinks,
    );

    let (effective_state, migrated_manual_order) = migrate_folder_state(folder_state, &candidates);
    let inline_keys = std::collections::HashSet::new();

    let result = if is_window {
        evaluate_base_window(
            effective_source,
            view_name,
            this,
            candidates,
            errors,
            offset_or_page,
            count_or_page_size,
            search,
            backing_base_path.map(str::to_string),
            Some(&effective_state),
            &inline_keys,
        )?
    } else {
        evaluate_base(
            effective_source,
            view_name,
            this,
            candidates,
            errors,
            offset_or_page,
            count_or_page_size,
            search,
            backing_base_path.map(str::to_string),
            Some(&effective_state),
            &inline_keys,
        )?
    };
    Ok(FolderBaseEvaluation {
        result,
        migrated_manual_order,
    })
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

fn record_subdir_entry(subdirs: &mut BTreeMap<String, SubdirContents>, path: &str, prefix: &str) {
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
    if tail.len() == self_base_len && tail.starts_with(dir_name) && tail.ends_with(".base") {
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
    include_backlinks: bool,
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
                Ok(mut row) => {
                    crate::query::insert_task_aggregates(&mut row, &meta.tasks);
                    candidates.push(CandidateRow {
                        row_id: row.path.clone(),
                        row,
                        is_folder: false,
                        folder_summary: None,
                        leaf_kind: meta.leaf_kind,
                    })
                }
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
                    row_id: row.path.clone(),
                    row,
                    is_folder: false,
                    folder_summary: None,
                    leaf_kind: basalt_vault::classify_document(Path::new(&asset.path), None),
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

    if include_backlinks && !candidates.is_empty() {
        let backlinks = vault.backlinks_for_paths(
            candidates
                .iter()
                .map(|candidate| candidate.row.path.as_str()),
        );
        for candidate in &mut candidates {
            if let Some(sources) = backlinks.get(&candidate.row.path) {
                candidate.row.backlinks = sources.clone();
            }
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
            row_id: subdir_path.clone(),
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
            leaf_kind: None,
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
    basalt_types::stem_of(path).unwrap_or("")
}

fn ext_of(path: &str) -> &str {
    Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
}

fn file_timestamps(
    path: &str,
    vault: &Vault,
    vault_root: Option<&Path>,
) -> (Option<u64>, Option<u64>) {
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
        // Preview files are full paths, so their row key is the path itself.
        // Migrate legacy child-name entries against these files so a saved
        // arrangement applies here before the subfolder's own base runs.
        let pairs: Vec<(String, String)> = files
            .iter()
            .map(|path| {
                (
                    path.clone(),
                    crate::manual_order_migration::file_name_of_row_key(path).to_string(),
                )
            })
            .collect();
        let (migrated, _) = crate::manual_order_migration::migrate_manual_order(
            state.manual_order.as_deref().unwrap_or(&[]),
            &pairs,
        );
        let positions: HashMap<&str, usize> = migrated
            .iter()
            .enumerate()
            .map(|(index, key)| (key.as_str(), index))
            .collect();
        files.sort_by(|a, b| {
            compare_manual_keys(
                a,
                title_of(a),
                child_name_of(a),
                b,
                title_of(b),
                child_name_of(b),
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
                let cmp = compare_natural_file_names(
                    title_of(a),
                    child_name_of(a),
                    title_of(b),
                    child_name_of(b),
                );
                if asc {
                    cmp
                } else {
                    cmp.reverse()
                }
            });
        }
        "file.ext" => {
            files.sort_by(|a, b| {
                let cmp = natural_cmp(ext_of(a), ext_of(b)).then_with(|| natural_cmp(a, b));
                if asc {
                    cmp
                } else {
                    cmp.reverse()
                }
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
