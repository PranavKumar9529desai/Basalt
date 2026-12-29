//! Markdown ↔ model parsing for calendar notes.
//!
//! A calendar note is an `.md` file whose frontmatter carries
//! `calendar-plugin: calendar` plus one fenced ` ```ics ` block holding the
//! `VCALENDAR` text. The `VEVENT` engine (`unfold`, `unescape`, `to_iso`,
//! [`parse_vevents`]) is moved verbatim from the former calendar guest's
//! `ics.rs`; only the markdown wrapper ([`parse_calendar`]) is new.
//!
//! Line endings normalize to `\n` on parse (the editor writes `\n`
//! everywhere); the first save after an `.ics` import rewrites any `\r\n`.

use basalt_types::{frontmatter_bounds, has_frontmatter_opener, FrontmatterBounds};

use crate::types::{frontmatter_has_calendar_marker, CalendarEvent, CalendarModel};
use crate::vevent::{parse_vevents_from_lines, unfold};

/// A structural-parse failure. Callers decide soft-fail policy: the routing
/// layer treats any error as "not a confident calendar" and opens the note as
/// markdown (kanban §2.7 precedent).
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum CalendarError {
    /// File does not start with a strict frontmatter opener.
    MissingFrontmatter,
    /// File starts with a strict opener but never closes it.
    UnterminatedFrontmatter,
    /// Frontmatter lacks the `calendar-plugin: calendar` marker.
    MissingMarker,
    /// No fenced ` ```ics ` block after the frontmatter.
    MissingIcsBlock,
    /// The fenced block has no `BEGIN:VCALENDAR`/`END:VCALENDAR` shell.
    MalformedVcalendar,
    /// An event has an invalid `start` or `end` ISO timestamp.
    InvalidTimestamp(String),
}

impl std::fmt::Display for CalendarError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::MissingFrontmatter => write!(f, "missing frontmatter"),
            Self::UnterminatedFrontmatter => write!(f, "unterminated frontmatter"),
            Self::MissingMarker => write!(f, "missing calendar marker"),
            Self::MissingIcsBlock => write!(f, "missing ics block"),
            Self::MalformedVcalendar => write!(f, "malformed vcalendar shell"),
            Self::InvalidTimestamp(ts) => write!(f, "invalid timestamp: {ts}"),
        }
    }
}

impl std::error::Error for CalendarError {}

pub type CalendarResult<T> = Result<T, CalendarError>;

/// Parse calendar markdown into the typed model. Never fails on weird event
/// *content* — unknown lines ride along verbatim — only on structure that
/// would make a confident classification impossible.
pub fn parse_calendar(content: &str) -> CalendarResult<CalendarModel> {
    // Strict byte bounds keep the frontmatter block verbatim and put the
    // prefix exactly at the body start. A strict opener with no close is an
    // unterminated block; anything else has no frontmatter at all.
    let Some(bounds) = frontmatter_bounds(content) else {
        return Err(if has_frontmatter_opener(content) {
            CalendarError::UnterminatedFrontmatter
        } else {
            CalendarError::MissingFrontmatter
        });
    };
    if !frontmatter_has_calendar_marker(&content[..bounds.body_start]) {
        return Err(CalendarError::MissingMarker);
    }
    let frontmatter = content[..bounds.body_start].to_string();

    // Single fenced ```ics block after the frontmatter.
    let remainder = &content[bounds.body_start..];
    let mut line_pos = 0;
    let mut fence_start = None;
    let mut inner_start = None;
    for line in remainder.split_inclusive('\n') {
        if line.trim() == "```ics" {
            fence_start = Some(line_pos);
            inner_start = Some(line_pos + line.len());
            break;
        }
        line_pos += line.len();
    }
    let (Some(fence_start), Some(inner_start)) = (fence_start, inner_start) else {
        return Err(CalendarError::MissingIcsBlock);
    };
    let after_open = &remainder[inner_start..];
    let mut inner_len = None;
    let mut suffix_start = None;
    let mut rel = 0;
    for line in after_open.split_inclusive('\n') {
        if line.trim_start().starts_with("```") {
            inner_len = Some(rel);
            suffix_start = Some(inner_start + rel + line.len());
            break;
        }
        rel += line.len();
    }
    let Some(inner_len) = inner_len else {
        return Err(CalendarError::MissingIcsBlock);
    };
    let inner = &after_open[..inner_len];
    let suffix = remainder[suffix_start.unwrap_or(remainder.len())..].to_string();

    let unfolded = unfold(inner);
    if !unfolded.iter().any(|l| l == "BEGIN:VCALENDAR")
        || !unfolded.iter().any(|l| l == "END:VCALENDAR")
    {
        return Err(CalendarError::MalformedVcalendar);
    }

    let mut shell_lines = Vec::new();
    let mut in_event = false;
    for line in &unfolded {
        if line == "BEGIN:VEVENT" {
            in_event = true;
        } else if line == "END:VEVENT" {
            in_event = false;
        } else if line == "BEGIN:VCALENDAR" || line == "END:VCALENDAR" {
            // Re-emitted by serialize in fixed position.
        } else if !in_event {
            shell_lines.push(line.clone());
        }
    }

    Ok(CalendarModel {
        frontmatter: Some(frontmatter),
        events: parse_vevents_from_lines(&unfolded),
        shell_lines,
        prefix: remainder[..fence_start].to_string(),
        suffix,
    })
}

/// Validate the calendar structure from the already-bounded frontmatter
/// without building/copying `CalendarModel` (cold-index classification path).
pub fn is_calendar_content_with_bounds(content: &str, bounds: Option<FrontmatterBounds>) -> bool {
    let Some(bounds) = bounds else {
        return false;
    };
    if !frontmatter_has_calendar_marker(&content[..bounds.body_start]) {
        return false;
    }
    let remainder = &content[bounds.body_start..];
    let mut line_pos = 0;
    let Some(inner_start) = remainder.split_inclusive('\n').find_map(|line| {
        let found = (line.trim() == "```ics").then_some(line_pos + line.len());
        line_pos += line.len();
        found
    }) else {
        return false;
    };
    let after_open = &remainder[inner_start..];
    let mut rel = 0;
    let mut inner_len = None;
    for line in after_open.split_inclusive('\n') {
        if line.trim_start().starts_with("```") {
            inner_len = Some(rel);
            break;
        }
        rel += line.len();
    }
    let Some(inner_len) = inner_len else {
        return false;
    };
    let unfolded = unfold(&after_open[..inner_len]);
    unfolded.iter().any(|l| l == "BEGIN:VCALENDAR") && unfolded.iter().any(|l| l == "END:VCALENDAR")
}

/// Marker-only classification helper for callers that already bounded the
/// frontmatter block with the shared `frontmatter_bounds` pass.
pub fn is_calendar_content_with_frontmatter(content: &str, frontmatter: Option<&str>) -> bool {
    if !frontmatter.is_some_and(frontmatter_has_calendar_marker) {
        return false;
    }
    is_calendar_content_with_bounds(content, frontmatter_bounds(content))
}

/// Parse all `VEVENT` blocks from raw `VCALENDAR` text. Events without `UID`
/// or `DTSTART` are skipped; missing `DTEND` stays `None`.
pub fn parse_vevents(raw: &str) -> Vec<CalendarEvent> {
    parse_vevents_from_lines(&unfold(raw))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::serialize::serialize_calendar;
    use crate::vevent::to_iso;

    const NOTE: &str = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Basalt//Calendar//EN\nBEGIN:VEVENT\nUID:abc-1@basalt\nDTSTART:20260926T100000\nDTEND:20260926T110000\nSUMMARY:Team sync\nDESCRIPTION:Discuss roadmap\nATTENDEE:mailto:a@x.com\nRRULE:FREQ=WEEKLY\nEND:VEVENT\nEND:VCALENDAR\n```\n";

    #[test]
    fn wrapper_extracts_model() {
        let model = parse_calendar(NOTE).unwrap();
        assert!(model.has_calendar_marker());
        assert_eq!(model.events.len(), 1);
        assert_eq!(model.events[0].title, "Team sync");
        assert_eq!(model.events[0].start, "2026-09-26T10:00:00");
    }

    #[test]
    fn round_trip_preserves_unknown_lines() {
        let model = parse_calendar(NOTE).unwrap();
        let next = serialize_calendar(&model);
        assert!(next.contains("ATTENDEE:mailto:a@x.com"));
        assert!(next.contains("RRULE:FREQ=WEEKLY"));
        // No duplication on re-parse.
        assert_eq!(parse_calendar(&next).unwrap().events.len(), 1);
    }

    #[test]
    fn malformed_soft_fails() {
        // Marker but no fenced block.
        assert_eq!(
            parse_calendar("---\ncalendar-plugin: calendar\n---\n\nNo block here\n"),
            Err(CalendarError::MissingIcsBlock)
        );
        // Marker + fence but no VCALENDAR shell.
        assert_eq!(
            parse_calendar("---\ncalendar-plugin: calendar\n---\n\n```ics\nNOT-A-CALENDAR\n```\n"),
            Err(CalendarError::MalformedVcalendar)
        );
        // Plain note, no frontmatter.
        assert_eq!(
            parse_calendar("# Just a note\n"),
            Err(CalendarError::MissingFrontmatter)
        );
        // Unterminated frontmatter.
        assert_eq!(
            parse_calendar("---\ncalendar-plugin: calendar\n"),
            Err(CalendarError::UnterminatedFrontmatter)
        );
    }

    #[test]
    fn to_iso_short_input_guard() {
        assert_eq!(to_iso("2026", false), "2026");
        assert_eq!(to_iso("20260", true), "20260");
        assert_eq!(to_iso("20260926", true), "2026-09-26");
    }

    #[test]
    fn unfolding_and_unescaping() {
        let raw = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u\nDTSTART:20260926T100000\nSUMMARY:Long\\, title cont\n inued\\; here\nEND:VEVENT\nEND:VCALENDAR\n";
        let events = parse_vevents(raw);
        assert_eq!(events[0].title, "Long, title continued; here");
    }

    const ICS: &str = "\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n";

    #[test]
    fn dot_closer_frontmatter_classifies_as_calendar() {
        let content = format!("---\ncalendar-plugin: calendar\n...{ICS}");
        assert!(crate::is_calendar_content(&content));
        let model = parse_calendar(&content).unwrap();
        assert_eq!(
            model.frontmatter.as_deref(),
            Some("---\ncalendar-plugin: calendar\n...\n")
        );
        assert_eq!(serialize_calendar(&model), content);
    }

    #[test]
    fn bom_frontmatter_classifies_as_calendar() {
        let content = format!("\u{feff}---\ncalendar-plugin: calendar\n---{ICS}");
        assert!(crate::is_calendar_content(&content));
        let model = parse_calendar(&content).unwrap();
        assert!(model.frontmatter.as_ref().unwrap().starts_with('\u{feff}'));
        assert_eq!(serialize_calendar(&model), content);
    }

    #[test]
    fn crlf_frontmatter_classifies_as_calendar() {
        let content = "---\r\ncalendar-plugin: calendar\r\n---\r\n\r\n```ics\r\nBEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n```\r\n";
        assert!(crate::is_calendar_content(content));
        let model = parse_calendar(content).unwrap();
        assert_eq!(
            model.frontmatter.as_deref(),
            Some("---\r\ncalendar-plugin: calendar\r\n---\r\n")
        );
    }

    #[test]
    fn non_strict_frontmatter_fails_soft_to_markdown() {
        let cases: Vec<String> = vec![
            format!("--- \ncalendar-plugin: calendar\n---{ICS}"), // padded opener
            format!("---\ncalendar-plugin: calendar\n--- \n{ICS}"), // padded closer
            format!(" ---\ncalendar-plugin: calendar\n---{ICS}"), // leading whitespace
            format!("----\ncalendar-plugin: calendar\n---{ICS}"), // four dashes
            format!("\n---\ncalendar-plugin: calendar\n---{ICS}"), // leading blank line
            "---\ncalendar-plugin: calendar\n---".to_string(),    // closer at EOF
        ];
        for content in &cases {
            assert!(!crate::is_calendar_content(content), "input: {content:?}");
        }
        assert_eq!(
            parse_calendar(&cases[0]),
            Err(CalendarError::MissingFrontmatter)
        );
        assert_eq!(
            parse_calendar(&cases[1]),
            Err(CalendarError::UnterminatedFrontmatter)
        );
    }

    #[test]
    fn missing_dtend_stays_none_and_round_trips() {
        let note = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:t1\nDTSTART:20260926T103000\nSUMMARY:Timed no end\nEND:VEVENT\nBEGIN:VEVENT\nUID:a1\nDTSTART;VALUE=DATE:20260927\nSUMMARY:All-day no end\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        let model = parse_calendar(note).unwrap();
        assert_eq!(model.events[0].end, None);
        assert_eq!(model.events[1].end, None);
        assert!(model.events[1].all_day);
        assert_eq!(serialize_calendar(&model), note);
    }

    #[test]
    fn repeated_props_and_valarm_round_trip_deterministically() {
        let note = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u1\nDTSTART:20260926T100000\nSUMMARY:Standup\nDESCRIPTION:Daily check-in\nATTENDEE:mailto:a@x.com\nATTENDEE:mailto:b@x.com\nCATEGORIES:work\nCATEGORIES:team\nBEGIN:VALARM\nACTION:DISPLAY\nDESCRIPTION:Reminder\nTRIGGER:-PT15M\nEND:VALARM\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        let model = parse_calendar(note).unwrap();
        assert_eq!(model.events[0].description, "Daily check-in");
        let serialized = serialize_calendar(&model);
        assert_eq!(serialized, note);
        assert_eq!(
            serialize_calendar(&parse_calendar(&serialized).unwrap()),
            note
        );
    }

    #[test]
    fn unescape_preserves_escaped_backslash_before_n() {
        let raw = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u\nDTSTART:20260926T100000\nSUMMARY:C:\\\\notes\\nline2\nEND:VEVENT\nEND:VCALENDAR\n";
        let events = parse_vevents(raw);
        assert_eq!(events[0].title, "C:\\notes\nline2");
    }

    #[test]
    fn priority_location_and_linked_note_round_trip() {
        let note = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:u1\nDTSTART:20260926T100000\nSUMMARY:Review\nLOCATION:Room 4B\\, HQ\nPRIORITY:1\nX-BASALT-NOTE:Projects/Launch.md\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        let model = parse_calendar(note).unwrap();
        assert_eq!(model.events[0].priority, Some(1));
        assert_eq!(model.events[0].location.as_deref(), Some("Room 4B, HQ"));
        assert_eq!(
            model.events[0].linked_note.as_deref(),
            Some("Projects/Launch.md")
        );
        assert_eq!(serialize_calendar(&model), note);
    }
}
