//! Calendar note commands: marker-authoritative read/write of
//! `calendar-plugin: calendar` `.md` notes through the `basalt-calendar`
//! crate (kanban `commands/kanban.rs` shape).

use serde::Serialize;

use super::common::atomic_write_file;
use super::common::{
    canonical_vault_path, index_upsert, register_self_writes, resolve_parent_dir,
    resolve_vault_path, rollback_self_write, write_markdown_note,
};
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use basalt_calendar::{
    is_calendar_content, parse_calendar, preserve_unknown_lines, serialize_calendar,
    validate_calendar_model, CalendarError, CalendarModel,
};
use basalt_types::VaultPath;

impl From<CalendarError> for AppError {
    fn from(err: CalendarError) -> Self {
        match err {
            CalendarError::MissingFrontmatter
            | CalendarError::UnterminatedFrontmatter
            | CalendarError::MissingMarker => Self::Validation(
                "not a calendar (missing the calendar-plugin marker)".to_string(),
            ),
            other => Self::Validation(other.to_string()),
        }
    }
}

/// Parse calendar text into the structured model without touching disk.
///
/// Used by surfaces that already hold the file text (search preview) so events
/// come from the same parser as the leaf, with no second file read.
pub fn parse_calendar_content(content: String) -> AppResult<CalendarModel> {
    parse_calendar(&content).map_err(Into::into)
}

#[derive(Serialize, ts_rs::TS)]
pub struct CreateCalendarResult {
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

/// Read a calendar note from disk as the structured model. Classification is
/// marker-authoritative: a renamed `.md` calendar opens here, a plain note is
/// rejected even at a calendar-looking path.
pub fn read_calendar(path: String, state: &AppState) -> AppResult<CalendarModel> {
    read_calendar_impl(&path, state)
}

fn read_calendar_impl(path: &str, state: &AppState) -> AppResult<CalendarModel> {
    let abs = resolve_vault_path(path, state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read calendar: {e}")))?;
    Ok(parse_calendar(&content)?)
}

/// Serialize the calendar model and write it atomically to disk,
/// synchronizing vault cache and search index. Never lets a calendar
/// overwrite a plain note.
pub fn save_calendar(path: String, model: CalendarModel, state: &AppState) -> AppResult<()> {
    save_calendar_impl(&path, model, state)
}

fn save_calendar_impl(path: &str, mut model: CalendarModel, state: &AppState) -> AppResult<()> {
    let abs = resolve_vault_path(path, state)?;

    let existing = std::fs::read_to_string(&abs).ok();
    let allowed = existing.as_deref().map(is_calendar_content).unwrap_or(true);
    if !allowed {
        return Err(AppError::Validation(
            "not a calendar (missing the calendar-plugin marker)".to_string(),
        ));
    }
    if !model.has_calendar_marker() {
        return Err(AppError::Validation(
            "refusing to save a non-calendar model over a calendar note".to_string(),
        ));
    }
    validate_calendar_model(&model)
        .map_err(|e| AppError::Validation(format!("invalid calendar model: {e}")))?;

    // `raw_lines` never crosses IPC; re-attach from disk so leaf edits can't
    // drop ATTENDEE/RRULE.
    if let Some(prev) = existing.as_deref() {
        preserve_unknown_lines(&mut model, prev);
    }
    let content = serialize_calendar(&model);

    register_self_writes(state, std::slice::from_ref(&abs));
    if let Err(e) = atomic_write_file(&abs, &content) {
        rollback_self_write(state, &abs);
        return Err(AppError::Io(format!("failed to write calendar: {e}")));
    }

    let vault_root = canonical_vault_path(state)?;
    let relative_path = match VaultPath::new(path) {
        Ok(v) => v.into_inner(),
        Err(_) => VaultPath::from_fs_path(&vault_root, &abs)
            .map(|v| v.into_inner())
            .unwrap_or_else(|_| path.to_string()),
    };
    let session = state.session()?;
    let meta = {
        let mut vault = session.vault.write();
        vault.add_note(&relative_path, &content);
        vault.metadata(&relative_path).cloned()
    };
    index_upsert(state, &relative_path, &content);
    if let Some(m) = meta {
        state.sync_note_to_db(&relative_path, &abs, &m);
    }
    if let Some(error) = crate::commands::recovery::capture_recovery_version(
        state,
        &relative_path,
        &content,
        crate::commands::recovery::REASON_EDITED,
    )
    .err()
    {
        eprintln!("[recovery] failed to capture {relative_path}: {error}");
    }
    Ok(())
}

/// Create a new untitled calendar (`Untitled.md`, `Untitled 1.md`, …) under
/// the given parent directory (`Calendars/` by convention), with the canonical
/// marker + empty `VCALENDAR` shell.
pub fn create_untitled_calendar(
    parent: Option<String>,
    state: &AppState,
) -> AppResult<CreateCalendarResult> {
    create_untitled_calendar_impl(parent.as_deref(), state)
}

fn create_untitled_calendar_impl(
    parent: Option<&str>,
    state: &AppState,
) -> AppResult<CreateCalendarResult> {
    let session = state.session()?;
    let vault_root = session.path.clone();

    // No parent given → `Calendars/` (created on demand like kanban parents).
    let parent_dir = resolve_parent_dir(&vault_root, Some(parent.unwrap_or("Calendars")))?;

    for i in 0u32..=99 {
        let name = if i == 0 {
            "Untitled".to_string()
        } else {
            format!("Untitled {i}")
        };

        let file_path = parent_dir.join(format!("{name}.md"));
        if file_path.exists() {
            continue;
        }

        let (rel_path, clean_name) = write_markdown_note(
            state,
            &parent_dir,
            &name,
            &basalt_calendar::create_untitled_calendar(),
        )?;
        return Ok(CreateCalendarResult {
            path: rel_path,
            name: clean_name,
        });
    }

    Err(AppError::Other(
        "too many untitled calendars (Untitled through Untitled 99 all exist)".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use super::super::common::tests::temp_vault;
    use super::*;
    use basalt_calendar::is_calendar_content;

    const CAL: &str = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:1\nDTSTART:20260926T100000\nSUMMARY:Team sync\nEND:VEVENT\nEND:VCALENDAR\n```\n";

    #[test]
    fn read_rejects_plain_notes() {
        let (root, state) = temp_vault();
        let abs = root.join("plain.md");
        std::fs::write(&abs, "# Just a note\n").unwrap();
        let rel = abs.to_string_lossy().to_string();
        let err = read_calendar_impl(&rel, &state).expect_err("must reject");
        assert!(matches!(err, AppError::Validation(_)));
    }

    #[test]
    fn save_refuses_cross_kind_overwrite() {
        let (root, state) = temp_vault();
        let abs = root.join("plain.md");
        std::fs::write(&abs, "# Just a note\n").unwrap();
        let model = parse_calendar(CAL).unwrap();
        let rel = abs.to_string_lossy().to_string();
        let err = save_calendar_impl(&rel, model, &state).expect_err("must refuse");
        assert!(matches!(err, AppError::Validation(_)));
    }

    #[test]
    fn save_rejects_non_calendar_model() {
        let (root, state) = temp_vault();
        let abs = root.join("events.md");
        std::fs::write(&abs, CAL).unwrap();
        let mut model = parse_calendar(CAL).unwrap();
        model.frontmatter = Some("---\ncssclass: note\n---\n".to_string());
        let rel = abs.to_string_lossy().to_string();
        let err = save_calendar_impl(&rel, model, &state).expect_err("must refuse");
        assert!(matches!(err, AppError::Validation(_)));
    }
    #[test]
    fn untitled_defaults_to_calendars_folder_with_numbering() {
        let (root, state) = temp_vault();
        let first = create_untitled_calendar_impl(None, &state).expect("first create");
        assert_eq!(first.path, "Calendars/Untitled.md");
        assert!(is_calendar_content(
            &std::fs::read_to_string(root.join(&first.path)).unwrap()
        ));
        let second = create_untitled_calendar_impl(None, &state).expect("second create");
        assert_eq!(second.path, "Calendars/Untitled 1.md");
    }

    #[test]
    fn save_preserves_valarm_and_rejects_invalid_timestamp() {
        let (root, state) = temp_vault();
        let abs = root.join("events.md");
        let note = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nDTSTART:20260926T100000\nSUMMARY:Sync\nATTENDEE:mailto:a@x.com\nATTENDEE:mailto:b@x.com\nBEGIN:VALARM\nACTION:DISPLAY\nDESCRIPTION:Ping\nEND:VALARM\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        std::fs::write(&abs, note).unwrap();

        let mut model = read_calendar_impl("events.md", &state).unwrap();
        model.events[0].start = "2026-09-26T15:45".to_string();
        save_calendar_impl("events.md", model.clone(), &state).unwrap();

        let saved = std::fs::read_to_string(&abs).unwrap();
        assert!(saved.contains("DTSTART:20260926T154500"));
        assert!(saved.contains("ATTENDEE:mailto:a@x.com"));
        assert!(saved.contains("ATTENDEE:mailto:b@x.com"));
        assert!(saved.contains("BEGIN:VALARM"));

        model.events[0].start = "bad".to_string();
        let err = save_calendar_impl("events.md", model, &state).expect_err("must reject");
        assert!(matches!(err, AppError::Validation(_)));
    }
}
