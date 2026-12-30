use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

use crate::{
    app_state::AppState,
    error::{AppError, AppResult},
};
use serde::{Deserialize, Serialize};

use super::resolve_base_path;
use crate::commands::args::{deserialize_some, ExpectedRev};
use crate::commands::common::{canonical_vault_path, relative_vault_path, resolve_vault_path};
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{
    BatchCommitOptions, BatchCommitRequest, CommitRequest, IndexPolicy, PrepareOutcome,
};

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
    pub op: basalt_mutate::PropertyMutationOp,
    /// Optional write-surface replay hint (undo/redo of inline edits).
    #[ts(optional = nullable)]
    #[serde(default)]
    pub target: Option<basalt_mutate::PropertyTarget>,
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
    /// The shared mutator skip this wire code projects, if any.
    fn shared(self) -> Option<basalt_mutate::MutationSkipCode> {
        use basalt_mutate::MutationSkipCode;
        Some(match self {
            Self::StaleRow => MutationSkipCode::StaleRow,
            Self::ReadOnlyProperty => MutationSkipCode::ReadOnlyProperty,
            Self::InvalidValue => MutationSkipCode::InvalidValue,
            Self::InvalidFrontmatter => MutationSkipCode::InvalidFrontmatter,
            Self::EmptyProperty => MutationSkipCode::EmptyProperty,
            Self::NotMarkdown => return None,
        })
    }

    #[must_use]
    pub fn as_str(&self) -> &'static str {
        self.shared().map_or("notMarkdown", |code| code.as_str())
    }
}

impl From<basalt_mutate::MutationSkipCode> for PropertyMutationSkipCode {
    fn from(code: basalt_mutate::MutationSkipCode) -> Self {
        use basalt_mutate::MutationSkipCode;
        match code {
            MutationSkipCode::StaleRow => Self::StaleRow,
            MutationSkipCode::ReadOnlyProperty => Self::ReadOnlyProperty,
            MutationSkipCode::InvalidValue => Self::InvalidValue,
            MutationSkipCode::InvalidFrontmatter => Self::InvalidFrontmatter,
            MutationSkipCode::EmptyProperty => Self::EmptyProperty,
        }
    }
}

impl From<&basalt_mutate::MutatorError> for PropertyMutationSkipCode {
    fn from(error: &basalt_mutate::MutatorError) -> Self {
        basalt_mutate::MutationSkipCode::from(error).into()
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
    pub undo_entries: Vec<basalt_mutate::PropertyUndoPayload>,
    pub body_tags_read_only: Vec<BodyTagsReadOnlyNote>,
    pub skipped: Vec<PropertyMutationSkip>,
}

/// One note's queued mutations in request order, each tagged with its index in
/// the caller's request vector so results and undo payloads keep that order.
struct NoteMutationPlan {
    rel_path: String,
    abs_path: PathBuf,
    mutations: Vec<(usize, NotePropertyMutation)>,
}

/// Per-request outcome slots plus the note-keyed read-only body tags. Every
/// slot is indexed by the caller's original request position, so grouping
/// mutations by note never reorders the response.
struct MutationReport {
    skipped: Vec<Option<PropertyMutationSkip>>,
    undo: Vec<Option<basalt_mutate::PropertyUndoPayload>>,
    body_tags: BTreeMap<String, Vec<String>>,
}

impl MutationReport {
    fn new(total: usize) -> Self {
        Self {
            skipped: vec![None; total],
            undo: vec![None; total],
            body_tags: BTreeMap::new(),
        }
    }

    fn into_result(self, total: usize) -> MutateBasePropertiesResult {
        let skipped: Vec<PropertyMutationSkip> = self.skipped.into_iter().flatten().collect();
        MutateBasePropertiesResult {
            applied: total - skipped.len(),
            undo_entries: self.undo.into_iter().flatten().collect(),
            body_tags_read_only: self
                .body_tags
                .into_iter()
                .map(|(path, tags)| BodyTagsReadOnlyNote { path, tags })
                .collect(),
            skipped,
        }
    }
}

/// Mutate properties across one or many markdown notes. Each touched note is
/// planned once by [`basalt_mutate::NoteMutationBatch`] (one scan for all of
/// its mutations) and every note commits atomically through
/// [`WriteState::commit_batch`], which owns the per-path locks, rollback, index
/// and database updates, recovery capture, body cache and revision bump. A
/// mutation the mutator refuses (stale row, read-only property, invalid value
/// or frontmatter) is a typed skip in request order; the rest of the batch
/// still applies, while the write phase stays all-or-nothing.
pub fn mutate_base_properties(
    mutations: Vec<NotePropertyMutation>,
    state: &AppState,
) -> AppResult<MutateBasePropertiesResult> {
    let total = mutations.len();
    let mut report = MutationReport::new(total);
    if mutations.is_empty() {
        return Ok(report.into_result(total));
    }

    let vault_root = canonical_vault_path(state)?;
    let plans = plan_note_mutations(mutations, &mut report, state, &vault_root)?;
    if !plans.is_empty() {
        commit_note_mutations(plans, &mut report, &vault_root, state)?;
    }
    Ok(report.into_result(total))
}

/// Validate every request, record its typed skip when it can never apply, and
/// group the rest by resolved note path (request order kept inside a group).
fn plan_note_mutations(
    mutations: Vec<NotePropertyMutation>,
    report: &mut MutationReport,
    state: &AppState,
    vault_root: &Path,
) -> AppResult<Vec<NoteMutationPlan>> {
    let mut plans: Vec<NoteMutationPlan> = Vec::new();
    let mut plan_index: HashMap<String, usize> = HashMap::new();

    for (index, mutation) in mutations.into_iter().enumerate() {
        let row_id = mutation
            .row_id
            .clone()
            .unwrap_or_else(|| mutation.path.clone());
        let (file_path, line) = basalt_mutate::parse_row_id(&row_id);
        if file_path != mutation.path {
            let message = format!("row id '{row_id}' does not belong to '{}'", mutation.path);
            report.skipped[index] = Some(PropertyMutationSkip {
                path: mutation.path,
                row_id,
                property: mutation.property,
                code: PropertyMutationSkipCode::StaleRow,
                message,
            });
            continue;
        }
        if line.is_some() && mutation.expected_line.is_none() {
            let message =
                format!("task row mutation for '{row_id}' requires an expected_line guard");
            report.skipped[index] = Some(PropertyMutationSkip {
                path: mutation.path,
                row_id,
                property: mutation.property,
                code: PropertyMutationSkipCode::StaleRow,
                message,
            });
            continue;
        }
        let abs = resolve_vault_path(&file_path, state)?;
        if abs.extension().and_then(|e| e.to_str()) != Some("md") {
            let message = format!(
                "only markdown notes can have frontmatter properties mutated: {}",
                mutation.path
            );
            report.skipped[index] = Some(PropertyMutationSkip {
                path: mutation.path,
                row_id,
                property: mutation.property,
                code: PropertyMutationSkipCode::NotMarkdown,
                message,
            });
            continue;
        }
        let rel = relative_vault_path(&abs, vault_root)?;
        let position = *plan_index.entry(rel.clone()).or_insert_with(|| {
            plans.push(NoteMutationPlan {
                rel_path: rel,
                abs_path: abs,
                mutations: Vec::new(),
            });
            plans.len() - 1
        });
        plans[position].mutations.push((index, mutation));
    }
    Ok(plans)
}

/// Commit every planned note through the write lane. `prepare` runs once per
/// note inside the batch transaction, so all of a note's mutations share one
/// [`basalt_mutate::NoteMutationBatch`] scan and one pre-batch stale-row
/// snapshot.
fn commit_note_mutations(
    plans: Vec<NoteMutationPlan>,
    report: &mut MutationReport,
    vault_root: &Path,
    state: &AppState,
) -> AppResult<()> {
    let session = state.session()?;
    let write_state = WriteState::from_session(&session);

    let mut plan_index: HashMap<String, usize> = HashMap::with_capacity(plans.len());
    let requests: Vec<BatchCommitRequest> = plans
        .iter()
        .enumerate()
        .map(|(index, plan)| {
            plan_index.insert(plan.rel_path.clone(), index);
            BatchCommitRequest::new(plan.abs_path.clone()).noun("note")
        })
        .collect();
    let mut plans: Vec<Option<NoteMutationPlan>> = plans.into_iter().map(Some).collect();

    write_state.commit_batch(
        requests,
        BatchCommitOptions::recovery(crate::commands::recovery::REASON_EDITED),
        |request, existing| {
            let relative = relative_vault_path(&request.abs, vault_root)?;
            let position = plan_index
                .get(&relative)
                .copied()
                .ok_or_else(|| AppError::Other(format!("unplanned note in batch: {relative}")))?;
            let plan = plans[position]
                .take()
                .ok_or_else(|| AppError::Other(format!("note planned twice: {relative}")))?;
            prepare_note_mutation(plan, existing, report)
        },
    )?;
    Ok(())
}

/// Plan one note's whole mutation list in a single scan and materialize it.
/// Mutator refusals become typed skips; only a note that cannot be read as
/// UTF-8 aborts the batch, matching the pre-lane read failure.
fn prepare_note_mutation(
    plan: NoteMutationPlan,
    existing: Option<&[u8]>,
    report: &mut MutationReport,
) -> AppResult<PrepareOutcome> {
    let Some(existing) = existing else {
        return Err(AppError::Io(format!(
            "failed to read '{}': file not found",
            plan.rel_path
        )));
    };
    let source = std::str::from_utf8(existing)
        .map_err(|error| AppError::Io(format!("failed to read '{}': {error}", plan.rel_path)))?;

    let mut batch = basalt_mutate::NoteMutationBatch::new(source);
    for (index, mutation) in plan.mutations {
        apply_note_mutation(&mut batch, index, mutation, &plan.rel_path, report);
    }
    let result = batch.finish();
    if result.changed {
        Ok(PrepareOutcome::Apply(result.content))
    } else {
        Ok(PrepareOutcome::Skip)
    }
}

/// Apply one mutation to the note's batch and file its outcome into the
/// request-order report slots.
fn apply_note_mutation(
    batch: &mut basalt_mutate::NoteMutationBatch<'_>,
    index: usize,
    mutation: NotePropertyMutation,
    rel_path: &str,
    report: &mut MutationReport,
) {
    let row_id = mutation
        .row_id
        .clone()
        .unwrap_or_else(|| mutation.path.clone());
    let request = basalt_mutate::RowPropertyRequest {
        row_id: &row_id,
        property: &mutation.property,
        op: &mutation.op,
        expected_line: mutation.expected_line.as_deref(),
        target: mutation.target,
    };
    match batch.apply(&request) {
        Ok(applied) => {
            if !applied.read_only_body_tags.is_empty() {
                report
                    .body_tags
                    .insert(rel_path.to_string(), applied.read_only_body_tags);
            }
            if applied.changed {
                report.undo[index] = Some(basalt_mutate::PropertyUndoPayload {
                    path: rel_path.to_string(),
                    row_id: mutation
                        .row_id
                        .filter(|id| basalt_mutate::parse_row_id(id).1.is_some()),
                    expected_line: applied.line_description,
                    target: applied.target,
                    key: applied.key,
                    previous_value: applied.previous_value,
                    new_value: applied.new_value,
                });
            }
        }
        Err(error) => {
            report.skipped[index] = Some(PropertyMutationSkip {
                path: mutation.path,
                row_id,
                property: mutation.property,
                code: PropertyMutationSkipCode::from(&error),
                message: error.to_string(),
            });
        }
    }
}

/// Validate a `.base` document, then write the **raw source** unchanged.
///
/// Parsing is validation only: the serializer is deliberately not used, so
/// unknown keys, key order, quoting, and comments round-trip byte-for-byte.
/// The write follows the ADR-063 choke point: self-write marker, atomic disk
/// write with rollback on failure, then asset-index refresh. No search-index
/// write: `.base` files are not searchable.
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
            basalt_mutate::MutatorError::ReadOnlyProperty("file.name".to_string()),
            basalt_mutate::MutatorError::StaleRow("gone".to_string()),
            basalt_mutate::MutatorError::InvalidValue("bad".to_string()),
            basalt_mutate::MutatorError::InvalidFrontmatter("bad yaml".to_string()),
            basalt_mutate::MutatorError::EmptyProperty,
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

    fn mutation(
        path: &str,
        row_id: Option<&str>,
        expected_line: Option<&str>,
        property: &str,
        op: basalt_mutate::PropertyMutationOp,
    ) -> NotePropertyMutation {
        NotePropertyMutation {
            path: path.to_string(),
            row_id: row_id.map(str::to_string),
            expected_line: expected_line.map(str::to_string),
            property: property.to_string(),
            op,
            target: None,
        }
    }

    fn text(value: &str) -> basalt_types::TypedValue {
        basalt_types::TypedValue::Text {
            value: value.to_string().into(),
        }
    }

    fn read(root: &Path, path: &str) -> String {
        std::fs::read_to_string(root.join(path)).unwrap()
    }

    /// Two edits to one task row are planned by one batch: the second guard
    /// still sees the pre-batch line even though the first edit renamed it,
    /// and the note commits with a single revision bump.
    #[test]
    fn multi_mutation_single_note_plans_once_and_bumps_revision_once() {
        let (root, state) = temp_vault();
        std::fs::write(root.join("tasks.md"), "- [ ] One\n").unwrap();
        {
            let session = state.session().unwrap();
            let content = read(&root, "tasks.md");
            session.vault.write().add_note("tasks.md", &content);
        }
        let rev_before = state.session().unwrap().body_revision();

        let res = mutate_base_properties(
            vec![
                mutation(
                    "tasks.md",
                    Some("tasks.md#1"),
                    Some("One"),
                    "description",
                    basalt_mutate::PropertyMutationOp::Set {
                        value: text("Renamed"),
                    },
                ),
                mutation(
                    "tasks.md",
                    Some("tasks.md#1"),
                    Some("One"),
                    "status",
                    basalt_mutate::PropertyMutationOp::Set {
                        value: text("done"),
                    },
                ),
            ],
            &state,
        )
        .expect("same-row batch");

        assert_eq!(res.applied, 2);
        assert!(res.skipped.is_empty(), "{:?}", res.skipped);
        assert_eq!(res.undo_entries.len(), 2);
        assert_eq!(
            res.undo_entries
                .iter()
                .map(|entry| entry.key.as_str())
                .collect::<Vec<_>>(),
            vec!["description", "status"],
        );
        let disk = read(&root, "tasks.md");
        assert_eq!(disk, "- [x] Renamed\n");
        let session = state.session().unwrap();
        assert_eq!(
            session.body_revision(),
            rev_before + 1,
            "one bump for the whole batch"
        );
        assert_eq!(
            session.get_cached_note("tasks.md").as_deref(),
            Some(disk.as_str())
        );
    }

    /// One lane transaction for several notes: every file lands, undo stays in
    /// request order, and the session bumps its body revision once.
    #[test]
    fn multi_note_batch_commits_atomically_with_one_revision_bump() {
        let (root, state) = temp_vault();
        let rev_before = state.session().unwrap().body_revision();

        let res = mutate_base_properties(
            vec![
                mutation(
                    "a.md",
                    None,
                    None,
                    "status",
                    basalt_mutate::PropertyMutationOp::Set {
                        value: text("done"),
                    },
                ),
                mutation(
                    "b.md",
                    None,
                    None,
                    "priority",
                    basalt_mutate::PropertyMutationOp::Set {
                        value: basalt_types::TypedValue::Number { value: 2.0 },
                    },
                ),
                mutation(
                    "a.md",
                    None,
                    None,
                    "owner",
                    basalt_mutate::PropertyMutationOp::Set { value: text("ada") },
                ),
            ],
            &state,
        )
        .expect("multi-note batch");

        assert_eq!(res.applied, 3);
        assert!(res.skipped.is_empty(), "{:?}", res.skipped);
        assert_eq!(
            res.undo_entries
                .iter()
                .map(|entry| (entry.path.as_str(), entry.key.as_str()))
                .collect::<Vec<_>>(),
            vec![("a.md", "status"), ("b.md", "priority"), ("a.md", "owner")],
            "undo follows request order, not commit order",
        );
        assert!(read(&root, "a.md").contains("owner: ada"));
        assert!(read(&root, "b.md").contains("priority: 2"));
        let session = state.session().unwrap();
        assert_eq!(session.body_revision(), rev_before + 1);
        for path in ["a.md", "b.md"] {
            let disk = read(&root, path);
            assert_eq!(
                session.get_cached_note(path).as_deref(),
                Some(disk.as_str())
            );
        }
    }

    /// Mid-batch I/O failure rolls every already written note back to its
    /// pre-batch bytes and leaves the body revision untouched.
    #[cfg(unix)]
    #[test]
    fn write_failure_rolls_back_the_batch_and_keeps_revision() {
        use std::os::unix::fs::PermissionsExt;

        let (root, state) = temp_vault();
        std::fs::create_dir_all(root.join("locked")).unwrap();
        std::fs::write(
            root.join("locked/gamma.md"),
            "---\nstatus: todo\n---\n# Gamma",
        )
        .unwrap();
        let before_a = read(&root, "a.md");
        let before_gamma = read(&root, "locked/gamma.md");
        let rev_before = state.session().unwrap().body_revision();

        std::fs::set_permissions(root.join("locked"), std::fs::Permissions::from_mode(0o555))
            .unwrap();
        let res = mutate_base_properties(
            vec![
                mutation(
                    "a.md",
                    None,
                    None,
                    "status",
                    basalt_mutate::PropertyMutationOp::Set {
                        value: text("done"),
                    },
                ),
                mutation(
                    "locked/gamma.md",
                    None,
                    None,
                    "status",
                    basalt_mutate::PropertyMutationOp::Set {
                        value: text("archived"),
                    },
                ),
            ],
            &state,
        );
        std::fs::set_permissions(root.join("locked"), std::fs::Permissions::from_mode(0o755))
            .unwrap();

        assert!(
            matches!(res, Err(AppError::Io(_))),
            "write-phase failure is an error, not a skip"
        );
        assert_eq!(read(&root, "a.md"), before_a, "written note rolled back");
        assert_eq!(read(&root, "locked/gamma.md"), before_gamma);
        assert_eq!(state.session().unwrap().body_revision(), rev_before);
    }

    /// Refused mutations stay typed skips and never touch disk or the body
    /// revision, even when they are the whole batch.
    #[test]
    fn all_skipped_batch_writes_nothing_and_keeps_revision() {
        let (root, state) = temp_vault();
        let before = read(&root, "a.md");
        let rev_before = state.session().unwrap().body_revision();

        let res = mutate_base_properties(
            vec![mutation(
                "a.md",
                None,
                None,
                "file.name",
                basalt_mutate::PropertyMutationOp::Set {
                    value: text("nope"),
                },
            )],
            &state,
        )
        .expect("refusal is a skip");

        assert_eq!(res.applied, 0);
        assert_eq!(res.skipped.len(), 1);
        assert_eq!(res.skipped[0].code.as_str(), "readOnlyProperty");
        assert!(res.undo_entries.is_empty());
        assert_eq!(read(&root, "a.md"), before);
        assert_eq!(state.session().unwrap().body_revision(), rev_before);
    }
}
