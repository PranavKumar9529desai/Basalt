//! Vault-scoped bookmark authority in `WorkspaceDb` (ADR-0152).
//!
//! Bookmarks are stored losslessly as one JSON document in the `bookmarks`
//! table so nested groups, ordering, and opaque display fields survive a
//! round-trip. Legacy `.obsidian/bookmarks.json` / `.basalt/bookmarks.json`
//! files are import inputs only: they are read once when the table is empty,
//! malformed entries are reported and dropped from the imported copy, and the
//! source files are never overwritten or deleted.

use std::path::Path;

use basalt_types::VaultPath;
use redb::{ReadableTable, TableDefinition};
use serde_json::{json, Value};
use thiserror::Error;

use super::{WorkspaceDb, WorkspaceDbError};

/// One row per vault holding the complete bookmark document (nested groups
/// and opaque fields included).
pub const BOOKMARKS_TABLE: TableDefinition<&str, &[u8]> = TableDefinition::new("bookmarks");
const BOOKMARKS_DOCUMENT_KEY: &str = "document";

#[derive(Debug, Error, PartialEq, Eq)]
pub enum BookmarkPathError {
    #[error("invalid vault-relative bookmark path '{path}': {reason}")]
    InvalidPath { path: String, reason: String },
    #[error("malformed bookmarks document: {0}")]
    Malformed(String),
}

/// Result of a one-time legacy JSON import attempt.
#[derive(Debug, Clone, PartialEq)]
pub struct LegacyBookmarkImport {
    pub document: Value,
    pub warnings: Vec<String>,
}

impl WorkspaceDb {
    /// Load the persisted bookmark document, if any. Malformed stored bytes
    /// propagate as an error instead of silently blanking the vault's data.
    pub fn load_bookmarks(&self) -> Result<Option<Value>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(BOOKMARKS_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get(BOOKMARKS_DOCUMENT_KEY)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let document = serde_json::from_slice(entry.value())?;
        Ok(Some(document))
    }

    /// Persist the complete bookmark document in one write transaction.
    pub fn save_bookmarks(&self, document: &Value) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(document)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(BOOKMARKS_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(BOOKMARKS_DOCUMENT_KEY, encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    fn update_bookmarks<F>(&self, update: F) -> Result<usize, WorkspaceDbError>
    where
        F: FnOnce(&mut Value) -> usize,
    {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let changed = {
            let mut table = write_txn
                .open_table(BOOKMARKS_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            let existing = table
                .get(BOOKMARKS_DOCUMENT_KEY)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
                .map(|entry| entry.value().to_vec());
            let Some(bytes) = existing else {
                return Ok(0);
            };
            let mut document: Value = serde_json::from_slice(&bytes)?;
            let changed = update(&mut document);
            if changed > 0 {
                let encoded = serde_json::to_vec(&document)?;
                table
                    .insert(BOOKMARKS_DOCUMENT_KEY, encoded.as_slice())
                    .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            }
            changed
        };
        if changed > 0 {
            write_txn
                .commit()
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        Ok(changed)
    }

    /// Rewrite an exact bookmarked path after a rename (`old_path` → `new_path`).
    pub fn rekey_bookmark_path(
        &self,
        old_path: &str,
        new_path: &str,
    ) -> Result<usize, WorkspaceDbError> {
        if old_path == new_path {
            return Ok(0);
        }
        self.update_bookmarks(|document| {
            rewrite_bookmark_paths(document, |path| {
                (path == old_path).then(|| new_path.to_string())
            })
        })
    }

    /// Rewrite every bookmark under `old_prefix` after a folder rename/move.
    pub fn rekey_bookmark_path_prefix(
        &self,
        old_prefix: &str,
        new_prefix: &str,
    ) -> Result<usize, WorkspaceDbError> {
        let old_trimmed = old_prefix.trim_end_matches('/');
        let new_trimmed = new_prefix.trim_end_matches('/');
        if old_trimmed.is_empty() || old_trimmed == new_trimmed {
            return Ok(0);
        }
        let old_slash = format!("{old_trimmed}/");
        self.update_bookmarks(|document| {
            rewrite_bookmark_paths(document, |path| {
                if path == old_trimmed {
                    return Some(new_trimmed.to_string());
                }
                path.strip_prefix(&old_slash)
                    .map(|rest| format!("{new_trimmed}/{rest}"))
            })
        })
    }

    /// Remove bookmarks for deleted paths (exact file or deleted folder tree).
    pub fn delete_bookmarks_for_paths(&self, paths: &[String]) -> Result<usize, WorkspaceDbError> {
        let deleted: Vec<&str> = paths
            .iter()
            .map(|path| path.trim_end_matches('/'))
            .filter(|path| !path.is_empty())
            .collect();
        if deleted.is_empty() {
            return Ok(0);
        }
        self.update_bookmarks(|document| {
            remove_bookmark_paths(document, |path| {
                deleted.iter().any(|target| {
                    path == *target
                        || path
                            .strip_prefix(target)
                            .is_some_and(|rest| rest.starts_with('/'))
                })
            })
        })
    }

    /// Remove bookmarks under a deleted folder prefix.
    pub fn delete_bookmark_path_prefix(&self, prefix: &str) -> Result<usize, WorkspaceDbError> {
        let trimmed = prefix.trim_end_matches('/');
        if trimmed.is_empty() {
            return Ok(0);
        }
        self.delete_bookmarks_for_paths(&[trimmed.to_string()])
    }
}

fn item_items_mut(item: &mut Value) -> Option<&mut Vec<Value>> {
    item.as_object_mut()
        .and_then(|map| map.get_mut("items"))
        .and_then(Value::as_array_mut)
}

fn document_items_mut(document: &mut Value) -> Option<&mut Vec<Value>> {
    match document {
        Value::Array(items) => Some(items),
        Value::Object(map) => map.get_mut("items").and_then(Value::as_array_mut),
        _ => None,
    }
}

fn rewrite_bookmark_paths(
    document: &mut Value,
    transform: impl Fn(&str) -> Option<String> + Copy,
) -> usize {
    fn visit(items: &mut [Value], transform: impl Fn(&str) -> Option<String> + Copy) -> usize {
        let mut changed = 0;
        for item in items {
            let Some(map) = item.as_object_mut() else {
                continue;
            };
            if let Some(Value::String(path)) = map.get_mut("path") {
                if let Some(next) = transform(path) {
                    *path = next;
                    changed += 1;
                }
            }
            if let Some(Value::Array(nested)) = map.get_mut("items") {
                changed += visit(nested, transform);
            }
        }
        changed
    }
    let Some(items) = document_items_mut(document) else {
        return 0;
    };
    visit(items, transform)
}

fn remove_bookmark_paths(document: &mut Value, matches: impl Fn(&str) -> bool + Copy) -> usize {
    fn filter_items(
        items: Vec<Value>,
        matches: impl Fn(&str) -> bool + Copy,
    ) -> (Vec<Value>, usize) {
        let mut kept = Vec::with_capacity(items.len());
        let mut removed = 0;
        for mut item in items {
            let pointed_match = item
                .as_object()
                .and_then(|map| map.get("path"))
                .and_then(Value::as_str)
                .is_some_and(&matches);
            if pointed_match {
                removed += 1;
                continue;
            }
            if let Some(nested) = item_items_mut(&mut item) {
                let nested = std::mem::take(nested);
                let (kept_nested, nested_removed) = filter_items(nested, matches);
                removed += nested_removed;
                if let Some(items) = item_items_mut(&mut item) {
                    *items = kept_nested;
                }
            }
            kept.push(item);
        }
        (kept, removed)
    }
    let Some(items) = document_items_mut(document) else {
        return 0;
    };
    let items = std::mem::take(items);
    let (kept, removed) = filter_items(items, matches);
    if let Some(slot) = document_items_mut(document) {
        *slot = kept;
    }
    removed
}

fn malformed_message(prefix: &str, detail: impl std::fmt::Display) -> String {
    format!("{prefix}: {detail}")
}

fn normalize_item(
    item: &mut Value,
    vault_root: &Path,
    allow_legacy_absolute: bool,
    warnings: &mut Vec<String>,
    location: &str,
) -> Result<bool, BookmarkPathError> {
    let Some(map) = item.as_object_mut() else {
        if allow_legacy_absolute {
            warnings.push(malformed_message(
                location,
                "bookmark entry is not an object; dropped",
            ));
            return Ok(false);
        }
        return Err(BookmarkPathError::Malformed(format!(
            "{location}: bookmark entry is not an object"
        )));
    };

    let item_type = map.get("type").and_then(Value::as_str).map(str::to_owned);
    if item_type.is_none() {
        if allow_legacy_absolute {
            warnings.push(malformed_message(
                location,
                "bookmark entry is missing a string type; dropped",
            ));
            return Ok(false);
        }
        return Err(BookmarkPathError::Malformed(format!(
            "{location}: bookmark entry is missing a string type"
        )));
    }

    if let Some(path_value) = map.get_mut("path") {
        let Value::String(path) = path_value else {
            if allow_legacy_absolute {
                warnings.push(malformed_message(
                    location,
                    "bookmark path is not a string; dropped",
                ));
                return Ok(false);
            }
            return Err(BookmarkPathError::Malformed(format!(
                "{location}: bookmark path is not a string"
            )));
        };
        match VaultPath::new(path) {
            Ok(relative) => *path = relative.into_inner(),
            Err(error) if allow_legacy_absolute => {
                match VaultPath::from_fs_path(vault_root, Path::new(path)) {
                    Ok(relative) => *path = relative.into_inner(),
                    Err(_) => {
                        warnings.push(malformed_message(
                            location,
                            format!(
                                "invalid vault-relative bookmark path '{path}': {error}; dropped"
                            ),
                        ));
                        return Ok(false);
                    }
                }
            }
            Err(error) => {
                return Err(BookmarkPathError::InvalidPath {
                    path: path.clone(),
                    reason: error.to_string(),
                });
            }
        }
    }

    let item_type = item_type.unwrap_or_default();
    if matches!(item_type.as_str(), "file" | "folder" | "heading")
        && !map.get("path").is_some_and(Value::is_string)
    {
        if allow_legacy_absolute {
            warnings.push(malformed_message(
                location,
                format!("{item_type} bookmark is missing a string path; dropped"),
            ));
            return Ok(false);
        }
        return Err(BookmarkPathError::Malformed(format!(
            "{location}: {item_type} bookmark is missing a string path"
        )));
    }

    if let Some(items_value) = map.get_mut("items") {
        let Value::Array(items) = items_value else {
            if allow_legacy_absolute {
                warnings.push(malformed_message(
                    location,
                    "bookmark group items is not an array; dropped",
                ));
                return Ok(false);
            }
            return Err(BookmarkPathError::Malformed(format!(
                "{location}: bookmark group items is not an array"
            )));
        };
        normalize_items(items, vault_root, allow_legacy_absolute, warnings, location)?;
    }

    Ok(true)
}

fn normalize_items(
    items: &mut Vec<Value>,
    vault_root: &Path,
    allow_legacy_absolute: bool,
    warnings: &mut Vec<String>,
    parent: &str,
) -> Result<(), BookmarkPathError> {
    let mut kept = Vec::with_capacity(items.len());
    for (index, mut item) in std::mem::take(items).into_iter().enumerate() {
        let location = if parent.is_empty() {
            format!("items[{index}]")
        } else {
            format!("{parent}.items[{index}]")
        };
        if normalize_item(
            &mut item,
            vault_root,
            allow_legacy_absolute,
            warnings,
            &location,
        )? {
            kept.push(item);
        }
    }
    *items = kept;
    Ok(())
}

/// Validate and normalize bookmark paths in a document. In strict mode
/// (`allow_legacy_absolute == false`) invalid entries fail the save; in legacy
/// import mode absolute paths inside the vault are relativized and malformed
/// entries are dropped and reported in the returned warnings.
pub fn normalize_bookmarks_document(
    document: &mut Value,
    vault_root: &Path,
    allow_legacy_absolute: bool,
) -> Result<Vec<String>, BookmarkPathError> {
    let mut warnings = Vec::new();
    match document {
        Value::Object(map) => {
            if let Some(items_value) = map.get_mut("items") {
                let Value::Array(items) = items_value else {
                    if allow_legacy_absolute {
                        warnings.push(
                            "bookmarks document items is not an array; using empty list"
                                .to_string(),
                        );
                        *items_value = Value::Array(Vec::new());
                    } else {
                        return Err(BookmarkPathError::Malformed(
                            "bookmarks document items is not an array".to_string(),
                        ));
                    }
                    return Ok(warnings);
                };
                normalize_items(items, vault_root, allow_legacy_absolute, &mut warnings, "")?;
            }
        }
        Value::Array(items) => {
            normalize_items(items, vault_root, allow_legacy_absolute, &mut warnings, "")?;
        }
        _ => {
            if allow_legacy_absolute {
                warnings.push(
                    "bookmarks document is not an object or array; using empty list".to_string(),
                );
                *document = json!({ "items": [] });
            } else {
                return Err(BookmarkPathError::Malformed(
                    "bookmarks document must be an object or array".to_string(),
                ));
            }
        }
    }
    Ok(warnings)
}

/// Import legacy bookmark JSON once when the redb bookmark table is empty.
///
/// Precedence matches the previous behavior: `.obsidian/bookmarks.json` is
/// tried first, then `.basalt/bookmarks.json`. Source files are only read;
/// a successful import is committed to `WorkspaceDb` and never written back.
/// Returns `Ok(None)` when no legacy file exists (the table stays empty).
pub fn import_legacy_bookmarks(
    db: &WorkspaceDb,
    vault_root: &Path,
) -> Result<Option<LegacyBookmarkImport>, WorkspaceDbError> {
    if db.load_bookmarks()?.is_some() {
        return Ok(None);
    }

    let candidates = [
        vault_root.join(".obsidian").join("bookmarks.json"),
        vault_root.join(".basalt").join("bookmarks.json"),
    ];
    let mut warnings = Vec::new();
    let mut found_legacy = false;

    for path in candidates {
        if !path.exists() {
            continue;
        }
        found_legacy = true;
        let content = match std::fs::read_to_string(&path) {
            Ok(content) => content,
            Err(error) => {
                warnings.push(format!(
                    "failed to read legacy bookmarks {}: {error}",
                    path.display()
                ));
                continue;
            }
        };
        let mut document: Value = match serde_json::from_str(&content) {
            Ok(document) => document,
            Err(error) => {
                warnings.push(format!(
                    "invalid legacy bookmarks JSON {}: {error}",
                    path.display()
                ));
                continue;
            }
        };
        let normalize_warnings = normalize_bookmarks_document(&mut document, vault_root, true)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        warnings.extend(normalize_warnings);
        db.save_bookmarks(&document)?;
        return Ok(Some(LegacyBookmarkImport { document, warnings }));
    }

    if !found_legacy {
        return Ok(None);
    }

    // Legacy files existed but none could be parsed: record an empty imported
    // document so repeated reads do not re-report the same corrupt source.
    let document = json!({ "items": [] });
    db.save_bookmarks(&document)?;
    Ok(Some(LegacyBookmarkImport { document, warnings }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open() -> (tempfile::TempDir, WorkspaceDb) {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = WorkspaceDb::open_or_create(&dir.path().join("workspace.redb")).expect("open");
        (dir, db)
    }

    #[test]
    fn bookmarks_roundtrip_preserves_nested_groups_and_opaque_fields() {
        let (_dir, db) = open();
        let document = json!({
            "items": [
                {
                    "type": "group",
                    "title": "Work",
                    "opaqueGroupField": {"color": "red"},
                    "items": [
                        {
                            "type": "heading",
                            "path": "Notes/Plan.md",
                            "subpath": "#Roadmap",
                            "ctime": 123,
                            "opaqueField": [1, 2, 3]
                        }
                    ]
                }
            ],
            "opaqueTopLevel": true
        });
        db.save_bookmarks(&document).expect("save");
        assert_eq!(db.load_bookmarks().expect("load"), Some(document));
    }

    #[test]
    fn bookmarks_survive_reopen() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let document = json!({"items":[{"type":"file","path":"a.md","custom":"keep"}]});
        {
            let db = WorkspaceDb::open_or_create(&path).expect("open");
            db.save_bookmarks(&document).expect("save");
        }
        let reopened = WorkspaceDb::open_or_create(&path).expect("reopen");
        assert_eq!(reopened.load_bookmarks().expect("load"), Some(document));
    }

    #[test]
    fn rekey_and_delete_are_transactional_and_preserve_fields() {
        let (_dir, db) = open();
        let document = json!({
            "items": [
                {"type": "group", "title": "G", "items": [
                    {"type": "file", "path": "Projects/one.md", "title": "One", "opaque": 1},
                    {"type": "heading", "path": "Projects/sub/two.md", "subpath": "#H"}
                ]},
                {"type": "folder", "path": "Projects"}
            ]
        });
        db.save_bookmarks(&document).expect("save");

        assert_eq!(
            db.rekey_bookmark_path("Projects/one.md", "Archive/one.md")
                .expect("rekey exact"),
            1
        );
        assert_eq!(
            db.rekey_bookmark_path_prefix("Projects", "Archive")
                .expect("rekey prefix"),
            2
        );
        let after_rekey = db.load_bookmarks().expect("load").expect("document");
        assert_eq!(
            after_rekey,
            json!({
                "items": [
                    {"type": "group", "title": "G", "items": [
                        {"type": "file", "path": "Archive/one.md", "title": "One", "opaque": 1},
                        {"type": "heading", "path": "Archive/sub/two.md", "subpath": "#H"}
                    ]},
                    {"type": "folder", "path": "Archive"}
                ]
            })
        );

        assert_eq!(
            db.delete_bookmarks_for_paths(&["Archive/sub".to_string()])
                .expect("delete path"),
            1
        );
        assert_eq!(
            db.delete_bookmark_path_prefix("Archive")
                .expect("delete prefix"),
            2
        );
        assert_eq!(
            db.load_bookmarks().expect("load").expect("document"),
            json!({"items": [{"type": "group", "title": "G", "items": []}]})
        );
    }

    #[test]
    fn malformed_stored_bookmark_row_propagates_errors() {
        let (_dir, db) = open();
        let write_txn = db.db.begin_write().expect("begin write");
        {
            let mut table = write_txn.open_table(BOOKMARKS_TABLE).expect("table");
            table
                .insert(BOOKMARKS_DOCUMENT_KEY, b"not valid json".as_slice())
                .expect("corrupt row");
        }
        write_txn.commit().expect("commit");
        assert!(db.load_bookmarks().is_err());
        assert!(db.rekey_bookmark_path("a.md", "b.md").is_err());
        assert!(db
            .delete_bookmarks_for_paths(&["a.md".to_string()])
            .is_err());
    }

    #[test]
    fn normalize_strict_rejects_malformed_entries_and_legacy_reports_them() {
        let vault = tempfile::tempdir().expect("tempdir");
        let mut strict = json!({
            "items": [
                {"type": "file", "path": "../escape.md"},
                {"type": "file", "path": "ok.md"}
            ]
        });
        assert!(normalize_bookmarks_document(&mut strict, vault.path(), false).is_err());

        let absolute = vault.path().join("inside.md");
        let mut legacy = json!({
            "items": [
                "garbage",
                {"type": "file"},
                {"type": "file", "path": "../escape.md"},
                {"type": "file", "path": absolute.to_string_lossy()},
                {"type": "group", "title": "Nested", "items": [
                    {"type": "search", "query": "tag:#todo", "opaque": true}
                ]}
            ]
        });
        let warnings = normalize_bookmarks_document(&mut legacy, vault.path(), true)
            .expect("legacy normalize");
        assert!(warnings.len() >= 3);
        assert_eq!(
            legacy,
            json!({
                "items": [
                    {"type": "file", "path": "inside.md"},
                    {"type": "group", "title": "Nested", "items": [
                        {"type": "search", "query": "tag:#todo", "opaque": true}
                    ]}
                ]
            })
        );
    }
}
