//! Inline-field mutation over the logical line overlay.

use std::collections::HashMap;
use std::ops::Range;

use basalt_parser::InlineFieldMatch;
use basalt_types::{inline_str_to_typed, TypedValue};

use crate::body::BodyOverlay;
use crate::inline::{
    append_inline_field_to_task_line, append_task_line_inline_edit, apply_text_edits,
    format_inline_token, inline_projected_value, inline_value_matches, normalize_inline_scalar,
    project_inline_values, removal_edit_for, task_fields_for_key,
};
use crate::types::MutatorError;
use crate::types::{PropertyMutationOp, PropertyTarget};

pub(crate) struct InlineEditOutcome {
    pub key: String,
    pub changed: bool,
    pub previous_value: Option<TypedValue>,
    pub new_value: Option<TypedValue>,
    pub line_description: Option<String>,
    pub target: PropertyTarget,
}

#[derive(Default)]
struct LinePlan {
    edits: Vec<(Range<usize>, String)>,
    delete_line: bool,
}

fn leading_indent(line: &str) -> &str {
    let trimmed = line.trim_start_matches([' ', '\t']);
    &line[..line.len() - trimmed.len()]
}

fn plan_removal(
    body: &BodyOverlay<'_>,
    plans: &mut HashMap<usize, LinePlan>,
    line_id: usize,
    field: &InlineFieldMatch,
) {
    let text = body.content_of(line_id).to_string();
    let edit = removal_edit_for(&text, field);
    let plan = plans.entry(line_id).or_default();
    if edit.delete_line {
        plan.delete_line = true;
    } else {
        plan.edits.push((edit.range, String::new()));
    }
}

fn removal_plan(
    body: &BodyOverlay<'_>,
    occurrences: &[(usize, InlineFieldMatch)],
) -> HashMap<usize, LinePlan> {
    let mut plans = HashMap::new();
    for (line_id, field) in occurrences {
        plan_removal(body, &mut plans, *line_id, field);
    }
    plans
}

impl BodyOverlay<'_> {
    fn apply_plans(&mut self, plans: HashMap<usize, LinePlan>) -> bool {
        let mut changed = false;
        for (line_id, plan) in plans {
            if plan.delete_line {
                if !self.nodes[line_id].deleted {
                    self.mark_line_deleted(line_id);
                    changed = true;
                }
                continue;
            }
            if plan.edits.is_empty() {
                continue;
            }
            let text = self.content_of(line_id).to_string();
            let updated = apply_text_edits(&text, plan.edits);
            if updated != text {
                self.set_content(line_id, updated);
                changed = true;
            }
        }
        changed
    }

    fn set_value_plans(
        &self,
        occurrences: &[(usize, InlineFieldMatch)],
        token: &str,
    ) -> HashMap<usize, LinePlan> {
        let mut plans: HashMap<usize, LinePlan> = HashMap::new();
        for (index, (line_id, field)) in occurrences.iter().enumerate() {
            if index == 0 {
                plans
                    .entry(*line_id)
                    .or_default()
                    .edits
                    .push((field.value_range.clone(), token.to_string()));
            } else {
                plan_removal(self, &mut plans, *line_id, field);
            }
        }
        plans
    }

    fn finish_file_outcome(
        &self,
        key: &str,
        previous_value: Option<TypedValue>,
        changed: bool,
    ) -> InlineEditOutcome {
        let new_value = if changed {
            inline_projected_value_map(&self.file_occurrences(key))
        } else {
            previous_value.clone()
        };
        InlineEditOutcome {
            key: key.to_string(),
            changed,
            previous_value,
            new_value,
            line_description: None,
            target: PropertyTarget::InlineBody,
        }
    }
}

fn inline_projected_value_map(occurrences: &[(usize, InlineFieldMatch)]) -> Option<TypedValue> {
    project_inline_values(occurrences.iter().map(|(_, field)| field.value.as_str()))
}

pub(crate) fn mutate_inline_file(
    body: &mut BodyOverlay<'_>,
    key: &str,
    op: &PropertyMutationOp,
) -> Result<InlineEditOutcome, MutatorError> {
    let occurrences = body.file_occurrences(key);
    let previous_value = inline_projected_value_map(&occurrences);
    let changed = match op {
        PropertyMutationOp::Set { value } => match normalize_inline_scalar(value, true)? {
            Some(normalized) => {
                let token = format_inline_token(&normalized)?;
                if occurrences.is_empty() {
                    body.append_bare_field(key, &token)?;
                    true
                } else {
                    let plans = body.set_value_plans(&occurrences, &token);
                    body.apply_plans(plans)
                }
            }
            None => {
                let plans = removal_plan(body, &occurrences);
                body.apply_plans(plans)
            }
        },
        PropertyMutationOp::Clear => {
            let plans = removal_plan(body, &occurrences);
            body.apply_plans(plans)
        }
        PropertyMutationOp::ListAdd { item } => {
            let Some(normalized) = normalize_inline_scalar(item, false)? else {
                return Ok(body.finish_file_outcome(key, previous_value, false));
            };
            let token = format_inline_token(&normalized)?;
            let token_value = inline_str_to_typed(&token);
            if occurrences
                .iter()
                .any(|(_, field)| inline_value_matches(field, &token, &token_value))
            {
                false
            } else if let Some((last_id, last_field)) = occurrences.last() {
                let line_text = body.content_of(*last_id).to_string();
                let indent = leading_indent(&line_text);
                let new_line = format!("{indent}{}:: {token}", last_field.raw_key);
                body.insert_synthetic_after(*last_id, new_line);
                true
            } else {
                body.append_bare_field(key, &token)?;
                true
            }
        }
        PropertyMutationOp::ListRemove { item } => {
            let Some(normalized) = normalize_inline_scalar(item, false)? else {
                return Ok(body.finish_file_outcome(key, previous_value, false));
            };
            let token = format_inline_token(&normalized)?;
            let normalized_value = inline_str_to_typed(&token);
            let selected: Vec<(usize, InlineFieldMatch)> = occurrences
                .iter()
                .filter(|(_, field)| {
                    inline_value_matches(field, &token, &normalized_value)
                        || inline_str_to_typed(&field.value) == normalized_value
                })
                .cloned()
                .collect();
            if selected.is_empty() {
                false
            } else {
                let plans = removal_plan(body, &selected);
                body.apply_plans(plans)
            }
        }
    };
    Ok(body.finish_file_outcome(key, previous_value, changed))
}

enum TaskChange {
    NoChange,
    Replace(String),
    Edits(Vec<(Range<usize>, String)>),
}

fn apply_task_change(current: &str, change: TaskChange) -> String {
    match change {
        TaskChange::NoChange => current.to_string(),
        TaskChange::Replace(updated) => updated,
        TaskChange::Edits(edits) if edits.is_empty() => current.to_string(),
        TaskChange::Edits(edits) => apply_text_edits(current, edits),
    }
}

fn task_removal_edits(
    current: &str,
    occurrences: &[InlineFieldMatch],
) -> Vec<(Range<usize>, String)> {
    occurrences
        .iter()
        .map(|field| void_removal(current, field))
        .collect()
}

fn void_removal(current: &str, field: &InlineFieldMatch) -> (Range<usize>, String) {
    (removal_edit_for(current, field).range, String::new())
}

fn task_change(
    current: &str,
    line_no: u32,
    key: &str,
    occurrences: &[InlineFieldMatch],
    op: &PropertyMutationOp,
) -> Result<TaskChange, MutatorError> {
    match op {
        PropertyMutationOp::Set { value } => match normalize_inline_scalar(value, true)? {
            Some(normalized) => {
                let token = format_inline_token(&normalized)?;
                if occurrences.is_empty() {
                    let updated = append_inline_field_to_task_line(current, line_no, key, &token)?;
                    Ok(TaskChange::Replace(updated))
                } else {
                    let mut edits = Vec::with_capacity(occurrences.len());
                    edits.push((occurrences[0].value_range.clone(), token));
                    for field in occurrences.iter().skip(1) {
                        edits.push(void_removal(current, field));
                    }
                    Ok(TaskChange::Edits(edits))
                }
            }
            None => Ok(TaskChange::Edits(task_removal_edits(current, occurrences))),
        },
        PropertyMutationOp::Clear => {
            Ok(TaskChange::Edits(task_removal_edits(current, occurrences)))
        }
        PropertyMutationOp::ListAdd { item } => {
            let Some(normalized) = normalize_inline_scalar(item, false)? else {
                return Ok(TaskChange::NoChange);
            };
            let token = format_inline_token(&normalized)?;
            let token_value = inline_str_to_typed(&token);
            if occurrences
                .iter()
                .any(|field| inline_value_matches(field, &token, &token_value))
            {
                return Ok(TaskChange::NoChange);
            }
            if let Some(last) = occurrences.last() {
                let edit = append_task_line_inline_edit(current, last, &token)?;
                Ok(TaskChange::Edits(vec![edit]))
            } else {
                let updated = append_inline_field_to_task_line(current, line_no, key, &token)?;
                Ok(TaskChange::Replace(updated))
            }
        }
        PropertyMutationOp::ListRemove { item } => {
            let Some(normalized) = normalize_inline_scalar(item, false)? else {
                return Ok(TaskChange::NoChange);
            };
            let token = format_inline_token(&normalized)?;
            let normalized_value = inline_str_to_typed(&token);
            let edits: Vec<(Range<usize>, String)> = occurrences
                .iter()
                .filter(|field| {
                    inline_value_matches(field, &token, &normalized_value)
                        || inline_str_to_typed(&field.value) == normalized_value
                })
                .map(|field| void_removal(current, field))
                .collect();
            if edits.is_empty() {
                Ok(TaskChange::NoChange)
            } else {
                Ok(TaskChange::Edits(edits))
            }
        }
    }
}

pub(crate) fn mutate_inline_task(
    body: &mut BodyOverlay<'_>,
    line_no: u32,
    key: &str,
    op: &PropertyMutationOp,
) -> Result<InlineEditOutcome, MutatorError> {
    let current = body.task_line_text(line_no).ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let occurrences = task_fields_for_key(&current, line_no, key)?;
    let previous_value = inline_projected_value(&occurrences);
    let change = task_change(&current, line_no, key, &occurrences, op)?;
    let updated = apply_task_change(&current, change);
    let changed = updated != current;
    let new_value = if changed {
        let updated_fields = task_fields_for_key(&updated, line_no, key)?;
        inline_projected_value(&updated_fields)
    } else {
        previous_value.clone()
    };
    let line_description = basalt_task::parse_task_line(&updated)
        .map(|parsed| parsed.description)
        .ok_or_else(|| {
            MutatorError::StaleRow(format!(
                "line {line_no} is not a task line; the row is stale"
            ))
        })?;
    if changed {
        body.set_task_line_content(line_no, updated);
    }
    Ok(InlineEditOutcome {
        key: key.to_string(),
        changed,
        previous_value,
        new_value,
        line_description: Some(line_description),
        target: PropertyTarget::InlineTask,
    })
}
