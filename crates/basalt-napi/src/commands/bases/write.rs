use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};
use serde::{Deserialize, Serialize};

use super::resolve_base_path;
use crate::commands::common::{
    atomic_write_file, canonical_vault_path, index_upsert, register_self_writes,
    relative_vault_path, resolve_vault_path, rollback_self_write, rollback_self_writes,
};
use crate::core::write_choke::WriteState;

#[derive(Debug, Serialize, ts_rs::TS)]
pub struct SaveBaseResult {
    pub path: String,
    pub saved: bool,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RunBaseWindowArgs {
    pub path: String,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub view: Option<String>,
    pub offset: usize,
    pub count: usize,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub search: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PatchBaseAndQueryArgs {
    pub path: String,
    pub patch: basalt_bases::BaseConfigPatch,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub count: Option<usize>,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub search: Option<String>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct PatchBaseAndQueryResult {
    pub saved: SaveBaseResult,
    #[ts(optional = nullable)]
    pub result: Option<basalt_bases::BaseResult>,
}

#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NotePropertyMutation {
    pub path: String,
    /// Row identity (`path#line` for task rows); defaults to `path`.
    #[ts(optional = nullable)]
    #[serde(default)]
    pub row_id: Option<String>,
    /// Task-row stale guard: description the target line must still hold.
    #[ts(optional = nullable)]
    #[serde(default)]
    pub expected_line: Option<String>,
    pub property: String,
    pub op: basalt_bases::PropertyMutationOp,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MutateBasePropertiesArgs {
    pub mutations: Vec<NotePropertyMutation>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct BodyTagsReadOnlyNote {
    pub path: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct MutateBasePropertiesResult {
    pub applied: usize,
    pub undo_entries: Vec<basalt_bases::PropertyUndoPayload>,
    pub body_tags_read_only: Vec<BodyTagsReadOnlyNote>,
}

struct PreparedNoteWrite {
    rel_path: String,
    abs_path: PathBuf,
    original: String,
    updated: String,
}

/// Atomically mutate frontmatter properties across one or many markdown notes
/// through the canonical span mutator and ADR-063 write choke point.
pub fn mutate_base_properties(
    mutations: Vec<NotePropertyMutation>,
    state: &AppState,
) -> AppResult<MutateBasePropertiesResult> {
    if mutations.is_empty() {
        return Ok(MutateBasePropertiesResult {
            applied: 0,
            undo_entries: Vec::new(),
            body_tags_read_only: Vec::new(),
        });
    }

    let vault_root = canonical_vault_path(state)?;
    let mut note_buffers: HashMap<String, (PathBuf, String, String)> = HashMap::new();
    let mut undo_entries: Vec<basalt_bases::PropertyUndoPayload> =
        Vec::with_capacity(mutations.len());
    let mut body_tags_map: BTreeMap<String, Vec<String>> = BTreeMap::new();

    for mutation in mutations {
        let row_id = mutation
            .row_id
            .clone()
            .unwrap_or_else(|| mutation.path.clone());
        let file_path = basalt_bases::parse_row_id(&row_id).0;
        if file_path != mutation.path {
            return Err(AppError::Validation(format!(
                "row id '{row_id}' does not belong to '{}'",
                mutation.path
            )));
        }
        if basalt_bases::parse_row_id(&row_id).1.is_some() && mutation.expected_line.is_none() {
            return Err(AppError::Validation(format!(
                "task row mutation for '{row_id}' requires an expected_line guard"
            )));
        }
        let abs = resolve_vault_path(&file_path, state)?;
        if abs.extension().and_then(|e| e.to_str()) != Some("md") {
            return Err(AppError::Validation(format!(
                "only markdown notes can have frontmatter properties mutated: {}",
                mutation.path
            )));
        }
        let rel = relative_vault_path(&abs, &vault_root)?;
        if !note_buffers.contains_key(&rel) {
            let original = std::fs::read_to_string(&abs)
                .map_err(|e| AppError::Io(format!("failed to read '{rel}': {e}")))?;
            note_buffers.insert(rel.clone(), (abs, original.clone(), original));
        }

        let (_, _, current) = note_buffers
            .get_mut(&rel)
            .expect("inserted buffer just above");
        let edit = basalt_bases::mutate_row_property_guarded(
            current,
            &row_id,
            &mutation.property,
            &mutation.op,
            mutation.expected_line.as_deref(),
        )
        .map_err(|e| AppError::Validation(e.to_string()))?;

        if !edit.read_only_body_tags.is_empty() {
            body_tags_map.insert(rel.clone(), edit.read_only_body_tags);
        }
        if edit.changed {
            *current = edit.content;
            undo_entries.push(basalt_bases::PropertyUndoPayload {
                path: rel,
                row_id: mutation
                    .row_id
                    .clone()
                    .filter(|id| basalt_bases::parse_row_id(id).1.is_some()),
                expected_line: edit.line_description.clone(),
                key: edit.key,
                previous_value: edit.previous_value,
                new_value: edit.new_value,
            });
        }
    }

    let writes: Vec<PreparedNoteWrite> = note_buffers
        .into_iter()
        .filter_map(|(rel_path, (abs_path, original, updated))| {
            (original != updated).then_some(PreparedNoteWrite {
                rel_path,
                abs_path,
                original,
                updated,
            })
        })
        .collect();

    if writes.is_empty() {
        return Ok(MutateBasePropertiesResult {
            applied: 0,
            undo_entries,
            body_tags_read_only: body_tags_map
                .into_iter()
                .map(|(path, tags)| BodyTagsReadOnlyNote { path, tags })
                .collect(),
        });
    }

    let abs_paths: Vec<PathBuf> = writes.iter().map(|w| w.abs_path.clone()).collect();
    register_self_writes(state, &abs_paths);

    let mut written_indices: Vec<usize> = Vec::with_capacity(writes.len());
    for (idx, w) in writes.iter().enumerate() {
        if let Err(err) = atomic_write_file(&w.abs_path, &w.updated) {
            for prev_idx in written_indices {
                let prev = &writes[prev_idx];
                if let Err(rollback_err) = atomic_write_file(&prev.abs_path, &prev.original) {
                    eprintln!(
                        "[bases] failed to roll back '{}': {rollback_err}",
                        prev.rel_path
                    );
                }
            }
            rollback_self_writes(state, &abs_paths);
            return Err(AppError::Io(format!(
                "failed to write '{}': {err}",
                w.rel_path
            )));
        }
        written_indices.push(idx);
    }

    let session = state.session()?;
    let write_state = WriteState::from_session(&session);
    let mut updated_meta: Vec<(String, PathBuf, basalt_types::FileMetadata)> =
        Vec::with_capacity(writes.len());
    {
        let mut vault = session.vault.write();
        for w in &writes {
            vault.add_note(&w.rel_path, &w.updated);
            if let Some(meta) = vault.metadata(&w.rel_path) {
                updated_meta.push((w.rel_path.clone(), w.abs_path.clone(), meta.clone()));
            }
        }
    }
    for (rel_path, abs_path, meta) in &updated_meta {
        write_state.sync_note_to_db(rel_path, abs_path, meta);
    }
    for w in &writes {
        index_upsert(state, &w.rel_path, &w.updated);
        if let Err(error) = crate::commands::recovery::capture_recovery_version(
            state,
            &w.rel_path,
            &w.updated,
            crate::commands::recovery::REASON_EDITED,
        ) {
            eprintln!("[recovery] failed to capture {}: {error}", w.rel_path);
        }
    }

    Ok(MutateBasePropertiesResult {
        applied: writes.len(),
        undo_entries,
        body_tags_read_only: body_tags_map
            .into_iter()
            .map(|(path, tags)| BodyTagsReadOnlyNote { path, tags })
            .collect(),
    })
}

/// Validate a `.base` document, then write the **raw source** unchanged.
///
/// Parsing is validation only: the serializer is deliberately not used, so
/// unknown keys, key order, quoting, and comments round-trip byte-for-byte.
/// The write follows the ADR-063 choke point: self-write marker, atomic disk
/// write with rollback on failure, then asset-index refresh. No search-index
/// write: `.base` files are not searchable.
pub fn save_base(path: String, content: String, state: &AppState) -> AppResult<SaveBaseResult> {
    basalt_bases::BaseConfig::parse(&content)
        .map_err(|error| AppError::Validation(error.to_string()))?;

    let abs = resolve_base_path(&path, &state)?;
    let vault_root = canonical_vault_path(&state)?;
    let relative_path = relative_vault_path(&abs, &vault_root)?;

    register_self_writes(&state, std::slice::from_ref(&abs));
    if let Err(error) = atomic_write_file(&abs, &content) {
        rollback_self_write(&state, &abs);
        return Err(AppError::Io(format!("failed to write base file: {error}")));
    }

    if let Some(info) = basalt_vault::build_asset_info(&abs, &vault_root) {
        let session = state.session()?;
        session.vault.write().upsert_asset(info);
    }

    if let Err(error) = crate::commands::recovery::capture_recovery_version(
        state,
        &relative_path,
        &content,
        crate::commands::recovery::REASON_EDITED,
    ) {
        eprintln!("[recovery] failed to capture {relative_path}: {error}");
    }

    Ok(SaveBaseResult {
        path: relative_path,
        saved: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;

    #[test]
    fn save_base_captures_recovery_version() {
        let (root, state) = temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        let yaml = "views:\n  - name: Grid\n    type: table\n";
        std::fs::write(root.join("tasks.base"), yaml).unwrap();

        save_base("tasks.base".to_string(), yaml.to_string(), &state).unwrap();

        let db = state.current_workspace_db().unwrap();
        let versions = db.list_recovery_versions("tasks.base").unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(
            db.get_recovery_version("tasks.base", versions[0].timestamp)
                .unwrap()
                .as_deref(),
            Some(yaml)
        );
    }
}
