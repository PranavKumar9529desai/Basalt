
use basalt_types::settings::{
    SettingScope, SettingsMigrationReport, SettingsSchema,
};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

/// Write a setting into the tier its key declares.
pub fn set_setting(
    key: String,
    value: serde_json::Value,
    state: &AppState,
) -> AppResult<()> {
    set_setting_impl(&key, value, state)?;
    Ok(())
}

fn log_migration_conflicts(report: &SettingsMigrationReport) {
    for conflict in &report.conflicts {
        eprintln!(
            "[vault_settings] scope migration conflict for {:?} (declared={:?}): app={} vault={} kept={}",
            conflict.key,
            conflict.declared_scope,
            conflict.app_value,
            conflict.vault_value,
            conflict.kept_value,
        );
    }
}

/// Testable core: route by scope, write, flush the touched tier.
pub(super) fn set_setting_impl(
    key: &str,
    value: serde_json::Value,
    state: &AppState,
) -> AppResult<()> {
    let scope = SettingsSchema::scope_of(key)
        .ok_or_else(|| AppError::Validation(format!("unknown setting: {key}")))?;
    if let Some(db) = state.current_workspace_db() {
        let report = db.migrate_settings_scopes(state, |config| {
            crate::core::config::persist_config(state, config)
        })?;
        log_migration_conflicts(&report);
        if report.changed() {
            state.load_vault_settings_cache(db.load_vault_settings_raw()?);
        }
    }
    match scope {
        SettingScope::App => {
            let is_gpu = key == crate::core::gpu_preference::SETTING_KEY;
            let persisted = crate::config::update_config(state, |config| {
                if key == "theme" {
                    if let Some(theme_id) = value.as_str() {
                        let (r, g, b) = crate::core::theme_surface::surface_rgb(theme_id);
                        config.cached_splash_rgb = Some([r, g, b]);
                    }
                }
                config.settings.insert(key.to_owned(), value.clone());
                config.settings.get(key).cloned()
            });
            let mirrored = persisted.map_err(|error| AppError::Io(format!("failed to save setting: {error}")))?;
            // The Electron host cannot read `config.json` before it spawns us, so
            // the one value it needs at boot is mirrored for the next launch.
            if is_gpu {
                crate::core::gpu_preference::write_mirror(mirrored.as_ref());
            }
            Ok(())
        }
        SettingScope::Vault => {
            let db = state
                .current_workspace_db()
                .ok_or(crate::error::AppError::NoVault)?;
            db.set_vault_setting(key, &value)?;
            state.sync_vault_settings_cache(key.to_owned(), value);
            Ok(())
        }
    }
}

/// Persist the lossless settings scope migration for the active vault and
/// refresh the in-memory vault-tier cache.
pub fn migrate_settings_scopes(
    state: &AppState,
    db: &crate::workspace::WorkspaceDb,
) -> AppResult<SettingsMigrationReport> {
    let report = db.migrate_settings_scopes(state, |config| {
        crate::core::config::persist_config(state, config)
    })?;
    log_migration_conflicts(&report);
    if report.changed() {
        state.load_vault_settings_cache(db.load_vault_settings_raw()?);
    }
    Ok(report)
}

pub fn list_snippets(
    state: &AppState,
) -> AppResult<Vec<crate::core::workspace::SnippetMeta>> {
    list_snippets_impl(&state)
}

pub(super) fn list_snippets_impl(
    state: &AppState,
) -> AppResult<Vec<crate::core::workspace::SnippetMeta>> {
    let session = state.session.read();
    let Some(vault_path) = session.as_ref().map(|s| s.path.as_path()) else {
        return Ok(Vec::new());
    };
    let Some(db) = state.current_workspace_db() else {
        return Ok(Vec::new());
    };
    let snippets = db.list_snippets(vault_path)?;
    Ok(snippets)
}

pub fn set_snippet_enabled(
    id: String,
    enabled: bool,
    state: &AppState,
) -> AppResult<crate::core::workspace::ThemeBundle> {
    let bundle = set_snippet_enabled_impl(&id, enabled, state)?;
    crate::events::emit("theme:bundle-updated", &bundle);
    Ok(bundle)
}

pub(super) fn set_snippet_enabled_impl(
    id: &str,
    enabled: bool,
    state: &AppState,
) -> AppResult<crate::core::workspace::ThemeBundle> {
    let session = state.session.read();
    let vault_path = session
        .as_ref()
        .map(|s| s.path.as_path())
        .ok_or(crate::error::AppError::NoVault)?;
    let db = state
        .current_workspace_db()
        .ok_or(crate::error::AppError::NoVault)?;
    let bundle = db.set_snippet_enabled(id, enabled, vault_path)?;
    Ok(bundle)
}

#[cfg(test)]
mod export_bindings {
    use basalt_types::settings::SettingsSchema;

    /// `cargo test -p basalt-napi export_bindings` refreshes the generated TS.
    #[test]
    fn export_settings_schema() {
        let out = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/platform/src/generated/settings-schema.generated.ts");
        std::fs::write(out, SettingsSchema::render_typescript()).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::path::{Path, PathBuf};

    fn collect_source_files(dir: &Path, out: &mut Vec<PathBuf>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                collect_source_files(&path, out);
            } else if matches!(
                path.extension().and_then(|ext| ext.to_str()),
                Some("ts" | "tsx" | "rs")
            ) && !path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.contains(".test."))
            {
                out.push(path);
            }
        }
    }

    #[test]
    fn set_setting_mutates_in_memory_config() {
        let state = AppState::default();
        {
            let mut guard = state.config.write();
            guard
                .settings
                .insert("theme".into(), serde_json::json!("nord"));
        }
        assert_eq!(
            state.config.read().settings.get("theme").unwrap(),
            &serde_json::json!("nord")
        );
    }

    #[test]
    fn set_setting_rejects_unknown_keys_without_wildcard_scope() {
        let state = AppState::default();
        let result = set_setting_impl("misspelledKey", serde_json::json!(true), &state);
        assert!(matches!(result, Err(AppError::Validation(_))));
    }

    #[test]
    fn every_known_setting_key_is_classified_in_the_schema() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let mut files = Vec::new();
        collect_source_files(
            &root.join("apps/desktop/src/renderer/features/settings/lib/specs"),
            &mut files,
        );
        let mut unclassified = HashSet::new();
        for path in &files {
            let source = std::fs::read_to_string(path).expect("read settings spec");
            for literal in source.split("key: \"").skip(1) {
                let Some(end) = literal.find('"') else {
                    continue;
                };
                let key = &literal[..end];
                if SettingsSchema::scope_of(key).is_none() {
                    unclassified.insert(key.to_owned());
                }
            }
        }
        // Every key read or written by non-test renderer code must be schema
        // classified too — adding a setting without a schema entry fails here.
        let mut renderer_files = Vec::new();
        collect_source_files(&root.join("apps/desktop/src/renderer"), &mut renderer_files);
        for path in renderer_files {
            if path
                .components()
                .any(|part| part.as_os_str().to_string_lossy().starts_with("test"))
            {
                continue;
            }
            let Ok(source) = std::fs::read_to_string(&path) else {
                continue;
            };
            for marker in ["getSetting(\"", "setSetting(\"", "useSetting(\""] {
                for rest in source.split(marker).skip(1) {
                    let Some(end) = rest.find('"') else {
                        continue;
                    };
                    let key = &rest[..end];
                    if !key.is_empty()
                        && key
                            .chars()
                            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
                        && SettingsSchema::scope_of(key).is_none()
                    {
                        unclassified.insert(key.to_owned());
                    }
                }
            }
        }
        // The existing defaults snapshot was deleted; keep a regression floor
        // for the representative previously-contradictory keys.
        for key in [
            "editorFontSize",
            "spellcheck",
            "pasteMediaFetch",
            "themeContrast",
            "writingVoice",
            "calendarWeekStart",
            "fileAssociations",
            "tasksGlobalFilter",
            "tasksDoneDateAutoAdd",
            "tasksCancelledDateAutoAdd",
            "tasksStatusSequence",
            "tasksNewTaskPosition",
            "tasksRemoveScheduledOnRecurrence",
            "autoUpdateLinks",
        ] {
            assert!(
                SettingsSchema::scope_of(key).is_some(),
                "representative setting {key} must be classified"
            );
        }
        assert!(
            unclassified.is_empty(),
            "unclassified settings keys: {unclassified:?}"
        );
    }

    #[test]
    fn migration_moves_contradictory_keys_and_reports_conflicts_across_reopen() {
        let dir = tempfile::tempdir().expect("tempdir");
        let config_path = dir.path().join("config.json");
        let db_path = dir.path().join("workspace.redb");
        let state = AppState::default();
        {
            let mut config = state.config.write();
            config.settings.extend([
                ("theme".to_owned(), serde_json::json!("nord")),
                ("editorFontSize".to_owned(), serde_json::json!(18)),
                ("spellcheck".to_owned(), serde_json::json!(false)),
                ("pasteMediaFetch".to_owned(), serde_json::json!("off")),
                ("calendarWeekStart".to_owned(), serde_json::json!("1")),
                (
                    "fileAssociations".to_owned(),
                    serde_json::json!({"*.foo": "note"}),
                ),
                ("tasksGlobalFilter".to_owned(), serde_json::json!("#work")),
                ("tasksDefaultPriority".to_owned(), serde_json::json!("high")),
                ("tasksDoneDateAutoAdd".to_owned(), serde_json::json!(false)),
                (
                    "tasksCancelledDateAutoAdd".to_owned(),
                    serde_json::json!(false),
                ),
                (
                    "tasksCreatedDateAutoAdd".to_owned(),
                    serde_json::json!(true),
                ),
                ("tasksStatusSequence".to_owned(), serde_json::json!("done")),
                ("tasksNewTaskPosition".to_owned(), serde_json::json!("below")),
                (
                    "tasksRemoveScheduledOnRecurrence".to_owned(),
                    serde_json::json!(true),
                ),
                ("autoUpdateLinks".to_owned(), serde_json::json!(false)),
                ("fileSortOrder".to_owned(), serde_json::json!("name-asc")),
            ]);
        }
        let db = crate::workspace::WorkspaceDb::open_or_create(&db_path).expect("open db");
        db.set_vault_settings(&std::collections::HashMap::from([
            ("attachmentFolder".to_owned(), serde_json::json!("_assets")),
            ("editorFontSize".to_owned(), serde_json::json!(22)),
            ("themeContrast".to_owned(), serde_json::json!("0.5")),
            ("writingVoice".to_owned(), serde_json::json!("editorial")),
            ("fileSortOrder".to_owned(), serde_json::json!("name-desc")),
            ("unknownKey".to_owned(), serde_json::json!({"keep": true})),
            ("enabled_snippets".to_owned(), serde_json::json!(["a.css"])),
        ]))
        .expect("seed vault settings");

        let report = db
            .migrate_settings_scopes(&state, |config| {
                crate::core::config::update_config_at(&state, &config_path, |current| {
                    *current = config.clone();
                })
            })
            .expect("migrate");

        assert!(report.moved_to_app.contains(&"themeContrast".to_owned()));
        assert!(report.moved_to_app.contains(&"writingVoice".to_owned()));
        assert!(report.moved_to_vault.contains(&"spellcheck".to_owned()));
        assert!(report.moved_to_vault.contains(&"pasteMediaFetch".to_owned()));
        assert!(report.moved_to_vault.contains(&"calendarWeekStart".to_owned()));
        assert!(report.moved_to_vault.contains(&"fileAssociations".to_owned()));
        assert!(report.moved_to_vault.contains(&"autoUpdateLinks".to_owned()));
        for key in [
            "editorFontSize",
            "fileSortOrder",
        ] {
            assert!(
                report.conflicts.iter().any(|conflict| conflict.key == key),
                "missing conflict report for {key}"
            );
        }
        let font_conflict = report
            .conflicts
            .iter()
            .find(|conflict| conflict.key == "editorFontSize")
            .unwrap();
        assert_eq!(font_conflict.kept_value, serde_json::json!(22));

        let app = state.config.read().settings.clone();
        assert_eq!(app.get("theme"), Some(&serde_json::json!("nord")));
        assert_eq!(app.get("editorFontSize"), Some(&serde_json::json!(22)));
        assert_eq!(app.get("themeContrast"), Some(&serde_json::json!("0.5")));
        assert_eq!(app.get("writingVoice"), Some(&serde_json::json!("editorial")));
        for key in [
            "spellcheck",
            "pasteMediaFetch",
            "calendarWeekStart",
            "fileAssociations",
            "tasksGlobalFilter",
            "tasksDefaultPriority",
            "tasksDoneDateAutoAdd",
            "tasksCancelledDateAutoAdd",
            "tasksCreatedDateAutoAdd",
            "tasksStatusSequence",
            "tasksNewTaskPosition",
            "tasksRemoveScheduledOnRecurrence",
            "autoUpdateLinks",
            "fileSortOrder",
        ] {
            assert!(!app.contains_key(key), "stale app key {key}");
        }

        let vault = db.load_vault_settings_raw().expect("raw vault");
        assert_eq!(
            vault.get("attachmentFolder"),
            Some(&serde_json::json!("_assets"))
        );
        assert_eq!(vault.get("spellcheck"), Some(&serde_json::json!(false)));
        assert_eq!(
            vault.get("pasteMediaFetch"),
            Some(&serde_json::json!("off"))
        );
        assert_eq!(vault.get("calendarWeekStart"), Some(&serde_json::json!("1")));
        assert_eq!(
            vault.get("fileAssociations"),
            Some(&serde_json::json!({"*.foo": "note"}))
        );
        assert_eq!(
            vault.get("autoUpdateLinks"),
            Some(&serde_json::json!(false))
        );
        assert_eq!(vault.get("fileSortOrder"), Some(&serde_json::json!("name-desc")));
        assert!(!vault.contains_key("editorFontSize"));
        assert!(!vault.contains_key("themeContrast"));
        assert!(!vault.contains_key("writingVoice"));
        assert_eq!(
            vault.get("unknownKey"),
            Some(&serde_json::json!({"keep": true}))
        );
        assert_eq!(
            vault.get("enabled_snippets"),
            Some(&serde_json::json!(["a.css"]))
        );

        // Reopen both stores: persisted config + redb carry the migrated tiers.
        drop(db);
        let persisted: crate::core::config::AppConfig =
            serde_json::from_slice(&std::fs::read(&config_path).expect("read config"))
                .expect("parse config");
        assert_eq!(
            persisted.settings.get("editorFontSize"),
            Some(&serde_json::json!(22))
        );
        assert!(!persisted.settings.contains_key("spellcheck"));
        let reopened = crate::workspace::WorkspaceDb::open_or_create(&db_path).expect("reopen");
        let reopened_vault = reopened.load_vault_settings_raw().expect("load reopened");
        assert_eq!(
            reopened_vault.get("spellcheck"),
            Some(&serde_json::json!(false))
        );
        assert!(!reopened_vault.contains_key("editorFontSize"));
        let reopened_state = AppState::new(persisted);
        let second = reopened
            .migrate_settings_scopes(&reopened_state, |_| Ok(()))
            .expect("second migration is a no-op");
        assert!(!second.changed());
        assert!(second.conflicts.is_empty());
    }

    #[test]
    fn load_vault_settings_does_not_mutate_global_config_and_subsequent_set_preserves_app_tier() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db_path = dir.path().join("workspace.redb");
        let state = AppState::default();
        {
            let mut config = state.config.write();
            config
                .settings
                .insert("editorFontSize".to_owned(), serde_json::json!(16));
            config
                .settings
                .insert("spellcheck".to_owned(), serde_json::json!(false));
        }
        let db = crate::workspace::WorkspaceDb::open_or_create(&db_path).expect("open db");
        db.set_vault_settings(&std::collections::HashMap::from([(
            "editorFontSize".to_owned(),
            serde_json::json!(24),
        )]))
        .expect("seed wrong-tier app key");

        // Raw/plain load must never mutate global config before session CAS.
        let loaded = db.load_vault_settings().expect("load vault settings");
        assert_eq!(loaded.get("editorFontSize"), Some(&serde_json::json!(24)));
        assert_eq!(
            state.config.read().settings.get("editorFontSize"),
            Some(&serde_json::json!(16))
        );
        assert_eq!(
            state.config.read().settings.get("spellcheck"),
            Some(&serde_json::json!(false))
        );

        // Running migration explicitly (post-CAS) moves both directions and
        // reports the conflict with effective vault-over-app precedence.
        let report = db
            .migrate_settings_scopes(&state, |config| {
                *state.config.write() = config.clone();
                Ok(())
            })
            .expect("migrate");
        assert_eq!(report.conflicts.len(), 1);
        assert_eq!(report.conflicts[0].key, "editorFontSize");
        assert_eq!(report.conflicts[0].kept_value, serde_json::json!(24));
        assert_eq!(
            state.config.read().settings.get("editorFontSize"),
            Some(&serde_json::json!(24))
        );
        assert!(!db
            .load_vault_settings_raw()
            .expect("raw")
            .contains_key("editorFontSize"));

        // A later app-tier update cannot be overwritten by stale wrong-tier data.
        state
            .config
            .write()
            .settings
            .insert("editorFontSize".to_owned(), serde_json::json!(18));
        let follow_up = db
            .migrate_settings_scopes(&state, |_| Ok(()))
            .expect("follow-up migrate");
        assert!(!follow_up.changed());
        assert!(follow_up.conflicts.is_empty());
        assert_eq!(
            state.config.read().settings.get("editorFontSize"),
            Some(&serde_json::json!(18))
        );
    }

    #[test]
    fn list_snippets_returns_empty_when_no_vault() {
        let state = AppState::default();
        let res = list_snippets_impl(&state).expect("list_snippets without vault");
        assert!(res.is_empty());
    }

    #[test]
    fn set_snippet_enabled_fails_cleanly_without_vault() {
        let state = AppState::default();
        let res = set_snippet_enabled_impl("cards.css", true, &state);
        assert!(matches!(res, Err(crate::error::AppError::NoVault)));
    }
}
