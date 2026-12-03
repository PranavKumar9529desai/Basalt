//! Folder-scoped Bases evaluation (`folder base`).
//!
//! Evaluates immediate notes, assets, and immediate subfolders inside one
//! folder without touching disk unless a `<folderName>.base` already exists.

use std::collections::{BTreeMap, HashSet};
use std::path::Path;

use basalt_tables::{build_page_row_full, PageRow};
use basalt_vault::tree::path_timestamps;
use basalt_vault::Vault;

use crate::query::{evaluate_base, this_row, BaseError, BaseResult, BaseRowError, CandidateRow};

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
    let normalized = normalize_folder_path(folder_path);
    let effective_source = source.unwrap_or(DEFAULT_FOLDER_BASE);
    let mut this = this_row(vault, backing_base_path);
    if backing_base_path.is_none() {
        this.path = normalized.clone();
    } else if !this.path.is_empty() {
        this.backlinks = vault.backlink_sources(&this.path);
    }

    let (candidates, errors) =
        collect_folder_candidates(vault, vault_root, &normalized, exclude_path);

    evaluate_base(
        effective_source,
        view_name,
        this,
        candidates,
        errors,
        page,
        page_size,
        search,
        backing_base_path.map(str::to_string),
    )
}

fn is_hidden_segment(name: &str) -> bool {
    name.is_empty() || name.starts_with('.') || name == "node_modules"
}

fn immediate_child_dir(path: &str, prefix: &str) -> Option<String> {
    let rest = if prefix.is_empty() {
        path
    } else {
        path.strip_prefix(prefix)?
    };
    let (dir_name, _tail) = rest.split_once('/')?;
    if is_hidden_segment(dir_name) {
        return None;
    }
    Some(if prefix.is_empty() {
        dir_name.to_string()
    } else {
        format!("{prefix}{dir_name}")
    })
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
) -> (Vec<CandidateRow>, Vec<BaseRowError>) {
    let prefix = if normalized_folder.is_empty() {
        String::new()
    } else {
        format!("{normalized_folder}/")
    };
    let mut errors = Vec::new();
    let mut candidates = Vec::new();
    let mut note_paths = HashSet::new();
    let mut subdirs: BTreeMap<String, (Option<u64>, Option<u64>)> = BTreeMap::new();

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
                }),
                Err(error) => errors.push(BaseRowError {
                    path: path.to_string(),
                    message: error.to_string(),
                }),
            }
        } else if let Some(subdir) = immediate_child_dir(path, &prefix) {
            subdirs.entry(subdir).or_insert((None, None));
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
                }),
                Err(error) => errors.push(BaseRowError {
                    path: asset.path.clone(),
                    message: error.to_string(),
                }),
            }
        } else if let Some(subdir) = immediate_child_dir(&asset.path, &prefix) {
            subdirs.entry(subdir).or_insert((None, None));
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
                subdirs.insert(subdir, (mtime, ctime));
            }
        }
    }

    let backlinks = vault.all_backlinks();
    for candidate in &mut candidates {
        if let Some(sources) = backlinks.get(&candidate.row.path) {
            candidate.row.backlinks = sources.clone();
        }
    }

    for (subdir_path, (mtime, ctime)) in subdirs {
        candidates.push(CandidateRow {
            row: PageRow {
                path: subdir_path,
                mtime,
                ctime,
                ..PageRow::default()
            },
            is_folder: true,
        });
    }

    (candidates, errors)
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
}
