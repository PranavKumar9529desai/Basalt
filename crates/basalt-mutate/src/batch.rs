//! `NoteMutationBatch`: single-scan structured note mutation with cumulative
//! logical overlay, pre-batch stale-row guards, undo payloads, and single-pass
//! byte-patch materialization.

use std::ops::Range;

use basalt_types::{frontmatter_bounds, TypedValue};

use crate::body::BodyOverlay;
use crate::frontmatter::FrontmatterOverlay;
use crate::inline::task_fields_for_key;
use crate::task::{is_task_grammar_key, is_task_read_only_key, mutate_task_line_grammar};
use crate::types::MutatorError;
use crate::types::{
    parse_row_id, resolve_property_input, PropertyMutationOp, PropertyTarget, PropertyUndoPayload,
    RowPropertyRequest,
};

/// Something like [`crate::NotePropertyEdit`] but without carrying a full note
/// copy per mutation step.
#[derive(Debug, Clone, PartialEq)]
pub struct AppliedMutation {
    pub key: String,
    pub changed: bool,
    pub previous_value: Option<TypedValue>,
    pub new_value: Option<TypedValue>,
    pub line_description: Option<String>,
    pub read_only_body_tags: Vec<String>,
    pub target: Option<PropertyTarget>,
}

/// Per-request outcome recorded in request order.
#[derive(Debug, Clone, PartialEq)]
pub struct NoteMutationOutcome {
    pub row_id: String,
    pub property: String,
    pub result: Result<AppliedMutation, MutatorError>,
}

impl NoteMutationOutcome {
    /// The skip code for a refused mutation, or `None` when it applied.
    #[must_use]
    pub fn code(&self) -> Option<&'static str> {
        self.result.as_ref().err().map(MutatorError::code)
    }

    /// Undo payload for a changed mutation (matches `PropertyUndoPayload`).
    #[must_use]
    pub fn undo_payload(&self) -> Option<PropertyUndoPayload> {
        let applied = self.result.as_ref().ok()?;
        if !applied.changed {
            return None;
        }
        let (path, line) = parse_row_id(&self.row_id);
        Some(PropertyUndoPayload {
            path,
            row_id: line.map(|_| self.row_id.clone()),
            expected_line: applied.line_description.clone(),
            target: applied.target,
            key: applied.key.clone(),
            previous_value: applied.previous_value.clone(),
            new_value: applied.new_value.clone(),
        })
    }
}

/// Final result of a note batch: materialized text plus per-request outcomes.
#[derive(Debug, Clone, PartialEq)]
pub struct NoteMutationBatchResult {
    pub content: String,
    pub changed: bool,
    pub outcomes: Vec<NoteMutationOutcome>,
}

impl NoteMutationBatchResult {
    /// Number of requests that did not fail (changed or unchanged).
    #[must_use]
    pub fn applied_count(&self) -> usize {
        self.outcomes
            .iter()
            .filter(|outcome| outcome.result.is_ok())
            .count()
    }

    #[must_use]
    pub fn skipped_count(&self) -> usize {
        self.outcomes.len() - self.applied_count()
    }

    /// Per-mutation undo payloads in request order (changed mutations only).
    #[must_use]
    pub fn undo_entries(&self) -> Vec<PropertyUndoPayload> {
        self.outcomes
            .iter()
            .filter_map(NoteMutationOutcome::undo_payload)
            .collect()
    }
}

pub struct NoteMutationBatch<'a> {
    source: &'a str,
    frontmatter: FrontmatterOverlay,
    body: Option<BodyOverlay<'a>>,
    body_tags_cache: Option<Vec<String>>,
    outcomes: Vec<NoteMutationOutcome>,
}

impl<'a> NoteMutationBatch<'a> {
    #[must_use]
    pub fn new(source: &'a str) -> Self {
        Self {
            source,
            frontmatter: FrontmatterOverlay::scan(source),
            body: None,
            body_tags_cache: None,
            outcomes: Vec::new(),
        }
    }

    /// Lazily construct the body overlay on the first body/task/inline-field
    /// mutation. Pure frontmatter edits never pay for line splitting, task
    /// parsing, or inline-field scanning.
    fn ensure_body(&mut self) -> &mut BodyOverlay<'a> {
        let source = self.source;
        self.body.get_or_insert_with(|| BodyOverlay::new(source))
    }

    #[cfg(test)]
    pub(crate) fn body_overlay_initialized(&self) -> bool {
        self.body.is_some()
    }

    /// Apply one mutation eagerly against the logical overlay, recording its
    /// outcome. Stale-row guards for task rows compare `expected_line` against
    /// the pre-batch snapshot, so repeated edits from one UI snapshot compose.
    pub fn apply(
        &mut self,
        request: &RowPropertyRequest<'_>,
    ) -> Result<AppliedMutation, MutatorError> {
        let result = self.execute(request);
        if result.as_ref().is_ok_and(|applied| {
            applied.changed && applied.target != Some(PropertyTarget::Frontmatter)
        }) {
            self.body_tags_cache = None;
        }
        self.outcomes.push(NoteMutationOutcome {
            row_id: request.row_id.to_string(),
            property: request.property.to_string(),
            result: result.clone(),
        });
        result
    }

    #[must_use]
    pub fn outcomes(&self) -> &[NoteMutationOutcome] {
        &self.outcomes
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.outcomes.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.outcomes.is_empty()
    }

    /// Materialize the final note text in one sorted byte-patch pass.
    #[must_use]
    pub fn finish(self) -> NoteMutationBatchResult {
        let Self {
            source,
            frontmatter,
            body,
            body_tags_cache: _,
            outcomes,
        } = self;
        let body_patches = body.as_ref().map(BodyOverlay::patches).unwrap_or_default();
        let body_nonempty = body_patches
            .iter()
            .any(|(_, replacement)| !replacement.is_empty());
        let mut patches = frontmatter.patches(body_nonempty);
        patches.extend(body_patches);
        let content = materialize(source, patches);
        let changed = content != source;
        NoteMutationBatchResult {
            content,
            changed,
            outcomes,
        }
    }

    fn execute(
        &mut self,
        request: &RowPropertyRequest<'_>,
    ) -> Result<AppliedMutation, MutatorError> {
        let (_path, line) = parse_row_id(request.row_id);
        match line {
            None => self.mutate_file_row(request),
            Some(line_no) => self.mutate_task_row(line_no, request),
        }
    }

    fn mutate_file_row(
        &mut self,
        request: &RowPropertyRequest<'_>,
    ) -> Result<AppliedMutation, MutatorError> {
        let key = resolve_property_input(request.property)?;
        let frontmatter_has_key = self.frontmatter.contains_projected_key(&key);
        let builtin_file_tags = request.property.trim() == "file.tags";
        let route = if builtin_file_tags || frontmatter_has_key {
            PropertyTarget::Frontmatter
        } else {
            match request.target {
                Some(PropertyTarget::Frontmatter) => PropertyTarget::Frontmatter,
                Some(PropertyTarget::InlineBody) => PropertyTarget::InlineBody,
                _ => {
                    let has_inline = match self.body.as_ref() {
                        Some(body) => !body.file_occurrences(&key).is_empty(),
                        None => source_has_inline_occurrence(self.source, &key),
                    };
                    if has_inline {
                        PropertyTarget::InlineBody
                    } else {
                        PropertyTarget::Frontmatter
                    }
                }
            }
        };
        match route {
            PropertyTarget::Frontmatter => self.mutate_frontmatter(request.property, request.op),
            PropertyTarget::InlineBody => {
                let outcome = self.ensure_body().mutate_inline_file(&key, request.op)?;
                Ok(AppliedMutation {
                    key: outcome.key,
                    changed: outcome.changed,
                    previous_value: outcome.previous_value,
                    new_value: outcome.new_value,
                    line_description: outcome.line_description,
                    read_only_body_tags: Vec::new(),
                    target: Some(outcome.target),
                })
            }
            PropertyTarget::InlineTask => {
                unreachable!("file rows never resolve to a task-line target")
            }
        }
    }

    fn mutate_task_row(
        &mut self,
        line_no: u32,
        request: &RowPropertyRequest<'_>,
    ) -> Result<AppliedMutation, MutatorError> {
        let resolved = resolve_property_input(request.property)?;
        let key = if resolved == "text" {
            "description".to_string()
        } else {
            resolved
        };
        if is_task_read_only_key(&key) {
            return Err(MutatorError::ReadOnlyProperty(request.property.to_string()));
        }
        let route = {
            let body = self.ensure_body();
            if !body.original_line_exists(line_no) {
                return Err(MutatorError::StaleRow(format!(
                    "task row line {line_no} is out of range"
                )));
            }
            let original_desc = body
                .original_task_description(line_no)
                .ok_or_else(|| {
                    MutatorError::StaleRow(format!(
                        "line {line_no} is not a task line; the row is stale"
                    ))
                })?
                .to_string();
            let current = body.task_line_text(line_no).unwrap_or_default();
            if basalt_task::parse_task_line(&current).is_none() {
                return Err(MutatorError::StaleRow(format!(
                    "line {line_no} is not a task line; the row is stale"
                )));
            }
            if let Some(expected) = request.expected_line {
                if original_desc != expected {
                    return Err(MutatorError::StaleRow(format!(
                        "task row line {line_no} no longer holds '{expected}'; the row is stale"
                    )));
                }
            }
            let inline_matches = task_fields_for_key(&current, line_no, &key)?;
            match request.target {
                Some(PropertyTarget::Frontmatter) => TaskRoute::Frontmatter,
                Some(PropertyTarget::InlineTask) => TaskRoute::InlineTask,
                _ if !inline_matches.is_empty() => TaskRoute::InlineTask,
                _ if is_task_grammar_key(&key) => TaskRoute::Grammar,
                _ => TaskRoute::Frontmatter,
            }
        };
        match route {
            TaskRoute::InlineTask => {
                let outcome = self
                    .ensure_body()
                    .mutate_inline_task(line_no, &key, request.op)?;
                Ok(AppliedMutation {
                    key: outcome.key,
                    changed: outcome.changed,
                    previous_value: outcome.previous_value,
                    new_value: outcome.new_value,
                    line_description: outcome.line_description,
                    read_only_body_tags: Vec::new(),
                    target: Some(outcome.target),
                })
            }
            TaskRoute::Frontmatter => self.mutate_frontmatter(request.property, request.op),
            TaskRoute::Grammar => {
                let outcome =
                    mutate_task_line_grammar(self.ensure_body(), line_no, &key, request.op)?;
                Ok(AppliedMutation {
                    key: outcome.key,
                    changed: outcome.changed,
                    previous_value: outcome.previous_value,
                    new_value: outcome.new_value,
                    line_description: outcome.line_description,
                    read_only_body_tags: Vec::new(),
                    target: None,
                })
            }
        }
    }

    fn mutate_frontmatter(
        &mut self,
        property: &str,
        op: &PropertyMutationOp,
    ) -> Result<AppliedMutation, MutatorError> {
        let Self {
            source,
            frontmatter,
            body,
            body_tags_cache,
            ..
        } = self;
        let outcome = frontmatter.mutate(property, op, || {
            if let Some(tags) = body_tags_cache.as_ref() {
                return tags.clone();
            }
            let tags = body_tags(source, body.as_ref());
            *body_tags_cache = Some(tags.clone());
            tags
        })?;
        Ok(AppliedMutation {
            key: outcome.key,
            changed: outcome.changed,
            previous_value: outcome.previous_value,
            new_value: outcome.new_value,
            line_description: None,
            read_only_body_tags: outcome.read_only_body_tags,
            target: Some(PropertyTarget::Frontmatter),
        })
    }
}

fn body_tags(source: &str, body: Option<&BodyOverlay<'_>>) -> Vec<String> {
    let body_start = frontmatter_bounds(source).map_or(0, |bounds| bounds.body_start);
    let rewritten = body.map(|body| materialize(source, body.patches()));
    let content = rewritten.as_deref().unwrap_or(source);
    if body_start >= content.len() {
        return Vec::new();
    }
    basalt_parser::extract_metadata(&content[body_start..])
        .tags
        .iter()
        .map(ToString::to_string)
        .collect()
}

/// Lightweight inline-field existence check for row routing, so an ambiguous
/// property edit can resolve to frontmatter without constructing the full
/// body overlay (no task parsing, no line-node allocation).
fn source_has_inline_occurrence(source: &str, key: &str) -> bool {
    if !source.contains("::") {
        return false;
    }
    let bom_len = if source.starts_with('\u{feff}') { 3 } else { 0 };
    let body_start = frontmatter_bounds(source)
        .map_or(bom_len, |bounds| bounds.body_start)
        .max(bom_len);
    if body_start > source.len() {
        return false;
    }
    let canonical = basalt_parser::canonical_inline_key(key);
    let exact = key == canonical;
    basalt_parser::locate_inline_fields(&source[body_start..])
        .iter()
        .any(|field| {
            if exact {
                field.canonical_key == canonical
            } else {
                field.raw_key == key || field.canonical_key == canonical
            }
        })
}

fn materialize(source: &str, mut patches: Vec<(Range<usize>, String)>) -> String {
    patches.sort_by_key(|(range, _)| (range.start, range.end));
    let mut out = String::with_capacity(source.len());
    let mut cursor = 0usize;
    for (range, replacement) in patches {
        if range.start < cursor {
            // Overlapping patches are an internal invariant violation; keep the
            // already-emitted region and append the replacement at the cursor.
            continue;
        }
        out.push_str(&source[cursor..range.start]);
        out.push_str(&replacement);
        cursor = range.end;
    }
    out.push_str(&source[cursor..]);
    out
}

/// Convenience 1-item wrapper: mutate one row property and return the full
/// [`crate::NotePropertyEdit`] (content included).
pub fn mutate_row_property_request(
    input: &str,
    request: &RowPropertyRequest<'_>,
) -> Result<crate::NotePropertyEdit, MutatorError> {
    let mut batch = NoteMutationBatch::new(input);
    let applied = batch.apply(request)?;
    let result = batch.finish();
    Ok(crate::NotePropertyEdit {
        key: applied.key,
        content: result.content,
        changed: applied.changed,
        previous_value: applied.previous_value,
        new_value: applied.new_value,
        line_description: applied.line_description,
        read_only_body_tags: applied.read_only_body_tags,
        target: applied.target,
    })
}

pub fn mutate_row_property(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
) -> Result<crate::NotePropertyEdit, MutatorError> {
    mutate_row_property_request(
        input,
        &RowPropertyRequest {
            row_id,
            property,
            op,
            expected_line: None,
            target: None,
        },
    )
}

pub fn mutate_row_property_guarded(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
    expected_line: Option<&str>,
) -> Result<crate::NotePropertyEdit, MutatorError> {
    mutate_row_property_request(
        input,
        &RowPropertyRequest {
            row_id,
            property,
            op,
            expected_line,
            target: None,
        },
    )
}

pub fn mutate_file_row_property(
    input: &str,
    property: &str,
    op: &PropertyMutationOp,
    target: Option<PropertyTarget>,
) -> Result<crate::NotePropertyEdit, MutatorError> {
    mutate_row_property_request(
        input,
        &RowPropertyRequest {
            row_id: "",
            property,
            op,
            expected_line: None,
            target,
        },
    )
}

pub fn mutate_frontmatter_property(
    input: &str,
    property: &str,
    op: &PropertyMutationOp,
) -> Result<crate::NotePropertyEdit, MutatorError> {
    let mut batch = NoteMutationBatch::new(input);
    let applied = batch.mutate_frontmatter(property, op)?;
    let result = batch.finish();
    Ok(crate::NotePropertyEdit {
        key: applied.key,
        content: result.content,
        changed: applied.changed,
        previous_value: applied.previous_value,
        new_value: applied.new_value,
        line_description: applied.line_description,
        read_only_body_tags: applied.read_only_body_tags,
        target: applied.target,
    })
}

enum TaskRoute {
    InlineTask,
    Grammar,
    Frontmatter,
}
