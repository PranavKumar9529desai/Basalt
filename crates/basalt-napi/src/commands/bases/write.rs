use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};
use serde::{Deserialize, Serialize};

use super::resolve_base_path;
use crate::commands::args::{deserialize_some, ExpectedRev};
use crate::commands::common::{
    atomic_write_file, canonical_vault_path, index_upsert, register_self_writes,
    relative_vault_path, resolve_vault_path, rollback_self_writes,
};
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{CommitRequest, IndexPolicy};

#[derive(Debug, Serialize, ts_rs::TS)]
pub struct SaveBaseResult {
    pub path: String,
    pub saved: bool,
    /// MD5 of the written bytes: the revision a chained patch expects next.
    pub rev: String,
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
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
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
    /// Optional write-surface replay hint (undo/redo of inline edits).
    #[ts(optional = nullable)]
    #[serde(default)]
    pub target: Option<basalt_bases::PropertyTarget>,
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

/// Machine-readable refusal code for a skipped mutation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum PropertyMutationSkipCode {
    StaleRow,
    ReadOnlyProperty,
    InvalidValue,
    InvalidFrontmatter,
    EmptyProperty,
    NotMarkdown,
}

impl PropertyMutationSkipCode {
    #[must_use]
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::StaleRow => "staleRow",
            Self::ReadOnlyProperty => "readOnlyProperty",
            Self::InvalidValue => "invalidValue",
            Self::InvalidFrontmatter => "invalidFrontmatter",
            Self::EmptyProperty => "emptyProperty",
            Self::NotMarkdown => "notMarkdown",
        }
    }
}

impl From<&basalt_bases::MutatorError> for PropertyMutationSkipCode {
    fn from(error: &basalt_bases::MutatorError) -> Self {
        match error {
            basalt_bases::MutatorError::StaleRow(_) => Self::StaleRow,
            basalt_bases::MutatorError::ReadOnlyProperty(_) => Self::ReadOnlyProperty,
            basalt_bases::MutatorError::InvalidValue(_) => Self::InvalidValue,
            basalt_bases::MutatorError::InvalidFrontmatter(_) => Self::InvalidFrontmatter,
            basalt_bases::MutatorError::EmptyProperty => Self::EmptyProperty,
        }
    }
}

/// One refused mutation: the row it targeted, the property it named, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct PropertyMutationSkip {
    pub path: String,
    pub row_id: String,
    pub property: String,
    pub code: PropertyMutationSkipCode,
    pub message: String,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct MutateBasePropertiesResult {
    pub applied: usize,
    pub undo_entries: Vec<basalt_bases::PropertyUndoPayload>,
    pub body_tags_read_only: Vec<BodyTagsReadOnlyNote>,
    pub skipped: Vec<PropertyMutationSkip>,
}

struct PreparedNoteWrite {
    rel_path: String,
    abs_path: PathBuf,
    original: String,
    updated: String,
}

/// Mutate frontmatter properties across one or many markdown notes through
/// the canonical span mutator and ADR-063 write choke point. A mutation the
/// mutator refuses (stale row, read-only property, invalid value or
/// frontmatter) is collected as a typed skip in request order and the rest
/// of the batch still applies; the write phase stays all-or-nothing.
pub fn mutate_base_properties(
    mutations: Vec<NotePropertyMutation>,
    state: &AppState,
) -> AppResult<MutateBasePropertiesResult> {
    if mutations.is_empty() {
        return Ok(MutateBasePropertiesResult {
            applied: 0,
            undo_entries: Vec::new(),
            body_tags_read_only: Vec::new(),
            skipped: Vec::new(),
        });
    }

    let total_mutations = mutations.len();
    let vault_root = canonical_vault_path(state)?;
    let mut note_buffers: HashMap<String, (PathBuf, String, String)> = HashMap::new();
    let mut buffer_order: Vec<String> = Vec::new();
    let mut undo_entries: Vec<basalt_bases::PropertyUndoPayload> =
        Vec::with_capacity(mutations.len());
    let mut skipped: Vec<PropertyMutationSkip> = Vec::new();
    let mut body_tags_map: BTreeMap<String, Vec<String>> = BTreeMap::new();
    // Same-batch task-line edits update the buffered row's description while
    // preserving its line number; let later mutations for that row reuse the
    // guard they planned against before this batch started.
    let mut task_row_guards: HashMap<(String, String), (String, String)> = HashMap::new();

    for mutation in mutations {
        let row_id = mutation
            .row_id
            .clone()
            .unwrap_or_else(|| mutation.path.clone());
        let file_path = basalt_bases::parse_row_id(&row_id).0;
        if file_path != mutation.path {
            skipped.push(PropertyMutationSkip {
                path: mutation.path.clone(),
                row_id: row_id.clone(),
                property: mutation.property.clone(),
                code: PropertyMutationSkipCode::StaleRow,
                message: format!("row id '{row_id}' does not belong to '{}'", mutation.path),
            });
            continue;
        }
        if basalt_bases::parse_row_id(&row_id).1.is_some() && mutation.expected_line.is_none() {
            skipped.push(PropertyMutationSkip {
                path: mutation.path.clone(),
                row_id: row_id.clone(),
                property: mutation.property.clone(),
                code: PropertyMutationSkipCode::StaleRow,
                message: format!(
                    "task row mutation for '{row_id}' requires an expected_line guard"
                ),
            });
            continue;
        }
        let abs = resolve_vault_path(&file_path, state)?;
        if abs.extension().and_then(|e| e.to_str()) != Some("md") {
            skipped.push(PropertyMutationSkip {
                path: mutation.path.clone(),
                row_id: row_id.clone(),
                property: mutation.property.clone(),
                code: PropertyMutationSkipCode::NotMarkdown,
                message: format!(
                    "only markdown notes can have frontmatter properties mutated: {}",
                    mutation.path
                ),
            });
            continue;
        }
        let rel = relative_vault_path(&abs, &vault_root)?;
        if !note_buffers.contains_key(&rel) {
            let original = std::fs::read_to_string(&abs)
                .map_err(|e| AppError::Io(format!("failed to read '{rel}': {e}")))?;
            buffer_order.push(rel.clone());
            note_buffers.insert(rel.clone(), (abs, original.clone(), original));
        }

        let is_task_row = basalt_bases::parse_row_id(&row_id).1.is_some();
        let effective_expected_line = if is_task_row {
            match task_row_guards.get(&(rel.clone(), row_id.clone())) {
                Some((original, latest))
                    if mutation
                        .expected_line
                        .as_deref()
                        .is_some_and(|supplied| supplied == original || supplied == latest) =>
                {
                    Some(latest.clone())
                }
                _ => mutation.expected_line.clone(),
            }
        } else {
            mutation.expected_line.clone()
        };
        let (_, _, current) = note_buffers
            .get_mut(&rel)
            .expect("inserted buffer just above");
        let edit = match basalt_bases::mutate_row_property_guarded_with_target(
            current,
            &row_id,
            &mutation.property,
            &mutation.op,
            effective_expected_line.as_deref(),
            mutation.target,
        ) {
            Ok(edit) => edit,
            Err(error) => {
                skipped.push(PropertyMutationSkip {
                    path: mutation.path.clone(),
                    row_id: row_id.clone(),
                    property: mutation.property.clone(),
                    code: PropertyMutationSkipCode::from(&error),
                    message: error.to_string(),
                });
                continue;
            }
        };

        if is_task_row && edit.target != Some(basalt_bases::PropertyTarget::Frontmatter) {
            if let Some(description) = edit.line_description.clone() {
                let entry = task_row_guards
                    .entry((rel.clone(), row_id.clone()))
                    .or_insert_with(|| {
                        (
                            mutation
                                .expected_line
                                .clone()
                                .unwrap_or_else(|| description.clone()),
                            description.clone(),
                        )
                    });
                entry.1 = description;
            }
        }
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
                target: edit.target,
                key: edit.key,
                previous_value: edit.previous_value,
                new_value: edit.new_value,
            });
        }
    }

    let mut writes: Vec<PreparedNoteWrite> = Vec::new();
    for rel_path in buffer_order {
        let Some((abs_path, original, updated)) = note_buffers.remove(&rel_path) else {
            continue;
        };
        if original != updated {
            writes.push(PreparedNoteWrite {
                rel_path,
                abs_path,
                original,
                updated,
            });
        }
    }

    if writes.is_empty() {
        return Ok(MutateBasePropertiesResult {
            applied: total_mutations - skipped.len(),
            undo_entries,
            body_tags_read_only: body_tags_map
                .into_iter()
                .map(|(path, tags)| BodyTagsReadOnlyNote { path, tags })
                .collect(),
            skipped,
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
            // Self-write watcher echo is suppressed, so update timestamps here or
            // the vault revision never moves and query sessions serve stale rows.
            let (mtime, ctime) = basalt_vault::tree::path_timestamps(&w.abs_path);
            vault.set_timestamps(&w.rel_path, mtime, ctime);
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

    super::invalidate_base_sessions();

    Ok(MutateBasePropertiesResult {
        applied: total_mutations - skipped.len(),
        undo_entries,
        body_tags_read_only: body_tags_map
            .into_iter()
            .map(|(path, tags)| BodyTagsReadOnlyNote { path, tags })
            .collect(),
        skipped,
    })
}

/// Validate a `.base` document, then write the **raw source** unchanged.
///
/// Parsing is validation only: the serializer is deliberately not used, so
/// unknown keys, key order, quoting, and comments round-trip byte-for-byte.
/// The write follows the ADR-063 choke point: self-write marker, atomic disk
/// write with rollback on failure, then asset-index refresh. No search-index
/// write: `.base` files are not searchable.
#[must_use]
pub fn save_base(
    path: String,
    content: String,
    expected: ExpectedRev,
    force: bool,
    state: &AppState,
) -> AppResult<SaveBaseResult> {
    basalt_bases::BaseConfig::parse(&content)
        .map_err(|error| AppError::Validation(error.to_string()))?;

    let abs = resolve_base_path(&path, &state)?;
    let session = state.session()?;
    let lock = session.note_write_lock(&abs);
    let st = WriteState::from_session(&session);
    let outcome = st.commit(
        &lock,
        CommitRequest::new(abs, expected, force, IndexPolicy::AssetOnly)
            .recovery(crate::commands::recovery::REASON_EDITED)
            .noun("base file"),
        |_existing| Ok(content),
    )?;
    Ok(SaveBaseResult {
        path: outcome.relative_path,
        saved: true,
        rev: outcome.rev,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;

    #[test]
    fn skip_codes_match_mutator_error_codes() {
        let errors = [
            basalt_bases::MutatorError::ReadOnlyProperty("file.name".to_string()),
            basalt_bases::MutatorError::StaleRow("gone".to_string()),
            basalt_bases::MutatorError::InvalidValue("bad".to_string()),
            basalt_bases::MutatorError::InvalidFrontmatter("bad yaml".to_string()),
            basalt_bases::MutatorError::EmptyProperty,
        ];
        for error in &errors {
            assert_eq!(
                PropertyMutationSkipCode::from(error).as_str(),
                error.code(),
                "code drift for {error:?}"
            );
        }
        let wire = serde_json::to_value(PropertyMutationSkipCode::StaleRow).unwrap();
        assert_eq!(wire, serde_json::json!("staleRow"));
    }

    #[test]
    fn save_base_captures_recovery_version() {
        let (root, state) = temp_vault();
        state
            .install_workspace_db(&root.to_string_lossy())
            .expect("install workspace db");
        let yaml = "views:\n  - name: Grid\n    type: table\n";
        std::fs::write(root.join("tasks.base"), yaml).unwrap();

        let session = state.session().unwrap();
        let body_before = session.body_revision();
        save_base(
            "tasks.base".to_string(),
            yaml.to_string(),
            ExpectedRev::Blind,
            false,
            &state,
        )
        .unwrap();
        // Lane asset-only leg: stamp row + body bump, no note row.
        assert_eq!(session.body_revision(), body_before + 1);
        let stamps = crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
            .expect("db opens")
            .get_all_stamps()
            .unwrap();
        assert_eq!(
            stamps.get("tasks.base"),
            basalt_vault::indexer::file_stamp(&root.join("tasks.base")).as_ref()
        );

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
