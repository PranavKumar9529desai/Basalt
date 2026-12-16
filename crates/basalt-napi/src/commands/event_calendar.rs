//! Calendar note commands: marker-authoritative read/write of
//! `calendar-plugin: calendar` `.md` notes through the `basalt-calendar`
//! crate (kanban `commands/kanban.rs` shape).

use serde::Serialize;

use super::args::ExpectedRev;
use super::common::{resolve_parent_dir, resolve_vault_path, write_markdown_note};
use crate::app_state::AppState;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{CommitRequest, IndexPolicy};
use crate::error::{AppError, AppResult};
use basalt_calendar::{
    is_calendar_content, parse_calendar, preserve_unknown_lines, serialize_calendar,
    validate_calendar_model, CalendarError, CalendarModel,
};
use basalt_vault::asset_index::compute_md5;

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

/// Calendar model plus the MD5 revision its save CAS compares against.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct ReadCalendarWithRevResult {
    pub model: CalendarModel,
    pub rev: String,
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

/// Read a calendar together with the MD5 revision of its disk bytes, in one
/// read, so the revision always describes the returned model.
#[must_use]
pub fn read_calendar_with_rev(
    path: String,
    state: &AppState,
) -> AppResult<ReadCalendarWithRevResult> {
    let abs = resolve_vault_path(&path, state)?;
    let bytes = std::fs::read(&abs)
        .map_err(|e| AppError::Io(format!("failed to read calendar: {e}")))?;
    let rev = compute_md5(&bytes);
    let content = String::from_utf8(bytes)
        .map_err(|e| AppError::Io(format!("failed to read calendar: {e}")))?;
    Ok(ReadCalendarWithRevResult {
        model: parse_calendar(&content)?,
        rev,
    })
}

/// Serialize the calendar model and write it atomically to disk under the
/// CAS expectation the caller loaded with, synchronizing vault cache and
/// search index. Never lets a calendar overwrite a plain note. Returns the
/// MD5 revision of the written bytes.
#[must_use]
pub fn save_calendar(
    path: String,
    model: CalendarModel,
    expected: ExpectedRev,
    force: bool,
    state: &AppState,
) -> AppResult<String> {
    save_calendar_impl(&path, model, &expected, force, state)
}

fn save_calendar_impl(
    path: &str,
    mut model: CalendarModel,
    expected: &ExpectedRev,
    force: bool,
    state: &AppState,
) -> AppResult<String> {
    let abs = resolve_vault_path(path, state)?;
    let session = state.session()?;
    let lock = session.note_write_lock(&abs);
    let st = WriteState::from_session(&session);
    // The lane's single disk read is shared by the CAS compare and the
    // marker / unknown-lines guards in `prepare`, all under the per-path
    // write lock.
    let outcome = st.commit(
        &lock,
        CommitRequest::new(abs, expected.clone(), force, IndexPolicy::Note)
            .recovery(crate::commands::recovery::REASON_EDITED)
            .noun("calendar"),
        move |existing| {
            let existing_text = existing.and_then(|bytes| std::str::from_utf8(bytes).ok());
            if !existing_text.map(is_calendar_content).unwrap_or(true) {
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
            // `raw_lines` never crosses IPC; re-attach from the lane's read
            // of the previous bytes so leaf edits can't drop ATTENDEE/RRULE.
            let mut model = model;
            if let Some(prev) = existing_text {
                preserve_unknown_lines(&mut model, prev);
            }
            Ok(serialize_calendar(&model))
        },
    )?;
    Ok(outcome.rev)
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
        let err = save_calendar_impl(&rel, model, &ExpectedRev::Blind, false, &state)
            .expect_err("must refuse");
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
        let err = save_calendar_impl(&rel, model, &ExpectedRev::Blind, false, &state)
            .expect_err("must refuse");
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
        save_calendar_impl("events.md", model.clone(), &ExpectedRev::Blind, false, &state)
            .unwrap();

        let saved = std::fs::read_to_string(&abs).unwrap();
        assert!(saved.contains("DTSTART:20260926T154500"));
        assert!(saved.contains("ATTENDEE:mailto:a@x.com"));
        assert!(saved.contains("ATTENDEE:mailto:b@x.com"));
        assert!(saved.contains("BEGIN:VALARM"));

        model.events[0].start = "bad".to_string();
        let err = save_calendar_impl("events.md", model, &ExpectedRev::Blind, false, &state)
            .expect_err("must reject");
        assert!(matches!(err, AppError::Validation(_)));
    }

    #[test]
    fn read_with_rev_and_save_cas_conflict_on_stale_and_absent_and_force_overwrites() {
        let (root, state) = temp_vault();
        let abs = root.join("events.md");
        std::fs::write(&abs, CAL).unwrap();

        let loaded = read_calendar_with_rev("events.md".to_string(), &state).unwrap();
        assert_eq!(loaded.rev, compute_md5(CAL.as_bytes()));
        assert_eq!(loaded.model.events[0].title, "Team sync");

        let mut mine = loaded.model.clone();
        mine.events[0].title = "Mine".to_string();
        let session = state.session().unwrap();
        let body_before = session.body_revision();
        let rev1 = save_calendar_impl(
            "events.md",
            mine.clone(),
            &ExpectedRev::Rev(loaded.rev.clone()),
            false,
            &state,
        )
        .expect("matching CAS save");
        assert_eq!(rev1, compute_md5(std::fs::read(&abs).unwrap().as_slice()));
        // Lane contract: stamp row + body-revision bump on the save.
        assert_eq!(session.body_revision(), body_before + 1);
        let stamps_after_save = crate::core::write_choke::resolve_or_open_vault_db(
            &session.vault_db,
            &root,
        )
        .expect("db opens")
        .get_all_stamps()
        .unwrap();
        assert_eq!(
            stamps_after_save.get("events.md"),
            basalt_vault::indexer::file_stamp(&abs).as_ref()
        );

        // External write between load and save: stale rev conflicts and the
        // external bytes survive untouched.
        std::fs::write(&abs, CAL).unwrap();
        let err = save_calendar_impl(
            "events.md",
            mine.clone(),
            &ExpectedRev::Rev(rev1.clone()),
            false,
            &state,
        )
        .expect_err("stale rev must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), CAL);
        // Conflict leaves stamp row and body revision untouched.
        assert_eq!(session.body_revision(), body_before + 1);
        assert_eq!(
            crate::core::write_choke::resolve_or_open_vault_db(&session.vault_db, &root)
                .unwrap()
                .get_all_stamps()
                .unwrap()
                .get("events.md"),
            stamps_after_save.get("events.md")
        );

        let err = save_calendar_impl(
            "events.md",
            mine.clone(),
            &ExpectedRev::Absent,
            false,
            &state,
        )
        .expect_err("expected-absent must conflict when file exists");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert_eq!(std::fs::read_to_string(&abs).unwrap(), CAL);

        save_calendar_impl(
            "events.md",
            mine.clone(),
            &ExpectedRev::Rev("deadbeef".to_string()),
            true,
            &state,
        )
        .expect("forced save overwrites");
        assert!(std::fs::read_to_string(&abs).unwrap().contains("Mine"));

        std::fs::remove_file(&abs).unwrap();
        let err = save_calendar_impl(
            "events.md",
            mine.clone(),
            &ExpectedRev::Rev(rev1),
            false,
            &state,
        )
        .expect_err("deleted file must conflict");
        assert!(matches!(err, AppError::Conflict(_)), "{err}");
        assert!(!abs.exists());

        save_calendar_impl("events.md", mine, &ExpectedRev::Absent, false, &state)
            .expect("expected-absent creates a missing file");
        assert!(abs.exists());
    }
}
