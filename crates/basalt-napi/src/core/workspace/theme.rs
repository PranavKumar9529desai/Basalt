use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use redb::ReadableTable;
use serde::{Deserialize, Serialize};

use super::{WorkspaceDb, WorkspaceDbError, THEME_BUNDLE_TABLE, VAULT_SETTINGS_TABLE};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, ts_rs::TS)]
pub struct SnippetMeta {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    #[ts(type = "number")]
    pub mtime: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct ThemeBundle {
    pub compiled_css: String,
    pub enabled_snippets: Vec<String>,
    pub custom_theme: Option<String>,
    #[serde(default)]
    #[ts(type = "Record<string, number>")]
    pub mtimes: HashMap<String, u64>,
}

fn is_safe_filename(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
}

impl WorkspaceDb {
    fn vault_scoped_dirs(vault_path: &Path, sub: &str) -> Vec<PathBuf> {
        let mut dirs = Vec::new();
        let basalt_dir = vault_path.join(".basalt").join(sub);
        if basalt_dir.is_dir() {
            dirs.push(basalt_dir);
        }
        let obsidian_dir = vault_path.join(".obsidian").join(sub);
        if obsidian_dir.is_dir() {
            dirs.push(obsidian_dir);
        }
        dirs
    }

    /// Locate snippets folder: check `.basalt/snippets/` first, fallback to `.obsidian/snippets/`.
    pub fn snippets_dirs(vault_path: &Path) -> Vec<PathBuf> {
        Self::vault_scoped_dirs(vault_path, "snippets")
    }

    /// Locate themes folder: check `.basalt/themes/` first, fallback to `.obsidian/themes/`.
    pub fn themes_dirs(vault_path: &Path) -> Vec<PathBuf> {
        Self::vault_scoped_dirs(vault_path, "themes")
    }

    /// Read enabled snippet names from `vault_settings["enabled_snippets"]`.
    pub fn get_enabled_snippets(&self) -> Result<HashSet<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        let table = read_txn
            .open_table(VAULT_SETTINGS_TABLE)
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        if let Some(bytes) = table
            .get("enabled_snippets")
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?
        {
            let list: Vec<String> = serde_json::from_slice(bytes.value())?;
            return Ok(list.into_iter().collect());
        }
        Ok(HashSet::new())
    }

    /// List all discovered snippets across `.basalt/snippets` and `.obsidian/snippets`.
    pub fn list_snippets(&self, vault_path: &Path) -> Result<Vec<SnippetMeta>, WorkspaceDbError> {
        let enabled = self.get_enabled_snippets()?;
        let mut seen = HashSet::new();
        let mut results = Vec::new();

        for dir in Self::snippets_dirs(vault_path) {
            let Ok(entries) = fs::read_dir(dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|s| s.to_str()) != Some("css") {
                    continue;
                }
                let Some(file_name) = path.file_name().and_then(|s| s.to_str()) else {
                    continue;
                };
                if !is_safe_filename(file_name) {
                    continue;
                }
                let id = file_name.to_string();
                if seen.insert(id.clone()) {
                    let mtime = entry
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    let name = id.trim_end_matches(".css").to_string();
                    let is_enabled = enabled.contains(&id);
                    results.push(SnippetMeta {
                        id,
                        name,
                        enabled: is_enabled,
                        mtime,
                    });
                }
            }
        }
        results.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(results)
    }

    /// Toggle a snippet's enabled state atomically and recompile the theme bundle.
    pub fn set_snippet_enabled(
        &self,
        snippet_id: &str,
        enabled: bool,
        vault_path: &Path,
    ) -> Result<ThemeBundle, WorkspaceDbError> {
        if !is_safe_filename(snippet_id) {
            return Err(WorkspaceDbError::Storage("invalid snippet filename".into()));
        }
        {
            let write_txn = self
                .db
                .begin_write()
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
            let mut current: HashSet<String> = {
                let table = write_txn
                    .open_table(VAULT_SETTINGS_TABLE)
                    .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
                let list_opt: Option<Vec<String>> = table
                    .get("enabled_snippets")
                    .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?
                    .and_then(|bytes| serde_json::from_slice(bytes.value()).ok());
                list_opt.unwrap_or_default().into_iter().collect()
            };
            if enabled {
                current.insert(snippet_id.to_string());
            } else {
                current.remove(snippet_id);
            }
            let list: Vec<String> = current.into_iter().collect();
            let bytes = serde_json::to_vec(&list)?;
            {
                let mut table = write_txn
                    .open_table(VAULT_SETTINGS_TABLE)
                    .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
                table
                    .insert("enabled_snippets", bytes.as_slice())
                    .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
            }
            write_txn
                .commit()
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        }
        self.reconcile_theme_bundle(vault_path)
    }

    /// Fast lookup of pre-compiled active theme bundle from redb.
    pub fn get_theme_bundle(&self) -> Result<Option<ThemeBundle>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        let table = read_txn
            .open_table(THEME_BUNDLE_TABLE)
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        if let Some(bytes) = table
            .get("active")
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?
        {
            let bundle: ThemeBundle = serde_json::from_slice(bytes.value())?;
            return Ok(Some(bundle));
        }
        Ok(None)
    }

    /// Warm boot helper: returns cached bundle if disk timestamps match, otherwise reconciles.
    pub fn get_or_reconcile_theme_bundle(
        &self,
        vault_path: &Path,
    ) -> Result<ThemeBundle, WorkspaceDbError> {
        if let Some(bundle) = self.get_theme_bundle()? {
            if theme_mtimes_match(&bundle, vault_path) {
                return Ok(bundle);
            }
        }
        self.reconcile_theme_bundle(vault_path)
    }

    pub(super) fn persist_theme_bundle(
        &self,
        bundle: &ThemeBundle,
    ) -> Result<(), WorkspaceDbError> {
        let bytes = serde_json::to_vec(bundle)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        {
            let mut table = write_txn
                .open_table(THEME_BUNDLE_TABLE)
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
            table
                .insert("active", bytes.as_slice())
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
        Ok(())
    }

    /// Reconcile enabled snippets and custom theme from disk, bundling into redb.
    pub fn reconcile_theme_bundle(
        &self,
        vault_path: &Path,
    ) -> Result<ThemeBundle, WorkspaceDbError> {
        let enabled = self.get_enabled_snippets()?;
        let custom_theme_name = {
            let read_txn = self
                .db
                .begin_read()
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
            let settings_table = read_txn
                .open_table(VAULT_SETTINGS_TABLE)
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?;
            settings_table
                .get("custom_theme")
                .map_err(|e| WorkspaceDbError::Storage(e.to_string()))?
                .and_then(|theme_val| serde_json::from_slice::<String>(theme_val.value()).ok())
                .filter(|name| is_safe_filename(name))
        };
        let bundle = compute_theme_bundle(vault_path, enabled, custom_theme_name);
        self.persist_theme_bundle(&bundle)?;
        Ok(bundle)
    }
}

/// True when every enabled snippet/theme mtime recorded in the bundle still
/// matches disk, so the cached bundle can be served without recompiling CSS.
pub(super) fn theme_mtimes_match(bundle: &ThemeBundle, vault_path: &Path) -> bool {
    let snippets_dirs = WorkspaceDb::snippets_dirs(vault_path);
    for snippet_id in &bundle.enabled_snippets {
        let disk_mtime = snippets_dirs
            .iter()
            .find_map(|dir| {
                let p = dir.join(snippet_id);
                p.metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
            })
            .unwrap_or(0);
        if bundle.mtimes.get(snippet_id).copied().unwrap_or(0) != disk_mtime {
            return false;
        }
    }
    true
}

/// Compile the active theme bundle from disk using already-read vault settings.
pub(super) fn compute_theme_bundle(
    vault_path: &Path,
    enabled: HashSet<String>,
    custom_theme_name: Option<String>,
) -> ThemeBundle {
    let snippets_dirs = WorkspaceDb::snippets_dirs(vault_path);
    let mut css_parts = Vec::new();
    let mut mtimes = HashMap::new();

    // 1. Check for custom theme if configured
    let mut resolved_custom_theme = None;
    if let Some(name) = custom_theme_name.filter(|name| is_safe_filename(name)) {
        for dir in WorkspaceDb::themes_dirs(vault_path) {
            let theme_file = dir.join(&name).join("theme.css");
            if theme_file.is_file() {
                if let Ok(theme_css) = fs::read_to_string(&theme_file) {
                    let mtime = theme_file
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    mtimes.insert(format!("theme:{}", name), mtime);
                    let sanitized = sanitize_snippet_css(&theme_css);
                    css_parts.push(format!(
                        "/* Custom Theme: {} */\n@layer basalt-theme {{\n{}\n}}",
                        name, sanitized
                    ));
                    resolved_custom_theme = Some(name);
                    break;
                }
            }
        }
    }

    // 2. Load all enabled snippets in deterministic order
    let mut sorted_enabled: Vec<String> = enabled.into_iter().collect();
    sorted_enabled.sort();

    for snippet_id in &sorted_enabled {
        if !is_safe_filename(snippet_id) {
            continue;
        }
        for dir in &snippets_dirs {
            let file_path = dir.join(snippet_id);
            if file_path.is_file() {
                if let Ok(snippet_css) = fs::read_to_string(&file_path) {
                    let mtime = file_path
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    mtimes.insert(snippet_id.clone(), mtime);
                    let sanitized = sanitize_snippet_css(&snippet_css);
                    css_parts.push(format!(
                        "/* Snippet: {} */\n@layer basalt-snippets {{\n{}\n}}",
                        snippet_id, sanitized
                    ));
                    break;
                }
            }
        }
    }

    let compiled_css = css_parts.join("\n\n");
    ThemeBundle {
        compiled_css,
        enabled_snippets: sorted_enabled,
        custom_theme: resolved_custom_theme,
        mtimes,
    }
}

/// Strip `@import` rules from snippet CSS for Content Security Policy compliance
fn sanitize_snippet_css(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    for line in css.lines() {
        let trimmed = line.trim();
        if trimmed.to_ascii_lowercase().starts_with("@import") {
            continue;
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_snippet_discovery_and_toggling() {
        let dir = tempdir().expect("tempdir");
        let vault_path = dir.path();
        let db_path = vault_path.join(".basalt").join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&db_path).expect("open db");

        // Create .basalt/snippets/cards.css
        let basalt_snippets = vault_path.join(".basalt").join("snippets");
        fs::create_dir_all(&basalt_snippets).expect("create basalt snippets dir");
        fs::write(
            basalt_snippets.join("cards.css"),
            ".card { border: 1px solid red; }\n@import url('malicious.css');",
        )
        .expect("write cards.css");

        // Create .obsidian/snippets/tables.css
        let obsidian_snippets = vault_path.join(".obsidian").join("snippets");
        fs::create_dir_all(&obsidian_snippets).expect("create obsidian snippets dir");
        fs::write(
            obsidian_snippets.join("tables.css"),
            ".table { padding: 4px; }",
        )
        .expect("write tables.css");

        // List snippets
        let snippets = db.list_snippets(vault_path).expect("list snippets");
        assert_eq!(snippets.len(), 2);
        assert_eq!(snippets[0].name, "cards");
        assert!(!snippets[0].enabled);
        assert_eq!(snippets[1].name, "tables");
        assert!(!snippets[1].enabled);

        // Enable cards.css
        let bundle = db
            .set_snippet_enabled("cards.css", true, vault_path)
            .expect("enable snippet");
        assert_eq!(bundle.enabled_snippets, vec!["cards.css"]);
        assert!(bundle
            .compiled_css
            .contains(".card { border: 1px solid red; }"));
        // Ensure @import was stripped
        assert!(!bundle.compiled_css.contains("@import"));
        assert!(bundle.compiled_css.contains("@layer basalt-snippets"));

        // Verify cached bundle can be retrieved
        let cached = db
            .get_theme_bundle()
            .expect("get cached bundle")
            .expect("bundle exists");
        assert_eq!(cached.compiled_css, bundle.compiled_css);
        assert_eq!(cached.enabled_snippets, vec!["cards.css"]);

        // Verify get_or_reconcile returns cached bundle
        let warm = db
            .get_or_reconcile_theme_bundle(vault_path)
            .expect("warm lookup");
        assert_eq!(warm.compiled_css, bundle.compiled_css);

        // Disable cards.css
        let disabled_bundle = db
            .set_snippet_enabled("cards.css", false, vault_path)
            .expect("disable snippet");
        assert!(disabled_bundle.enabled_snippets.is_empty());
        assert!(disabled_bundle.compiled_css.is_empty());
    }

    #[test]
    fn test_path_traversal_rejection() {
        assert!(!is_safe_filename("../secret.css"));
        assert!(!is_safe_filename("sub/file.css"));
        assert!(!is_safe_filename(".hidden.css"));
        assert!(!is_safe_filename(""));
        assert!(is_safe_filename("custom.css"));
    }
}
