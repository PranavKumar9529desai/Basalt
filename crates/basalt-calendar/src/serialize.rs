//! Model → markdown serialization.
//!
//! Serialization is a pure verbatim concatenation of the pieces the parser
//! captured (frontmatter block, prefix, fenced `VCALENDAR` shell lines,
//! synthesized event blocks, suffix), so
//! `serialize_calendar(parse_calendar(x))` preserves every unknown line
//! (`ATTENDEE`, `RRULE`, shell content) in position. Line endings emit `\n`
//! unconditionally (the editor writes `\n` everywhere).

use crate::types::{CalendarEvent, CalendarModel};

fn escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('\n', "\\n")
        .replace(',', "\\,")
        .replace(';', "\\;")
}

/// ISO from the webview → floating local ICS value. Total: short or
/// malformed input degrades to midnight instead of panicking on slicing.
fn from_iso(iso: &str, all_day: bool) -> String {
    if all_day {
        return iso.get(0..10).unwrap_or("1970-01-01").replace('-', "");
    }
    let date = iso.get(0..10).unwrap_or("1970-01-01").replace('-', "");
    let time = iso.get(11..19).unwrap_or("00:00:00").replace(':', "");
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
            out.push_str(&format!("DTSTART;VALUE=DATE:{}\n", from_iso(&e.start, true)));
            let end = e.end.clone().unwrap_or_else(|| e.start.clone());
            out.push_str(&format!("DTEND;VALUE=DATE:{}\n", from_iso(&end, true)));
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
        for raw in &e.raw_lines {
            out.push_str(raw);
            out.push('\n');
        }
        out.push_str("END:VEVENT\n");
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
    let unfolded = crate::parse::unfold(&normalized);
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
    fn from_iso_short_input_guard() {
        assert_eq!(from_iso("2026", false), "19700101T000000");
        assert_eq!(from_iso("", true), "19700101");
        assert_eq!(from_iso("2026-09-26", true), "20260926");
        assert_eq!(from_iso("2026-09-26T10:00:00", false), "20260926T100000");
    }

    #[test]
    fn untitled_skeleton_has_marker_and_shell() {
        let skeleton = create_untitled_calendar();
        assert!(skeleton.contains("calendar-plugin: calendar"));
        assert!(skeleton.contains("BEGIN:VCALENDAR"));
        assert!(skeleton.contains("```ics"));
    }
}
