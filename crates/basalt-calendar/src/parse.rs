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

use basalt_types::{frontmatter_bounds, has_frontmatter_opener};

use crate::types::{frontmatter_has_calendar_marker, CalendarEvent, CalendarModel};

/// A structural-parse failure. Callers decide soft-fail policy: the routing
/// layer treats any error as "not a confident calendar" and opens the note as
/// markdown (kanban §2.7 precedent).
#[derive(Debug, Clone, PartialEq, Eq)]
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
    let frontmatter = content[..bounds.body_start].to_string();
    if !frontmatter_has_calendar_marker(&frontmatter) {
        return Err(CalendarError::MissingMarker);
    }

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

/// Unfold continuation lines (starting with space/tab) per RFC 5545 §3.1.
pub(crate) fn unfold(raw: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in raw.lines() {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if line.starts_with(' ') || line.starts_with('\t') {
            if let Some(last) = out.last_mut() {
                last.push_str(&line[1..]);
            }
        } else {
            out.push(line.to_string());
        }
    }
    out
}

fn unescape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n' | 'N') => out.push('\n'),
                Some(',') => out.push(','),
                Some(';') => out.push(';'),
                Some('\\') => out.push('\\'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Property name before any `;PARAM=` segment.
fn prop_name(line: &str) -> Option<(&str, &str)> {
    let (left, value) = line.split_once(':')?;
    Some((left.split(';').next()?, value))
}

fn is_date_value(left: &str) -> bool {
    left.contains("VALUE=DATE") && !left.contains("VALUE=DATE-TIME")
}

/// Floating local `YYYYMMDDTHHMMSS` (or `YYYYMMDD` for all-day) → ISO without
/// offset for the webview. Total: short or malformed values pass through
/// verbatim instead of panicking.
fn to_iso(value: &str, all_day: bool) -> String {
    let v = value.strip_suffix('Z').unwrap_or(value);
    if all_day {
        if v.len() != 8 {
            return v.to_string();
        }
        return format!("{}-{}-{}", &v[0..4], &v[4..6], &v[6..8]);
    }
    if v.len() >= 15 {
        return format!(
            "{}-{}-{}T{}:{}:{}",
            &v[0..4],
            &v[4..6],
            &v[6..8],
            &v[9..11],
            &v[11..13],
            &v[13..15]
        );
    }
    v.to_string()
}

#[derive(Default)]
struct EventBuilder {
    uid: Option<String>,
    dtstart: Option<(String, String)>,
    dtend: Option<String>,
    summary: Option<String>,
    description: Option<String>,
    status: Option<String>,
    color: Option<String>,
    priority: Option<u8>,
    location: Option<String>,
    linked_note: Option<String>,
    raw_lines: Vec<String>,
}

impl EventBuilder {
    fn push_property(&mut self, line: &str) {
        let Some((name, value)) = prop_name(line) else {
            return;
        };
        let left = line
            .split_once(':')
            .map(|(l, _)| l)
            .unwrap_or_default();

        match name {
            "UID" if self.uid.is_none() => self.uid = Some(unescape(value)),
            "DTSTART" if self.dtstart.is_none() => {
                self.dtstart = Some((left.to_string(), value.to_string()));
            }
            "DTEND" if self.dtend.is_none() => self.dtend = Some(value.to_string()),
            "SUMMARY" if self.summary.is_none() => self.summary = Some(unescape(value)),
            "DESCRIPTION" if self.description.is_none() => {
                self.description = Some(unescape(value));
            }
            "STATUS" if self.status.is_none() => {
                let s = value.trim().to_string();
                self.status = if s.is_empty() { None } else { Some(s) };
            }
            "X-BASALT-COLOR" if self.color.is_none() => {
                let s = value.trim().to_string();
                self.color = if s.is_empty() { None } else { Some(s) };
            }
            "PRIORITY" if self.priority.is_none() => {
                self.priority = value.trim().parse::<u8>().ok().filter(|&p| (1..=9).contains(&p));
            }
            "LOCATION" if self.location.is_none() => {
                let s = unescape(value);
                self.location = if s.is_empty() { None } else { Some(s) };
            }
            "X-BASALT-NOTE" if self.linked_note.is_none() => {
                let s = unescape(value).trim().to_string();
                self.linked_note = if s.is_empty() { None } else { Some(s) };
            }
            _ => self.raw_lines.push(line.to_string()),
        }
    }

    fn build(self) -> Option<CalendarEvent> {
        let uid = self.uid?;
        let (start_left, start_val) = self.dtstart?;
        let all_day = is_date_value(&start_left)
            || (!start_val.contains('T') && start_val.len() == 8);
        let end = self.dtend.map(|v| to_iso(&v, all_day));
        Some(CalendarEvent {
            uid,
            title: self.summary.unwrap_or_default(),
            start: to_iso(&start_val, all_day),
            end,
            all_day,
            description: self.description.unwrap_or_default(),
            status: self.status,
            color: self.color,
            priority: self.priority,
            location: self.location,
            linked_note: self.linked_note,
            raw_lines: self.raw_lines,
        })
    }
}

/// Parse all `VEVENT` blocks from raw `VCALENDAR` text. Events without `UID`
/// or `DTSTART` are skipped; missing `DTEND` stays `None`.
pub fn parse_vevents(raw: &str) -> Vec<CalendarEvent> {
    parse_vevents_from_lines(&unfold(raw))
}

fn parse_vevents_from_lines(lines: &[String]) -> Vec<CalendarEvent> {
    let mut events = Vec::new();
    let mut current: Option<EventBuilder> = None;
    let mut sub_depth: usize = 0;

    for line in lines {
        if current.is_none() {
            if line == "BEGIN:VEVENT" {
                current = Some(EventBuilder::default());
                sub_depth = 0;
            }
            continue;
        }

        if sub_depth > 0 {
            if let Some(builder) = current.as_mut() {
                builder.raw_lines.push(line.clone());
            }
            if line.starts_with("BEGIN:") {
                sub_depth += 1;
            } else if line.starts_with("END:") {
                sub_depth -= 1;
            }
            continue;
        }

        if line == "END:VEVENT" {
            if let Some(event) = current.take().and_then(EventBuilder::build) {
                events.push(event);
            }
        } else if line.starts_with("BEGIN:") {
            sub_depth = 1;
            if let Some(builder) = current.as_mut() {
                builder.raw_lines.push(line.clone());
            }
        } else if let Some(builder) = current.as_mut() {
            builder.push_property(line);
        }
    }
    events
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::serialize::serialize_calendar;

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
        assert_eq!(serialize_calendar(&parse_calendar(&serialized).unwrap()), note);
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
