//! Calendar note commands: marker-authoritative read/write of
//! `calendar-plugin: calendar` `.md` notes through the `basalt-calendar`
//! crate (kanban `commands/kanban.rs` shape).

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use basalt_calendar::{
    is_calendar_content, parse_calendar, parse_vevents, preserve_unknown_lines, serialize_calendar,
    wrap_raw_vcalendar, CalendarModel,
};
use super::common::{
    index_upsert, register_self_writes, resolve_parent_dir, resolve_vault_path, write_markdown_note,
};
use super::kanban::atomic_write_file;
use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
#[derive(Serialize)]
pub struct CreateCalendarResult {
    pub path: String,
    /// Display name (filename without extension).
    pub name: String,
}

/// Read a calendar note from disk as the structured model. Classification is
/// marker-authoritative: a renamed `.md` calendar opens here, a plain note is
/// rejected even at a calendar-looking path.
#[tauri::command]
pub fn read_calendar(path: String, state: State<AppState>) -> AppResult<CalendarModel> {
    read_calendar_impl(&path, state.inner())
}

fn read_calendar_impl(path: &str, state: &AppState) -> AppResult<CalendarModel> {
    let abs = resolve_vault_path(path, state)?;
    let content = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read calendar: {e}")))?;
    if !is_calendar_content(&content) {
        return Err(AppError::Validation(
            "not a calendar (missing the calendar-plugin marker)".to_string(),
        ));
    }
    parse_calendar(&content).map_err(|e| {
        AppError::Validation(format!("calendar did not parse structurally: {e:?}"))
    })
}

/// Serialize the calendar model and write it atomically to disk,
/// synchronizing vault cache and search index. Never lets a calendar
/// overwrite a plain note.
#[tauri::command]
pub fn save_calendar(path: String, model: CalendarModel, state: State<AppState>) -> AppResult<()> {
    save_calendar_impl(&path, model, state.inner())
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

    // `raw_lines` never crosses IPC; re-attach from disk so leaf edits can't
    // drop ATTENDEE/RRULE.
    if let Some(prev) = existing.as_deref() {
        preserve_unknown_lines(&mut model, prev);
    }
    let content = serialize_calendar(&model);

    register_self_writes(state, std::slice::from_ref(&abs));
    if let Err(e) = atomic_write_file(&abs, &content) {
        if let Ok(mut guard) = state.self_writes.lock() {
            guard.remove(&abs);
        }
        return Err(AppError::Io(format!("failed to write calendar: {e}")));
    }

    let abs_str = abs.to_string_lossy().to_string();
    {
        let mut vault = state
            .vault
            .write()
            .map_err(|_| AppError::LockPoisoned("vault"))?;
        vault.add_note(&abs_str, &content);
    }
    index_upsert(state, &abs_str, &content);

    Ok(())
}

/// Create a new untitled calendar (`Untitled.md`, `Untitled 1.md`, …) under
/// the given parent directory (`Calendars/` by convention), with the canonical
/// marker + empty `VCALENDAR` shell.
#[tauri::command]
pub fn create_untitled_calendar(
    parent: Option<String>,
    state: State<AppState>,
) -> AppResult<CreateCalendarResult> {
    create_untitled_calendar_impl(parent.as_deref(), state.inner())
}

fn create_untitled_calendar_impl(
    parent: Option<&str>,
    state: &AppState,
) -> AppResult<CreateCalendarResult> {
    let vault_path_str = state
        .vault_path
        .read()
        .map_err(|_| AppError::LockPoisoned("vault path"))?
        .clone()
        .ok_or(AppError::NoVault)?;

    let vault_root = PathBuf::from(&vault_path_str)
        .canonicalize()
        .map_err(AppError::InvalidVaultPath)?;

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

        let (abs_path, clean_name) = write_markdown_note(
            state,
            &parent_dir,
            &name,
            &basalt_calendar::create_untitled_calendar(),
        )?;
        return Ok(CreateCalendarResult {
            path: abs_path.to_string_lossy().to_string(),
            name: clean_name,
        });
    }

    Err(AppError::Other(
        "too many untitled calendars (Untitled through Untitled 99 all exist)".to_string(),
    ))
}

/// Explicit-only migration: read an `.ics` asset path, parse its raw
/// `VCALENDAR`, and wrap it into a marker `.md` note next to it. Never runs
/// automatically — old vault `Calendars/*.ics` files stay plain assets until
/// the user converts them.
#[tauri::command]
pub fn import_calendar(path: String, state: State<AppState>) -> AppResult<CreateCalendarResult> {
    import_calendar_impl(&path, state.inner())
}

fn import_calendar_impl(path: &str, state: &AppState) -> AppResult<CreateCalendarResult> {
    let abs = resolve_vault_path(path, state)?;
    if abs
        .extension()
        .and_then(|e| e.to_str())
        .is_none_or(|e| !e.eq_ignore_ascii_case("ics"))
    {
        return Err(AppError::Validation("not an .ics file".to_string()));
    }
    let raw = std::fs::read_to_string(&abs)
        .map_err(|e| AppError::Io(format!("failed to read .ics file: {e}")))?;
    // Validate before wrapping: garbage in, validation error out.
    if parse_vevents(&raw).is_empty()
        && !(raw.contains("BEGIN:VCALENDAR") && raw.contains("END:VCALENDAR"))
    {
        return Err(AppError::Validation(
            "no parseable VCALENDAR content found".to_string(),
        ));
    }
    let content = wrap_raw_vcalendar(&raw);

    let parent_dir = abs.parent().map(Path::to_path_buf).ok_or(AppError::NoVault)?;
    let stem = abs
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .to_string();
    let base = if stem.is_empty() { "Untitled".to_string() } else { stem };
    for i in 0u32..=99 {
        let stem = if i == 0 {
            base.clone()
        } else {
            format!("{base} {i}")
        };
        let name = format!("{stem}.md");
        let file_path = parent_dir.join(&name);
        if file_path.exists() {
            continue;
        }
        let (abs_path, clean_name) = write_markdown_note(state, &parent_dir, &name, &content)?;
        return Ok(CreateCalendarResult {
            path: abs_path.to_string_lossy().to_string(),
            name: clean_name,
        });
    }

    Err(AppError::Other(
        "too many converted calendars (stem through stem 99 all exist)".to_string(),
    ))
}
#[cfg(test)]
mod tests {
    use super::super::common::tests::temp_vault;
    use super::*;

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
    fn import_converts_ics_to_marker_note() {
        let (root, state) = temp_vault();
        let ics = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:x\nDTSTART:20260926T100000\nSUMMARY:Imported\nEND:VEVENT\nEND:VCALENDAR\n";
        std::fs::write(root.join("team.ics"), ics).unwrap();
        let rel = root.join("team.ics").to_string_lossy().to_string();
        let out = import_calendar_impl(&rel, &state).expect("import must convert");
        let content = std::fs::read_to_string(&out.path).unwrap();
        assert!(content.contains("calendar-plugin: calendar"));
        assert!(content.contains("SUMMARY:Imported"));
    }

    #[test]
    fn untitled_defaults_to_calendars_folder_with_numbering() {
        let (_root, state) = temp_vault();
        let first = create_untitled_calendar_impl(None, &state).expect("first create");
        assert!(first.path.ends_with("Calendars/Untitled.md"));
        assert!(is_calendar_content(&std::fs::read_to_string(&first.path).unwrap()));
        let second = create_untitled_calendar_impl(None, &state).expect("second create");
        assert!(second.path.ends_with("Calendars/Untitled 1.md"));
    }
}
