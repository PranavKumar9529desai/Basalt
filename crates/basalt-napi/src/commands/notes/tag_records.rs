//! Tag record commands: the persisted per-tag data (color, display casing,
//! description, pin). Keys are canonicalized here so a record can never point
//! at a spelling the index does not use (ADR-108).

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::host::State;
use crate::workspace::{TagRecord, TagRecordPatch};

fn workspace_db(
    state: &State<AppState>,
) -> AppResult<crate::workspace::WorkspaceDb> {
    state
        .current_workspace_db()
        .ok_or_else(|| AppError::Other("workspace database unavailable".to_string()))
}

pub fn get_tag_records(state: State<AppState>) -> AppResult<Vec<TagRecord>> {
    let _session = state.session()?;
    let db = workspace_db(&state)?;
    let mut records = db
        .load_tag_records()
        .map_err(|error| AppError::Other(error.to_string()))?;
    records.sort_by(|a, b| a.key.cmp(&b.key));
    Ok(records)
}

/// A color reaches a stylesheet, so only the two documented shapes are stored:
/// a hex literal or a `--sat-*` token reference.
fn validate_color(color: &str) -> AppResult<()> {
    let hex = color.strip_prefix('#').is_some_and(|rest| {
        matches!(rest.len(), 3 | 4 | 6 | 8) && rest.bytes().all(|b| b.is_ascii_hexdigit())
    });
    let token = color
        .strip_prefix("var(--sat-")
        .and_then(|rest| rest.strip_suffix(')'))
        .is_some_and(|name| {
            !name.is_empty()
                && name
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        });
    if hex || token {
        Ok(())
    } else {
        Err(AppError::Validation(
            "tag color must be a hex literal or a --sat-* token".to_string(),
        ))
    }
}

pub fn set_tag_record(patch: TagRecordPatch, state: State<AppState>) -> AppResult<TagRecord> {
    let _session = state.session()?;
    if let Some(Some(color)) = &patch.color {
        validate_color(color)?;
    }
    let canonical = basalt_types::TagKey::parse(&patch.key)
        .map_err(|error| AppError::Validation(error.to_string()))?;
    let patch = TagRecordPatch {
        key: canonical.as_str().to_string(),
        ..patch
    };
    let db = workspace_db(&state)?;
    db.set_tag_record(&patch)
        .map_err(|error| AppError::Other(error.to_string()))
}
