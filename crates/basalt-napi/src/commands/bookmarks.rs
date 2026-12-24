use serde_json::Value;

use crate::app_state::AppState;
use crate::core::workspace::{
    import_legacy_bookmarks, normalize_bookmarks_document, open_workspace_db, WorkspaceDb,
};
use crate::error::{AppError, AppResult};

fn workspace_db(state: &AppState, vault_path: &str) -> AppResult<WorkspaceDb> {
    if let Some(db) = state.current_workspace_db() {
        return Ok(db);
    }
    if let Ok(session) = state.session() {
        session.install_workspace_db()?;
        if let Some(db) = session.current_workspace_db() {
            return Ok(db);
        }
    }
    Ok(open_workspace_db(vault_path)?)
}

fn report_warnings(warnings: &[String]) {
    for warning in warnings {
        eprintln!("[bookmarks] {warning}");
    }
}

/// Load bookmarks for the active vault from the canonical `WorkspaceDb`
/// table. When the table is empty, legacy `.obsidian/bookmarks.json` (tried
/// first) or `.basalt/bookmarks.json` is imported once into redb; the legacy
/// source files are only read and never written back.
pub fn load_bookmarks(state: &AppState) -> AppResult<Value> {
    let Some(vault_path) = state.vault_path() else {
        return Ok(serde_json::json!({ "items": [] }));
    };
    let vault_str = vault_path.to_string_lossy().to_string();
    let db = workspace_db(state, &vault_str)?;

    let (mut document, warnings) = match db.load_bookmarks()? {
        Some(document) => (document, Vec::new()),
        None => match import_legacy_bookmarks(&db, &vault_path)? {
            Some(import) => (import.document, import.warnings),
            None => (serde_json::json!({ "items": [] }), Vec::new()),
        },
    };

    report_warnings(&warnings);
    if !warnings.is_empty() {
        if let Value::Object(map) = &mut document {
            map.insert("warnings".to_string(), serde_json::json!(warnings));
        }
    }
    Ok(document)
}

/// Save bookmarks for the active vault to the canonical `WorkspaceDb` table.
/// Validation and storage errors propagate; legacy bookmark JSON is never
/// written.
pub fn save_bookmarks(state: &AppState, mut data: Value) -> AppResult<()> {
    let Some(vault_path) = state.vault_path() else {
        return Ok(());
    };
    let vault_str = vault_path.to_string_lossy().to_string();
    let warnings = normalize_bookmarks_document(&mut data, &vault_path, false)
        .map_err(|error| AppError::Validation(error.to_string()))?;
    report_warnings(&warnings);
    let db = workspace_db(state, &vault_str)?;
    db.save_bookmarks(&data)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::Path;
    use std::sync::Arc;

    use serde_json::json;

    use super::*;
    use crate::core::session::VaultSession;
    use crate::error::AppError;

    fn state_for(vault: &Path) -> AppState {
        let state = AppState::default();
        let session = Arc::new(VaultSession::new(
            vault.to_path_buf(),
            state.generation_token(),
        ));
        session
            .install_workspace_db()
            .expect("install workspace db");
        *state.session.write() = Some(session);
        state
    }

    fn vault_with_legacy(
        dir: &tempfile::TempDir,
        relative: &str,
        contents: &str,
    ) -> std::path::PathBuf {
        let root = dir.path().join("vault");
        let path = root.join(relative);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("legacy dir");
        }
        std::fs::write(&path, contents).expect("write legacy bookmarks");
        root
    }

    #[test]
    fn no_vault_loads_empty_and_saves_without_error() {
        let state = AppState::default();
        assert_eq!(load_bookmarks(&state).unwrap(), json!({"items": []}));
        save_bookmarks(&state, json!({"items": []})).unwrap();
    }

    #[test]
    fn legacy_obsidian_imports_once_preserving_nested_groups_and_opaque_fields() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(&vault).expect("vault");
        let inside = vault.join("notes/inside.md");
        std::fs::create_dir_all(inside.parent().unwrap()).expect("notes");
        std::fs::write(&inside, "# Inside").expect("note");
        let legacy_path = vault.join(".obsidian/bookmarks.json");
        std::fs::create_dir_all(legacy_path.parent().unwrap()).expect(".obsidian");
        let legacy = json!({
            "items": [
                {
                    "type": "group",
                    "title": "Work",
                    "color": "custom-opaque",
                    "items": [
                        {
                            "type": "file",
                            "path": inside.to_string_lossy(),
                            "ctime": 42,
                            "opaque": {"nested": true}
                        },
                        {
                            "type": "search",
                            "query": "tag:#todo",
                            "title": "Todos"
                        }
                    ]
                }
            ]
        });
        let legacy_bytes = serde_json::to_string_pretty(&legacy).unwrap();
        std::fs::write(&legacy_path, &legacy_bytes).expect("write legacy");
        let state = state_for(&vault);

        let loaded = load_bookmarks(&state).expect("load");
        assert_eq!(
            loaded,
            json!({
                "items": [
                    {
                        "type": "group",
                        "title": "Work",
                        "color": "custom-opaque",
                        "items": [
                            {
                                "type": "file",
                                "path": "notes/inside.md",
                                "ctime": 42,
                                "opaque": {"nested": true}
                            },
                            {
                                "type": "search",
                                "query": "tag:#todo",
                                "title": "Todos"
                            }
                        ]
                    }
                ]
            })
        );
        assert_eq!(std::fs::read_to_string(&legacy_path).unwrap(), legacy_bytes);
        assert!(!vault.join(".basalt/bookmarks.json").exists());

        // Persisted in WorkspaceDb: the legacy file is no longer consulted.
        let mut changed = legacy.clone();
        changed["items"][0]["title"] = json!("Changed on disk");
        std::fs::write(&legacy_path, serde_json::to_vec(&changed).unwrap()).expect("modify legacy");
        assert_eq!(load_bookmarks(&state).expect("reload"), loaded);
        assert_eq!(
            state
                .current_workspace_db()
                .expect("db")
                .load_bookmarks()
                .expect("stored"),
            Some(loaded)
        );
    }

    #[test]
    fn basalt_legacy_imports_when_obsidian_absent_and_obsidian_takes_precedence() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("basalt");
        std::fs::write(
            vault.join(".basalt/bookmarks.json"),
            r#"{"items":[{"type":"file","path":"basalt.md"}]}"#,
        )
        .expect("write basalt legacy");

        let state = state_for(&vault);
        assert_eq!(
            load_bookmarks(&state).expect("load basalt"),
            json!({"items": [{"type": "file", "path": "basalt.md"}]})
        );
        assert!(!vault.join(".obsidian/bookmarks.json").exists());

        let dir2 = tempfile::tempdir().expect("tempdir");
        let vault2 = dir2.path().join("vault");
        std::fs::create_dir_all(vault2.join(".obsidian")).expect("obsidian");
        std::fs::create_dir_all(vault2.join(".basalt")).expect("basalt");
        std::fs::write(
            vault2.join(".obsidian/bookmarks.json"),
            r#"{"items":[{"type":"file","path":"obsidian.md"}]}"#,
        )
        .expect("write obsidian");
        std::fs::write(
            vault2.join(".basalt/bookmarks.json"),
            r#"{"items":[{"type":"file","path":"basalt.md"}]}"#,
        )
        .expect("write basalt");
        let state2 = state_for(&vault2);
        assert_eq!(
            load_bookmarks(&state2).expect("load obsidian precedence"),
            json!({"items": [{"type": "file", "path": "obsidian.md"}]})
        );
    }

    #[test]
    fn legacy_import_reports_malformed_entries_and_leaves_source_untouched() {
        let dir = tempfile::tempdir().expect("tempdir");
        let legacy_bytes = r##"{
          "items": [
            "not an object",
            {"type": "file"},
            {"type": "file", "path": "../outside.md"},
            {"type": "file", "path": "keep.md", "opaque": 7},
            {"type": "group", "title": "Nested", "items": [
              {"type": "heading", "path": "keep.md", "subpath": "#H"}
            ]}
          ]
        }"##;
        let vault = vault_with_legacy(&dir, ".basalt/bookmarks.json", legacy_bytes);
        let source_path = vault.join(".basalt/bookmarks.json");
        let state = state_for(&vault);

        let loaded = load_bookmarks(&state).expect("load");
        assert_eq!(
            loaded["items"],
            json!([
                {"type": "file", "path": "keep.md", "opaque": 7},
                {"type": "group", "title": "Nested", "items": [
                    {"type": "heading", "path": "keep.md", "subpath": "#H"}
                ]}
            ])
        );
        let warnings = loaded["warnings"].as_array().expect("warnings report");
        assert!(warnings.len() >= 3, "expected malformed entries reported");
        assert_eq!(std::fs::read_to_string(&source_path).unwrap(), legacy_bytes);
        assert!(!vault.join(".obsidian/bookmarks.json").exists());

        // The imported copy is stored clean; a second load returns redb bytes.
        let second = load_bookmarks(&state).expect("second load");
        assert_eq!(second["items"], loaded["items"]);
        assert!(second.get("warnings").is_none());
        assert_eq!(std::fs::read_to_string(&source_path).unwrap(), legacy_bytes);
    }

    #[test]
    fn malformed_legacy_json_falls_back_to_next_source_and_reports() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".obsidian")).expect("obsidian");
        std::fs::create_dir_all(vault.join(".basalt")).expect("basalt");
        std::fs::write(vault.join(".obsidian/bookmarks.json"), "{ not json").expect("bad obsidian");
        std::fs::write(
            vault.join(".basalt/bookmarks.json"),
            r#"{"items":[{"type":"file","path":"ok.md"}]}"#,
        )
        .expect("basalt");
        let state = state_for(&vault);

        let loaded = load_bookmarks(&state).expect("load");
        assert_eq!(loaded["items"], json!([{"type": "file", "path": "ok.md"}]));
        assert_eq!(loaded["warnings"].as_array().expect("warning").len(), 1);
        assert_eq!(
            std::fs::read_to_string(vault.join(".obsidian/bookmarks.json")).unwrap(),
            "{ not json"
        );
    }

    #[test]
    fn redb_table_populated_blocks_legacy_import() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".obsidian")).expect("obsidian");
        std::fs::write(
            vault.join(".obsidian/bookmarks.json"),
            r#"{"items":[{"type":"file","path":"legacy.md"}]}"#,
        )
        .expect("legacy");
        let state = state_for(&vault);
        save_bookmarks(
            &state,
            json!({"items": [{"type": "file", "path": "saved.md"}]}),
        )
        .expect("save");

        let loaded = load_bookmarks(&state).expect("load");
        assert_eq!(
            loaded,
            json!({"items": [{"type": "file", "path": "saved.md"}]})
        );
        assert_eq!(
            std::fs::read_to_string(vault.join(".obsidian/bookmarks.json")).unwrap(),
            r#"{"items":[{"type":"file","path":"legacy.md"}]}"#
        );
    }

    #[test]
    fn save_does_not_write_json_back_and_propagates_validation_errors() {
        let dir = tempfile::tempdir().expect("tempdir");
        let legacy_bytes = r#"{"items":[{"type":"file","path":"old.md"}]}"#;
        let vault = vault_with_legacy(&dir, ".obsidian/bookmarks.json", legacy_bytes);
        let state = state_for(&vault);
        load_bookmarks(&state).expect("import legacy");

        save_bookmarks(
            &state,
            json!({"items": [{"type": "file", "path": "new.md"}]}),
        )
        .expect("save");
        assert_eq!(
            std::fs::read_to_string(vault.join(".obsidian/bookmarks.json")).unwrap(),
            legacy_bytes
        );
        assert!(!vault.join(".basalt/bookmarks.json").exists());
        assert_eq!(
            load_bookmarks(&state).expect("load"),
            json!({"items": [{"type": "file", "path": "new.md"}]})
        );

        let error = save_bookmarks(
            &state,
            json!({"items": [{"type": "file", "path": "../escape.md"}]}),
        )
        .expect_err("invalid path must fail");
        assert!(matches!(error, AppError::Validation(_)));
        assert_eq!(
            load_bookmarks(&state).expect("previous value preserved"),
            json!({"items": [{"type": "file", "path": "new.md"}]})
        );
    }

    #[test]
    fn bookmarks_are_scoped_per_vault_session() {
        let dir_a = tempfile::tempdir().expect("tempdir a");
        let vault_a = dir_a.path().join("vault-a");
        std::fs::create_dir_all(vault_a.join(".basalt")).expect("a");
        std::fs::write(
            vault_a.join(".basalt/bookmarks.json"),
            r#"{"items":[{"type":"file","path":"a.md"}]}"#,
        )
        .expect("legacy a");
        let state = state_for(&vault_a);
        assert_eq!(
            load_bookmarks(&state).expect("load a"),
            json!({"items": [{"type": "file", "path": "a.md"}]})
        );

        let dir_b = tempfile::tempdir().expect("tempdir b");
        let vault_b = dir_b.path().join("vault-b");
        std::fs::create_dir_all(vault_b.join(".basalt")).expect("b");
        std::fs::write(
            vault_b.join(".basalt/bookmarks.json"),
            r#"{"items":[{"type":"folder","path":"b"}]}"#,
        )
        .expect("legacy b");
        let session_b = Arc::new(VaultSession::new(vault_b.clone(), state.generation_token()));
        session_b.install_workspace_db().expect("install b db");
        *state.session.write() = Some(session_b);

        assert_eq!(
            load_bookmarks(&state).expect("load b"),
            json!({"items": [{"type": "folder", "path": "b"}]})
        );
        assert_eq!(
            std::fs::read_to_string(vault_a.join(".basalt/bookmarks.json")).unwrap(),
            r#"{"items":[{"type":"file","path":"a.md"}]}"#
        );
        assert!(!vault_a.join(".obsidian/bookmarks.json").exists());
        assert!(!vault_b.join(".obsidian/bookmarks.json").exists());
    }
}
