//! Model → markdown serialization.
//!
//! Serialization is a pure verbatim concatenation of the pieces the parser
//! captured (frontmatter block, prefix, fenced `VCALENDAR` shell lines,
//! synthesized event blocks, suffix), so
//! `serialize_calendar(parse_calendar(x))` preserves every unknown line
//! (`ATTENDEE`, `RRULE`, shell content) in position. Line endings emit `\n`
//! unconditionally (the editor writes `\n` everywhere).

use crate::parse::{CalendarError, CalendarResult};
use crate::types::{CalendarEvent, CalendarModel};

fn escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('\n', "\\n")
        .replace(',', "\\,")
        .replace(';', "\\;")
}

fn is_valid_date_exact(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10
        || !b[0..4].iter().all(u8::is_ascii_digit)
        || b[4] != b'-'
        || !b[5..7].iter().all(u8::is_ascii_digit)
        || b[7] != b'-'
        || !b[8..10].iter().all(u8::is_ascii_digit)
    {
        return false;
    }
    let Ok(month) = s[5..7].parse::<u8>() else {
        return false;
    };
    let Ok(day) = s[8..10].parse::<u8>() else {
        return false;
    };
    (1..=12).contains(&month) && (1..=31).contains(&day)
}

fn is_valid_time_exact(s: &str) -> bool {
    let b = s.as_bytes();
    let ok_len = b.len() == 5 || (b.len() == 8 && b[5] == b':' && b[6..8].iter().all(u8::is_ascii_digit));
    if !ok_len
        || !b[0..2].iter().all(u8::is_ascii_digit)
        || b[2] != b':'
        || !b[3..5].iter().all(u8::is_ascii_digit)
    {
        return false;
    }
    let Ok(hour) = s[0..2].parse::<u8>() else {
        return false;
    };
    let Ok(min) = s[3..5].parse::<u8>() else {
        return false;
    };
    let sec = if b.len() == 8 {
        match s[6..8].parse::<u8>() {
            Ok(v) => v,
            Err(_) => return false,
        }
    } else {
        0
    };
    hour <= 23 && min <= 59 && sec <= 59
}

fn validate_iso_timestamp(iso: &str, all_day: bool) -> CalendarResult<()> {
    if all_day {
        if !is_valid_date_exact(iso) {
            return Err(CalendarError::InvalidTimestamp(iso.to_string()));
        }
        return Ok(());
    }
    if iso.len() == 10 {
        if !is_valid_date_exact(iso) {
            return Err(CalendarError::InvalidTimestamp(iso.to_string()));
        }
        return Ok(());
    }
    if iso.as_bytes().get(10) != Some(&b'T')
        || !is_valid_date_exact(&iso[..10])
        || !is_valid_time_exact(&iso[11..])
    {
        return Err(CalendarError::InvalidTimestamp(iso.to_string()));
    }
    Ok(())
}

/// Validate that every event's `start` and optional `end` timestamps are
/// well-formed ISO dates/datetimes before serializing to disk.
pub fn validate_calendar_model(model: &CalendarModel) -> CalendarResult<()> {
    for event in &model.events {
        validate_iso_timestamp(&event.start, event.all_day)?;
        if let Some(end) = &event.end {
            validate_iso_timestamp(end, event.all_day)?;
        }
    }
    Ok(())
}

/// ISO from the webview → floating local ICS value. Supports `YYYY-MM-DD`,
/// `YYYY-MM-DDTHH:MM`, and `YYYY-MM-DDTHH:MM:SS` cleanly.
fn from_iso(iso: &str, all_day: bool) -> String {
    let date = iso
        .get(0..10)
        .filter(|d| is_valid_date_exact(d))
        .unwrap_or("1970-01-01")
        .replace('-', "");
    if all_day {
        return date;
    }
    let time = if let Some(hms) = iso.get(11..19).filter(|t| is_valid_time_exact(t)) {
        hms.replace(':', "")
    } else if let Some(hm) = iso.get(11..16).filter(|t| is_valid_time_exact(t)) {
        format!("{}00", hm.replace(':', ""))
    } else {
        "000000".to_string()
    };
    format!("{date}T{time}")
}

/// Serialize a model back to markdown. Byte-identical to the input that
/// produced the model via [`crate::parse::parse_calendar`] when the input
/// used `\n` line endings.
pub fn serialize_calendar(model: &CalendarModel) -> String {
    let mut out = String::new();

    if let Some(fm) = &model.frontmatter {
        out.push_str(fm);
    }
    out.push_str(&model.prefix);
    out.push_str("```ics\n");
    out.push_str("BEGIN:VCALENDAR\n");
    for shell in &model.shell_lines {
        out.push_str(shell);
        out.push('\n');
    }
    write_events(&mut out, &model.events);
    out.push_str("END:VCALENDAR\n");
    out.push_str("```\n");
    out.push_str(&model.suffix);

    out
}

fn write_events(out: &mut String, events: &[CalendarEvent]) {
    for e in events {
        out.push_str("BEGIN:VEVENT\n");
        out.push_str(&format!("UID:{}\n", escape(&e.uid)));
        if e.all_day {
            out.push_str(&format!(
                "DTSTART;VALUE=DATE:{}\n",
                from_iso(&e.start, true)
            ));
            if let Some(end) = &e.end {
                out.push_str(&format!("DTEND;VALUE=DATE:{}\n", from_iso(end, true)));
            }
        } else {
            out.push_str(&format!("DTSTART:{}\n", from_iso(&e.start, false)));
            if let Some(end) = &e.end {
                out.push_str(&format!("DTEND:{}\n", from_iso(end, false)));
            }
        }
        if !e.title.is_empty() {
            out.push_str(&format!("SUMMARY:{}\n", escape(&e.title)));
        }
        if !e.description.is_empty() {
            out.push_str(&format!("DESCRIPTION:{}\n", escape(&e.description)));
        }
        if let Some(location) = &e.location {
            if !location.is_empty() {
                out.push_str(&format!("LOCATION:{}\n", escape(location)));
            }
        }
        if let Some(priority) = e.priority {
            if (1..=9).contains(&priority) {
                out.push_str(&format!("PRIORITY:{priority}\n"));
            }
        }
        if let Some(status) = &e.status {
            out.push_str(&format!("STATUS:{}\n", status));
        }
        if let Some(color) = &e.color {
            out.push_str(&format!("X-BASALT-COLOR:{}\n", color));
        }
        if let Some(linked_note) = &e.linked_note {
            if !linked_note.is_empty() {
                out.push_str(&format!("X-BASALT-NOTE:{}\n", escape(linked_note)));
            }
        }
        for raw in &e.raw_lines {
            out.push_str(raw);
            out.push('\n');
        }
        out.push_str("END:VEVENT\n");
    }
}

/// Re-attach unknown ICS lines (`ATTENDEE`, `RRULE`, …) from the note on
/// disk to the events the frontend sent back. `raw_lines` is `serde(skip)`,
/// so without this every leaf edit would silently drop them.
pub fn preserve_unknown_lines(model: &mut CalendarModel, existing: &str) {
    let Some(before) = crate::parse::parse_calendar(existing).ok() else {
        return;
    };
    for event in &mut model.events {
        if let Some(prev) = before.events.iter().find(|e| e.uid == event.uid) {
            event.raw_lines = prev.raw_lines.clone();
        }
    }
}

/// The new-calendar shell: marker frontmatter + empty `VCALENDAR` in a
/// fenced block, mirroring `create_untitled_board`.
pub fn create_untitled_calendar() -> String {
    "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Basalt//Calendar//EN\nEND:VCALENDAR\n```\n"
        .to_string()
}

/// Wrap raw imported `VCALENDAR` text into a marker `.md` note. The shell
/// lines of the import are preserved; only the markdown wrapper is new.
pub fn wrap_raw_vcalendar(raw: &str) -> String {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let unfolded = crate::vevent::unfold(&normalized);
    let has_shell = unfolded.iter().any(|l| l == "BEGIN:VCALENDAR")
        && unfolded.iter().any(|l| l == "END:VCALENDAR");
    let inner = if has_shell {
        normalized.trim().to_string()
    } else {
        format!(
            "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Basalt//Calendar//EN\n{}\nEND:VCALENDAR",
            normalized.trim()
        )
    };
    format!("---\ncalendar-plugin: calendar\n---\n\n```ics\n{inner}\n```\n")
}

/// Total ISO guards: short/malformed input never panics.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn from_iso_handles_16_char_and_19_char_datetimes() {
        assert_eq!(from_iso("2026", false), "19700101T000000");
        assert_eq!(from_iso("", true), "19700101");
        assert_eq!(from_iso("2026-09-26", true), "20260926");
        assert_eq!(from_iso("2026-09-26T14:30", false), "20260926T143000");
        assert_eq!(from_iso("2026-09-26T14:30:45", false), "20260926T143045");
    }

    #[test]
    fn validate_calendar_model_rejects_malformed_timestamps() {
        let mut model = crate::parse::parse_calendar(
            "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u1\nDTSTART:20260926T100000\nSUMMARY:Ok\nEND:VEVENT\nEND:VCALENDAR\n```\n",
        )
        .unwrap();
        assert!(validate_calendar_model(&model).is_ok());
        model.events[0].start = "not-a-date".to_string();
        assert!(matches!(
            validate_calendar_model(&model),
            Err(CalendarError::InvalidTimestamp(_))
        ));
        model.events[0].start = "2026-09-26T10:00:00trailing".to_string();
        assert!(matches!(
            validate_calendar_model(&model),
            Err(CalendarError::InvalidTimestamp(_))
        ));
        model.events[0].start = "2026-99-99T99:99".to_string();
        assert!(matches!(
            validate_calendar_model(&model),
            Err(CalendarError::InvalidTimestamp(_))
        ));
    }

    #[test]
    fn untitled_skeleton_has_marker_and_shell() {
        let skeleton = create_untitled_calendar();
        assert!(skeleton.contains("calendar-plugin: calendar"));
        assert!(skeleton.contains("BEGIN:VCALENDAR"));
        assert!(skeleton.contains("```ics"));
    }

    #[test]
    fn status_and_color_round_trip() {
        let note = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u1\nDTSTART:20260926T100000\nSUMMARY:Dentist\nSTATUS:COMPLETED\nX-BASALT-COLOR:teal\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        let model = crate::parse::parse_calendar(note).unwrap();
        assert_eq!(model.events[0].status.as_deref(), Some("COMPLETED"));
        assert_eq!(model.events[0].color.as_deref(), Some("teal"));
        let out = serialize_calendar(&model);
        assert!(out.contains("STATUS:COMPLETED"));
        assert!(out.contains("X-BASALT-COLOR:teal"));
        assert!(model.events[0].raw_lines.is_empty());
    }

    #[test]
    fn preserve_unknown_lines_restores_dropped_props() {
        let note = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u1\nDTSTART:20260926T100000\nSUMMARY:Standup\nRRULE:FREQ=WEEKLY\nATTENDEE:mailto:a@x.com\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        // The wire model has no raw_lines, so a leaf edit arrives without them.
        let wire = serde_json::to_string(&crate::parse::parse_calendar(note).unwrap()).unwrap();
        let mut model: CalendarModel = serde_json::from_str(&wire).unwrap();
        assert!(model.events[0].raw_lines.is_empty());
        preserve_unknown_lines(&mut model, note);
        let out = serialize_calendar(&model);
        assert!(out.contains("RRULE:FREQ=WEEKLY"));
        assert!(out.contains("ATTENDEE:mailto:a@x.com"));
    }
}
