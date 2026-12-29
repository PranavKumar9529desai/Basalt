use std::collections::HashMap;
use std::path::{Path, PathBuf};

use super::{normalize_workspace_paths, WorkspaceDb, WorkspaceDbError};
use serde_json::Value;

/// Returns the path to the `.basalt/` directory inside a vault root.
fn basalt_dir(vault_path: &str) -> PathBuf {
    Path::new(vault_path).join(".basalt")
}

fn workspace_db_path(vault_path: &str) -> PathBuf {
    basalt_dir(vault_path).join("workspace.redb")
}

fn legacy_workspace_path(vault_path: &str) -> PathBuf {
    basalt_dir(vault_path).join("workspace.json")
}

pub fn open_workspace_db(vault_path: &str) -> Result<WorkspaceDb, WorkspaceDbError> {
    let db = WorkspaceDb::open_or_create(&workspace_db_path(vault_path))?;
    let legacy_path = legacy_workspace_path(vault_path);
    // Check legacy JSON presence before scanning the workspace database so
    // steady-state boots avoid a full table read when no legacy file exists.
    if legacy_path.exists() && db.load()?.is_empty() {
        let legacy = std::fs::read_to_string(legacy_path)?;
        let mut workspace = serde_json::from_str::<HashMap<String, Value>>(&legacy)?;
        let vault_p = Path::new(vault_path);
        for val in workspace.values_mut() {
            normalize_workspace_paths(vault_p, val);
        }
        db.replace(&workspace)?;
    }
    Ok(db)
}

/// Load the per-vault workspace state. The JSON file is read only as a
/// migration fallback; live state is stored in the ACID workspace database.
pub fn load_workspace(vault_path: &str) -> HashMap<String, Value> {
    match open_workspace_db(vault_path).and_then(|db| db.load_or_recover()) {
        Ok(workspace) => workspace,
        Err(error) => {
            eprintln!("failed to load workspace database: {error}");
            let legacy_path = legacy_workspace_path(vault_path);
            if let Ok(contents) = std::fs::read_to_string(&legacy_path) {
                if let Ok(mut legacy) = serde_json::from_str::<HashMap<String, Value>>(&contents) {
                    let vault_p = Path::new(vault_path);
                    for val in legacy.values_mut() {
                        normalize_workspace_paths(vault_p, val);
                    }
                    return legacy;
                }
            }
            HashMap::new()
        }
    }
}

/// Compatibility helper for callers that still persist a complete snapshot.
pub fn save_workspace(vault_path: &str, workspace: &HashMap<String, Value>) {
    let mut normalized = workspace.clone();
    let vault_p = Path::new(vault_path);
    for val in normalized.values_mut() {
        normalize_workspace_paths(vault_p, val);
    }
    match open_workspace_db(vault_path).and_then(|db| db.replace(&normalized)) {
        Ok(()) => {}
        Err(error) => eprintln!("failed to save workspace database: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_json_is_migrated_without_deleting_the_source() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("create vault");
        let legacy_path = vault.join(".basalt/workspace.json");
        std::fs::write(&legacy_path, r#"{"tabsWorkspace":{"activePaneId":"p1"}}"#)
            .expect("write legacy");

        let db = open_workspace_db(vault.to_str().expect("utf8")).expect("open");
        assert_eq!(
            db.load().expect("load")["tabsWorkspace"],
            serde_json::json!({"activePaneId": "p1"})
        );
        assert!(legacy_path.exists());
    }

    #[test]
    fn legacy_json_migration_normalizes_absolute_vault_paths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("my-vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("create vault");
        let vault_str = vault.to_str().expect("utf8");

        let note_in_vault = vault.join("notes/daily.md");
        let note_in_vault_str = note_in_vault.to_str().expect("utf8");
        let outside_note = "/other/folder/external.md";

        let legacy_json = serde_json::json!({
            "tabsWorkspace": {
                "activePaneId": "p1",
                "tabs": [
                    {
                        "id": "t1",
                        "path": note_in_vault_str,
                        "history": [note_in_vault_str, outside_note]
                    }
                ]
            }
        });

        let legacy_path = vault.join(".basalt/workspace.json");
        std::fs::write(&legacy_path, serde_json::to_string(&legacy_json).unwrap())
            .expect("write legacy");

        let db = open_workspace_db(vault_str).expect("open");
        let loaded = db.load().expect("load");
        let tab = &loaded["tabsWorkspace"]["tabs"][0];
        assert_eq!(tab["path"], "notes/daily.md");
        assert_eq!(tab["history"][0], "notes/daily.md");
        assert_eq!(tab["history"][1], outside_note);
    }

    #[test]
    fn corrupt_database_does_not_delete_file_and_falls_back_to_legacy() {
        let dir = tempfile::tempdir().expect("tempdir");
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(vault.join(".basalt")).expect("create vault");
        let vault_str = vault.to_str().expect("utf8");

        let db_path = vault.join(".basalt/workspace.redb");
        std::fs::write(&db_path, b"garbage data not a redb file").expect("write garbage db");

        let legacy_path = vault.join(".basalt/workspace.json");
        std::fs::write(
            &legacy_path,
            r#"{"tabsWorkspace":{"activePaneId":"fallback"}}"#,
        )
        .expect("write legacy");

        let loaded = load_workspace(vault_str);
        assert_eq!(
            loaded["tabsWorkspace"],
            serde_json::json!({"activePaneId": "fallback"})
        );
        // Critical: corrupt database file was NOT silently deleted
        assert!(db_path.exists());
    }
}
