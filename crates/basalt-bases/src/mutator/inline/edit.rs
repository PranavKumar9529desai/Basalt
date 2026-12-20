//! Inline-field byte-range edit planning and rewrite application.

use std::ops::Range;

use basalt_parser::{recognize_task_line, InlineFieldForm, InlineFieldMatch};
use basalt_types::{inline_str_to_typed, split_line_ending, TypedValue};

use super::super::frontmatter::detect_newline;
use super::super::{line_span, MutatorError, NotePropertyEdit, PropertyMutationOp};
use super::{
    apply_text_edits, filter_inline_occurrences, format_inline_token, inline_occurrences,
    inline_projected_value, normalize_inline_scalar, removal_edit_for, task_line_description_after,
    task_line_inline_occurrences, validate_inline_key_for_write, InlineSurface,
};

fn leading_indent(line: &str) -> &str {
    let trimmed = line.trim_start_matches([' ', '\t']);
    &line[..line.len() - trimmed.len()]
}

fn line_ending_or_detected<'a>(input: &'a str, line: &str) -> &'a str {
    match split_line_ending(line).1 {
        "\r\n" => "\r\n",
        "\n" => "\n",
        _ => detect_newline(input),
    }
}

fn append_bare_inline_field(input: &str, key: &str, token: &str) -> Result<String, MutatorError> {
    validate_inline_key_for_write(key)?;
    let line = format!("{key}:: {token}");
    let nl = detect_newline(input);
    if input.is_empty() {
        Ok(line)
    } else if input.ends_with('\n') {
        Ok(format!("{input}{line}{nl}"))
    } else {
        Ok(format!("{input}{nl}{line}"))
    }
}

fn append_after_line_edit(
    input: &str,
    occurrence: &InlineFieldMatch,
    token: &str,
) -> (Range<usize>, String) {
    let line = &input[occurrence.line_range.clone()];
    let nl = line_ending_or_detected(input, line);
    let indent = leading_indent(line);
    let new_line = format!("{indent}{}:: {token}", occurrence.raw_key);
    if line.ends_with('\n') {
        (
            occurrence.line_range.end..occurrence.line_range.end,
            format!("{new_line}{nl}"),
        )
    } else {
        (
            occurrence.line_range.end..occurrence.line_range.end,
            format!("{nl}{new_line}"),
        )
    }
}

fn append_inline_field_to_task_line(
    input: &str,
    line_no: u32,
    key: &str,
    token: &str,
) -> Result<String, MutatorError> {
    validate_inline_key_for_write(key)?;
    let span = line_span(input, line_no).ok_or_else(|| {
        MutatorError::StaleRow(format!("task row line {line_no} is out of range"))
    })?;
    let raw = &input[span.clone()];
    let (line_text, ending) = split_line_ending(raw);
    let checkbox = recognize_task_line(line_text).ok_or_else(|| {
        MutatorError::StaleRow(format!(
            "line {line_no} is not a task line; the row is stale"
        ))
    })?;
    let content = &line_text[checkbox.content_start..];
    let new_line = if content.trim().is_empty() {
        format!("{} {key}:: {token}", &line_text[..checkbox.content_start])
    } else {
        let separator = if content.chars().last().is_some_and(char::is_whitespace) {
            ""
        } else {
            " "
        };
        format!("{line_text}{separator}[{key}:: {token}]")
    };
    let mut out = String::with_capacity(input.len() + new_line.len());
    out.push_str(&input[..span.start]);
    out.push_str(&new_line);
    out.push_str(ending);
    out.push_str(&input[span.end..]);
    Ok(out)
}

fn append_task_line_inline_edit(
    input: &str,
    occurrence: &InlineFieldMatch,
    token: &str,
) -> Result<(Range<usize>, String), MutatorError> {
    validate_inline_key_for_write(&occurrence.raw_key)?;
    let line = &input[occurrence.line_range.clone()];
    let (line_text, _) = split_line_ending(line);
    match occurrence.form {
        InlineFieldForm::Bare => {
            // A task line has no second line scoped to the task, so turn the
            // existing bare field into a delimited occurrence and append the
            // new value beside it on the same line.
            let original = &input[occurrence.token_range.clone()];
            let leading_len = original.len() - original.trim_start_matches([' ', '\t']).len();
            let trailing_start = original.trim_end_matches([' ', '\t']).len();
            let pair = format!(
                "[{}:: {}] [{}:: {token}]",
                occurrence.raw_key, occurrence.value, occurrence.raw_key
            );
            Ok((
                occurrence.token_range.clone(),
                format!(
                    "{}{pair}{}",
                    &original[..leading_len],
                    &original[trailing_start..]
                ),
            ))
        }
        InlineFieldForm::Bracket | InlineFieldForm::Parenthesis => {
            let separator = if line_text.chars().last().is_some_and(char::is_whitespace) {
                ""
            } else {
                " "
            };
            let field = if occurrence.form == InlineFieldForm::Bracket {
                format!("[{}:: {token}]", occurrence.raw_key)
            } else {
                format!("({}:: {token})", occurrence.raw_key)
            };
            let position = occurrence.line_range.start + line_text.len();
            Ok((position..position, format!("{separator}{field}")))
        }
    }
}

fn finish_inline_edit(
    input: &str,
    updated: String,
    key: &str,
    previous_value: Option<TypedValue>,
    surface: InlineSurface,
) -> Result<NotePropertyEdit, MutatorError> {
    let changed = updated != input;
    let new_value = if changed {
        match surface {
            InlineSurface::File => inline_projected_value(&inline_occurrences(&updated, key)),
            InlineSurface::Task { line_no } => {
                let occurrences = task_line_inline_occurrences(&updated, line_no)?;
                inline_projected_value(&filter_inline_occurrences(occurrences, key))
            }
        }
    } else {
        previous_value.clone()
    };
    let line_description = match surface {
        InlineSurface::File => None,
        InlineSurface::Task { line_no } => Some(task_line_description_after(&updated, line_no)?),
    };
    Ok(NotePropertyEdit {
        key: key.to_string(),
        content: updated,
        changed,
        previous_value,
        new_value,
        line_description,
        read_only_body_tags: Vec::new(),
        target: Some(surface.target()),
    })
}

enum InlineChange {
    NoChange,
    Replace(String),
    Edits(Vec<(Range<usize>, String)>),
}

fn apply_inline_change(input: &str, change: InlineChange) -> String {
    match change {
        InlineChange::NoChange => input.to_string(),
        InlineChange::Replace(updated) => updated,
        InlineChange::Edits(edits) if edits.is_empty() => input.to_string(),
        InlineChange::Edits(edits) => apply_text_edits(input, edits),
    }
}

fn set_inline_change(
    input: &str,
    occurrences: &[InlineFieldMatch],
    key: &str,
    value: &TypedValue,
    surface: InlineSurface,
) -> Result<InlineChange, MutatorError> {
    let Some(normalized) = normalize_inline_scalar(value, true)? else {
        return Ok(InlineChange::Edits(
            occurrences
                .iter()
                .map(|occurrence| removal_edit_for(input, occurrence))
                .collect(),
        ));
    };
    let token = format_inline_token(&normalized)?;
    if occurrences.is_empty() {
        let updated = match surface {
            InlineSurface::File => append_bare_inline_field(input, key, &token)?,
            InlineSurface::Task { line_no } => {
                append_inline_field_to_task_line(input, line_no, key, &token)?
            }
        };
        return Ok(InlineChange::Replace(updated));
    }
    let mut edits: Vec<(Range<usize>, String)> = Vec::with_capacity(occurrences.len());
    edits.push((occurrences[0].value_range.clone(), token));
    for occurrence in occurrences.iter().skip(1) {
        edits.push(removal_edit_for(input, occurrence));
    }
    Ok(InlineChange::Edits(edits))
}

fn inline_value_matches(
    occurrence: &InlineFieldMatch,
    token: &str,
    normalized: &TypedValue,
) -> bool {
    occurrence.value == token || inline_str_to_typed(&occurrence.value) == *normalized
}

fn list_add_inline_change(
    input: &str,
    occurrences: &[InlineFieldMatch],
    key: &str,
    item: &TypedValue,
    surface: InlineSurface,
) -> Result<InlineChange, MutatorError> {
    let Some(normalized) = normalize_inline_scalar(item, false)? else {
        return Ok(InlineChange::NoChange);
    };
    let token = format_inline_token(&normalized)?;
    let token_value = inline_str_to_typed(&token);
    if occurrences
        .iter()
        .any(|occurrence| inline_value_matches(occurrence, &token, &token_value))
    {
        return Ok(InlineChange::NoChange);
    }
    if let Some(last) = occurrences.last() {
        let edit = match surface {
            InlineSurface::File => append_after_line_edit(input, last, &token),
            InlineSurface::Task { .. } => append_task_line_inline_edit(input, last, &token)?,
        };
        return Ok(InlineChange::Edits(vec![edit]));
    }
    let updated = match surface {
        InlineSurface::File => append_bare_inline_field(input, key, &token)?,
        InlineSurface::Task { line_no } => {
            append_inline_field_to_task_line(input, line_no, key, &token)?
        }
    };
    Ok(InlineChange::Replace(updated))
}

fn list_remove_inline_change(
    input: &str,
    occurrences: &[InlineFieldMatch],
    item: &TypedValue,
) -> Result<InlineChange, MutatorError> {
    let Some(normalized) = normalize_inline_scalar(item, false)? else {
        return Ok(InlineChange::NoChange);
    };
    let token = format_inline_token(&normalized)?;
    let normalized_value = inline_str_to_typed(&token);
    let edits: Vec<(Range<usize>, String)> = occurrences
        .iter()
        .filter(|occurrence| {
            inline_value_matches(occurrence, &token, &normalized)
                || inline_str_to_typed(&occurrence.value) == normalized_value
        })
        .map(|occurrence| removal_edit_for(input, occurrence))
        .collect();
    if edits.is_empty() {
        Ok(InlineChange::NoChange)
    } else {
        Ok(InlineChange::Edits(edits))
    }
}

pub(crate) fn mutate_inline_field_occurrences(
    input: &str,
    occurrences: Vec<InlineFieldMatch>,
    key: &str,
    op: &PropertyMutationOp,
    surface: InlineSurface,
) -> Result<NotePropertyEdit, MutatorError> {
    let previous_value = inline_projected_value(&occurrences);
    let change = match op {
        PropertyMutationOp::Set { value } => {
            set_inline_change(input, &occurrences, key, value, surface)?
        }
        PropertyMutationOp::Clear => InlineChange::Edits(
            occurrences
                .iter()
                .map(|occurrence| removal_edit_for(input, occurrence))
                .collect(),
        ),
        PropertyMutationOp::ListAdd { item } => {
            list_add_inline_change(input, &occurrences, key, item, surface)?
        }
        PropertyMutationOp::ListRemove { item } => {
            list_remove_inline_change(input, &occurrences, item)?
        }
    };
    let updated = apply_inline_change(input, change);
    finish_inline_edit(input, updated, key, previous_value, surface)
}
