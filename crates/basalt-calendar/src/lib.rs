//! basalt-calendar — the calendar note format engine.
//!
//! A dedicated crate mirroring the house layout (`basalt-kanban`,
//! `basalt-task`, `basalt-drawing`). It is the calendar's "StateManager":
//! parse the calendar markdown into a typed model ([`types`]), serialize the
//! model back with round-trip fidelity ([`serialize`]).
//!
//! Self-contained: no host runtime, no business state, no vault access. Storage is
//! an `.md` file whose frontmatter carries `calendar-plugin: calendar` plus
//! one fenced ` ```ics ` block holding the `VCALENDAR` text; the `VEVENT`
//! engine is the former calendar guest's ICS subset moved verbatim.

pub mod parse;
pub mod serialize;
pub mod types;
mod vevent;
pub use parse::{parse_calendar, parse_vevents, CalendarError, CalendarResult};
pub use serialize::{
    create_untitled_calendar, preserve_unknown_lines, serialize_calendar, validate_calendar_model,
    wrap_raw_vcalendar,
};
pub use types::{frontmatter_has_calendar_marker, CalendarEvent, CalendarModel};

/// Marker-authoritative classification: true when the content is a
/// `calendar-plugin: calendar` note whose fenced `VCALENDAR` block parses
/// structurally. Anything else (plain note, malformed frontmatter, missing
/// block) fails soft → the router opens it as markdown (kanban §2.7
/// precedent).
pub fn is_calendar_content(content: &str) -> bool {
    match parse_calendar(content) {
        Ok(model) => model.has_calendar_marker(),
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classification() {
        let cal = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n";
        assert!(is_calendar_content(cal));

        let plain = "---\ncssclass: note\n---\n\n# A note\n\nSome prose.\n";
        assert!(!is_calendar_content(plain));

        // Structurally broken calendar → soft-fail to markdown.
        let broken = "---\ncalendar-plugin: calendar\n---\n";
        assert!(!is_calendar_content(broken));

        // No frontmatter → plain markdown even with VCALENDAR-shaped lines.
        let bare = "BEGIN:VCALENDAR\nEND:VCALENDAR\n";
        assert!(!is_calendar_content(bare));
    }
}
