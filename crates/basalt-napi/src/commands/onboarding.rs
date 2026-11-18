use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::host::State;
use basalt_onboarding::{
    files::{insert_file, FileError, MAX_FILE_BYTES, OBSIDIAN_FILES},
    plan_import, EntryStatus, ObsidianFiles, Plan, PlanCounts, PlanEntry, SettingScope,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::workspace::WorkspaceDb;

const RECORD_KEY: &str = "obsidian_import";

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ObsidianImportStatus {
    Pending {
        generation: u64,
        vault_path: String,
        plan: Plan,
    },
    Applied {
        generation: u64,
        applied_at: u64,
        keys: usize,
    },
    Dismissed,
    NothingToImport,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppliedReport {
    pub applied: HashMap<String, Value>,
    pub counts: PlanCounts,
}

#[derive(Debug, Clone, Serialize)]
pub struct RevertReport {
    pub removed: Vec<String>,
    pub preserved: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct ImportRecord {
    dismissed: bool,
    applied_at: Option<u64>,
    applied_keys: Vec<AppliedKey>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct AppliedKey {
    key: String,
    scope: SettingScope,
    value: Value,
}

pub async fn plan_obsidian_import(
    state: State<'_, AppState>,
    force: bool,
) -> AppResult<ObsidianImportStatus> {
    let fonts = crate::commands::fonts::get_system_fonts()
        .await
        .unwrap_or_else(|error| {
            eprintln!("[onboarding] system-font lookup failed: {error}");
            Vec::new()
        });
    plan_obsidian_import_impl(state.inner(), force, &fonts)
}

pub async fn apply_obsidian_import(
    state: State<'_, AppState>,
    app: crate::host::AppHandle,
    expected_generation: u64,
    force: bool,
) -> AppResult<AppliedReport> {
    let session = session_for_generation(state.inner(), expected_generation)?;
    let fonts = crate::commands::fonts::get_system_fonts()
        .await
        .unwrap_or_default();
    let status = plan_obsidian_import_impl(state.inner(), force, &fonts)?;
    let ObsidianImportStatus::Pending {
        generation, plan, ..
    } = status
    else {
        return Err(AppError::Validation(
            "no pending Obsidian settings to apply".into(),
        ));
    };
    ensure_generation(state.inner(), generation)?;
    let db = session
        .current_workspace_db()
        .ok_or_else(|| AppError::Workspace("workspace database is unavailable".into()))?;
    apply_plan_impl(state.inner(), &db, &plan, |config| {
        crate::config::save_config_checked(&app, config)
    })
}

pub fn revert_obsidian_import(
    state: State<'_, AppState>,
    app: crate::host::AppHandle,
    expected_generation: u64,
) -> AppResult<RevertReport> {
    let session = session_for_generation(state.inner(), expected_generation)?;
    let db = session
        .current_workspace_db()
        .ok_or_else(|| AppError::Workspace("workspace database is unavailable".into()))?;
    revert_import_impl(state.inner(), &db, |config| {
        crate::config::save_config_checked(&app, config)
    })
}

pub fn dismiss_obsidian_import(
    state: State<'_, AppState>,
    expected_generation: u64,
) -> AppResult<()> {
    let session = session_for_generation(state.inner(), expected_generation)?;
    let db = session
        .current_workspace_db()
        .ok_or_else(|| AppError::Workspace("workspace database is unavailable".into()))?;
    let mut record = load_record(&db)?;
    record.dismissed = true;
    save_record(&db, &record)
}

fn plan_obsidian_import_impl(
    state: &AppState,
    force: bool,
    fonts: &[String],
) -> AppResult<ObsidianImportStatus> {
    let Ok(session) = state.session() else {
        return Ok(ObsidianImportStatus::NothingToImport);
    };
    let generation = state.current_generation();
    if session.token.is_stale() {
        return Ok(ObsidianImportStatus::NothingToImport);
    }
    let vault_path = session.path.clone();
    let Some(db) = session.current_workspace_db() else {
        return Ok(ObsidianImportStatus::NothingToImport);
    };
    let files = read_obsidian_files(&vault_path)?;
    if files.files.is_empty() {
        return Ok(ObsidianImportStatus::NothingToImport);
    }
    let record = load_record(&db)?;
    if !force {
        if record.dismissed {
            ensure_generation(state, generation)?;
            return Ok(ObsidianImportStatus::Dismissed);
        }
        if let Some(applied_at) = record.applied_at {
            ensure_generation(state, generation)?;
            return Ok(ObsidianImportStatus::Applied {
                generation,
                applied_at,
                keys: record.applied_keys.len(),
            });
        }
    }
    let app_settings = state.config.read().settings.clone();
    let vault_settings = db
        .load_vault_settings()
        .map_err(|error| AppError::Workspace(error.to_string()))?;
    let plan = plan_import(&files, &app_settings, &vault_settings, fonts);
    ensure_generation(state, generation)?;
    if plan.ready_count() == 0 {
        return Ok(ObsidianImportStatus::NothingToImport);
    }
    state.load_vault_settings_cache(vault_settings);
    Ok(ObsidianImportStatus::Pending {
        generation,
        vault_path: vault_path.to_string_lossy().into_owned(),
        plan,
    })
}

fn read_obsidian_files(vault_root: &Path) -> AppResult<ObsidianFiles> {
    let vault_root =
        basalt_types::path_utils::canonicalize(vault_root).map_err(AppError::InvalidVaultPath)?;
    let obsidian_dir = vault_root.join(".obsidian");
    if obsidian_dir.exists() {
        super::common::ensure_inside_vault(&obsidian_dir, &vault_root)?;
        if !obsidian_dir.is_dir() {
            return Ok(ObsidianFiles::default());
        }
    } else {
        return Ok(ObsidianFiles::default());
    }

    let mut files = ObsidianFiles::default();
    for name in OBSIDIAN_FILES {
        let candidate = obsidian_dir.join(name);
        let metadata = match std::fs::symlink_metadata(&candidate) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => {
                files.unreadable.push(name.to_string());
                continue;
            }
        };
        super::common::ensure_inside_vault(&candidate, &vault_root)?;
        if !metadata.file_type().is_file() && !metadata.file_type().is_symlink() {
            continue;
        }
        let canonical = basalt_types::path_utils::canonicalize(&candidate)
            .map_err(AppError::InvalidVaultPath)?;
        super::common::ensure_inside_vault(&canonical, &vault_root)?;
        let file = match std::fs::File::open(&canonical) {
            Ok(file) => file,
            Err(_) => {
                files.unreadable.push(name.to_string());
                continue;
            }
        };
        let mut bytes = Vec::with_capacity(MAX_FILE_BYTES.min(metadata.len() as usize));
        match file
            .take((MAX_FILE_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
        {
            Ok(_) => {}
            Err(_) => {
                files.unreadable.push(name.to_string());
                continue;
            }
        }
        match insert_file(&mut files, name, bytes) {
            Ok(()) => {}
            Err(FileError::TooLarge(_)) => {
                files.unreadable.push(name.to_string());
            }
        }
    }
    Ok(files)
}

fn apply_plan_impl(
    state: &AppState,
    db: &WorkspaceDb,
    plan: &Plan,
    mut save_config: impl FnMut(&crate::config::AppConfig) -> Result<(), String>,
) -> AppResult<AppliedReport> {
    let ready: Vec<&PlanEntry> = plan
        .entries
        .iter()
        .filter(|entry| entry.status == EntryStatus::Ready)
        .collect();
    if ready.is_empty() {
        return Ok(AppliedReport {
            applied: HashMap::new(),
            counts: plan.counts.clone(),
        });
    }

    let mut record = load_record_optional(db)?.unwrap_or_default();
    let mut app_values = HashMap::new();
    let mut vault_values = HashMap::new();
    for entry in ready {
        let Some(value) = &entry.value else { continue };
        match entry.scope {
            SettingScope::App => {
                app_values.insert(entry.key.clone(), value.clone());
            }
            SettingScope::Vault => {
                vault_values.insert(entry.key.clone(), value.clone());
            }
        }
        let applied = AppliedKey {
            key: entry.key.clone(),
            scope: entry.scope,
            value: value.clone(),
        };
        if !record.applied_keys.contains(&applied) {
            record.applied_keys.push(applied);
        }
    }
    record.dismissed = false;
    record.applied_at = Some(unix_now());

    let previous_config = state.config.read().clone();
    let mut next_config = previous_config.clone();
    next_config.settings.extend(app_values.clone());
    if !app_values.is_empty() {
        if let Err(error) = save_config(&next_config) {
            return Err(AppError::Io(format!(
                "failed to persist imported app settings: {error}"
            )));
        }
    }
    if !vault_values.is_empty() {
        if let Err(error) = db.set_vault_settings(&vault_values) {
            if !app_values.is_empty() {
                if let Err(rollback) = save_config(&previous_config) {
                    return Err(AppError::Io(format!(
                        "vault settings write failed ({error}); app settings rollback failed ({rollback})"
                    )));
                }
            }
            return Err(AppError::Workspace(error.to_string()));
        }
    }
    if !app_values.is_empty() {
        *state.config.write() = next_config;
    }
    for (key, value) in &vault_values {
        state.sync_vault_settings_cache(key.clone(), value.clone());
    }
    save_record(db, &record)?;
    let applied = app_values.into_iter().chain(vault_values).collect();
    Ok(AppliedReport {
        applied,
        counts: plan.counts.clone(),
    })
}

fn revert_import_impl(
    state: &AppState,
    db: &WorkspaceDb,
    mut save_config: impl FnMut(&crate::config::AppConfig) -> Result<(), String>,
) -> AppResult<RevertReport> {
    let previous_record = load_record_optional(db)?;
    let Some(mut record) = previous_record.clone() else {
        return Ok(RevertReport {
            removed: Vec::new(),
            preserved: Vec::new(),
        });
    };
    let previous_config = state.config.read().clone();
    let mut next_config = previous_config.clone();
    let current_vault_settings = db
        .load_vault_settings()
        .map_err(|error| AppError::Workspace(error.to_string()))?;
    let mut vault_remove = Vec::new();
    let mut removed = Vec::new();
    let mut preserved = Vec::new();
    for applied in &record.applied_keys {
        let current = match applied.scope {
            SettingScope::App => next_config.settings.get(&applied.key),
            SettingScope::Vault => current_vault_settings.get(&applied.key),
        };
        if current == Some(&applied.value) {
            match applied.scope {
                SettingScope::App => {
                    next_config.settings.remove(&applied.key);
                }
                SettingScope::Vault => vault_remove.push(applied.key.clone()),
            }
            removed.push(applied.key.clone());
        } else {
            preserved.push(applied.key.clone());
        }
    }

    if next_config.settings != previous_config.settings {
        save_config(&next_config)
            .map_err(|error| AppError::Io(format!("failed to persist import revert: {error}")))?;
    }
    if !vault_remove.is_empty() {
        if let Err(error) = db.remove_vault_settings(&vault_remove) {
            if next_config.settings != previous_config.settings {
                let _ = save_config(&previous_config);
            }
            return Err(AppError::Workspace(error.to_string()));
        }
    }
    if next_config.settings != previous_config.settings {
        *state.config.write() = next_config;
    }
    let mut remaining = current_vault_settings;
    for key in &vault_remove {
        remaining.remove(key);
    }
    state.load_vault_settings_cache(remaining);
    record.applied_at = None;
    record.applied_keys.clear();
    save_record(db, &record)?;
    Ok(RevertReport { removed, preserved })
}

fn session_for_generation(
    state: &AppState,
    expected: u64,
) -> AppResult<std::sync::Arc<crate::core::session::VaultSession>> {
    let session = state.session()?;
    if state.current_generation() != expected || session.token.is_stale() {
        return Err(AppError::Validation(
            "vault changed; reload the import plan".into(),
        ));
    }
    Ok(session)
}

fn ensure_generation(state: &AppState, expected: u64) -> AppResult<()> {
    if state.current_generation() == expected {
        Ok(())
    } else {
        Err(AppError::Validation(
            "vault changed; reload the import plan".into(),
        ))
    }
}

fn load_record(db: &WorkspaceDb) -> AppResult<ImportRecord> {
    Ok(load_record_optional(db)?.unwrap_or_default())
}

fn load_record_optional(db: &WorkspaceDb) -> AppResult<Option<ImportRecord>> {
    let value = db
        .load_onboarding_state(RECORD_KEY)
        .map_err(|error| AppError::Workspace(error.to_string()))?;
    value
        .map(serde_json::from_value)
        .transpose()
        .map_err(|error| AppError::Workspace(format!("invalid onboarding record: {error}")))
}

fn save_record(db: &WorkspaceDb, record: &ImportRecord) -> AppResult<()> {
    let value =
        serde_json::to_value(record).map_err(|error| AppError::Workspace(error.to_string()))?;
    db.save_onboarding_state(RECORD_KEY, &value)
        .map_err(|error| AppError::Workspace(error.to_string()))
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tempfile::tempdir;

    fn make_db() -> (tempfile::TempDir, WorkspaceDb) {
        let directory = tempdir().expect("temp directory");
        let db = WorkspaceDb::open_or_create(&directory.path().join("workspace.redb"))
            .expect("workspace database");
        (directory, db)
    }

    fn ready_plan() -> Plan {
        Plan {
            entries: vec![PlanEntry {
                source: "app.json".into(),
                key: "templateFolder".into(),
                value: Some(serde_json::json!("Snippets")),
                scope: SettingScope::Vault,
                status: EntryStatus::Ready,
                reason: None,
            }],
            counts: PlanCounts {
                app_settings: 0,
                vault_settings: 1,
                conflicts: 0,
                skipped: 0,
            },
        }
    }

    fn state_for(db: &WorkspaceDb, path: &Path) -> AppState {
        let state = AppState::default();
        let session = Arc::new(crate::core::session::VaultSession::new(
            path.to_path_buf(),
            state.generation_token(),
        ));
        *session.workspace_db.write() = Some(db.clone());
        *state.session.write() = Some(session);
        state
    }

    #[test]
    fn applies_vault_values_and_revert_removes_only_unchanged_imported_values() {
        let (directory, db) = make_db();
        let state = state_for(&db, directory.path());
        let report = apply_plan_impl(&state, &db, &ready_plan(), |_| Ok(())).expect("apply");
        assert_eq!(
            report.applied.get("templateFolder"),
            Some(&serde_json::json!("Snippets"))
        );
        assert_eq!(
            db.load_vault_settings().unwrap().get("templateFolder"),
            Some(&serde_json::json!("Snippets"))
        );

        db.set_vault_setting("templateFolder", &serde_json::json!("My templates"))
            .unwrap();
        let revert = revert_import_impl(&state, &db, |_| Ok(())).expect("revert");
        assert!(revert.removed.is_empty());
        assert_eq!(revert.preserved, vec!["templateFolder"]);
        assert_eq!(
            db.load_vault_settings().unwrap().get("templateFolder"),
            Some(&serde_json::json!("My templates"))
        );
    }
    #[test]
    fn failed_write_leaves_no_applied_record() {
        let (directory, db) = make_db();
        let state = state_for(&db, directory.path());
        let app_plan = Plan {
            entries: vec![PlanEntry {
                source: "appearance.json".into(),
                key: "accentColor".into(),
                value: Some(serde_json::json!("#ff0000")),
                scope: SettingScope::App,
                status: EntryStatus::Ready,
                reason: None,
            }],
            counts: PlanCounts {
                app_settings: 1,
                vault_settings: 0,
                conflicts: 0,
                skipped: 0,
            },
        };
        let result = apply_plan_impl(&state, &db, &app_plan, |_| Err("disk full".to_string()));
        assert!(result.is_err());
        assert!(load_record_optional(&db).expect("record read").is_none());
    }

    #[test]
    fn revert_preserves_pre_apply_dismissed_state() {
        let (directory, db) = make_db();
        let state = state_for(&db, directory.path());
        apply_plan_impl(&state, &db, &ready_plan(), |_| Ok(())).expect("apply");
        let revert = revert_import_impl(&state, &db, |_| Ok(())).expect("revert");
        assert_eq!(revert.removed, vec!["templateFolder"]);
        let record = load_record_optional(&db)
            .expect("record read")
            .expect("record");
        assert!(!record.dismissed);
        assert!(record.applied_at.is_none());
    }

    #[test]
    fn read_import_files_refuses_symlinked_obsidian_directory_outside_vault() {
        let directory = tempdir().expect("temp directory");
        let outside = tempdir().expect("outside directory");
        std::fs::create_dir_all(outside.path().join(".obsidian")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            outside.path().join(".obsidian"),
            directory.path().join(".obsidian"),
        )
        .unwrap();
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(
            outside.path().join(".obsidian"),
            directory.path().join(".obsidian"),
        )
        .unwrap();
        assert!(read_obsidian_files(directory.path()).is_err());
    }
}
