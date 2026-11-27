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

use std::collections::HashMap;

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
}

impl std::fmt::Display for CalendarError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::MissingFrontmatter => write!(f, "missing frontmatter"),
            Self::UnterminatedFrontmatter => write!(f, "unterminated frontmatter"),
            Self::MissingMarker => write!(f, "missing calendar marker"),
            Self::MissingIcsBlock => write!(f, "missing ics block"),
            Self::MalformedVcalendar => write!(f, "malformed vcalendar shell"),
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
        events: parse_vevents(inner),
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
    value
        .replace("\\N", "\n")
        .replace("\\n", "\n")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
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

const KNOWN: &[&str] = &[
    "UID",
    "DTSTART",
    "DTEND",
    "SUMMARY",
    "DESCRIPTION",
    "STATUS",
    "X-BASALT-COLOR",
];

/// Parse all `VEVENT` blocks from raw `VCALENDAR` text. Events without `UID`
/// or `DTSTART` are skipped; missing `DTEND` defaults to 1h (timed) / 1 day
/// (all-day).
pub fn parse_vevents(raw: &str) -> Vec<CalendarEvent> {
    let mut events = Vec::new();
    let mut current: Option<HashMap<String, (String, String)>> = None;

    for line in unfold(raw) {
        if line == "BEGIN:VEVENT" {
            current = Some(HashMap::new());
        } else if line == "END:VEVENT" {
            if let Some(block) = current.take() {
                let ids = (block.get("UID"), block.get("DTSTART"));
                if let (Some((_, uid)), Some((start_left, start_val))) = ids {
                    let all_day = is_date_value(start_left)
                        || (!start_val.contains('T') && start_val.len() == 8);
                    let title = block
                        .get("SUMMARY")
                        .map(|(_, v)| unescape(v))
                        .unwrap_or_default();
                    let description = block
                        .get("DESCRIPTION")
                        .map(|(_, v)| unescape(v))
                        .unwrap_or_default();
                    let end = block
                        .get("DTEND")
                        .map(|(_, v)| to_iso(v, all_day))
                        .or_else(|| {
                            // ponytail: string arithmetic on ISO dates; real date math if recurrence lands
                            if all_day {
                                Some(start_val.to_string())
                            } else {
                                start_val
                                    .split_once('T')
                                    .map(|(d, _)| format!("{d}T000000+1h"))
                            }
                        });
                    let status = block
                        .get("STATUS")
                        .map(|(_, v)| v.trim().to_string())
                        .filter(|s| !s.is_empty());
                    let color = block
                        .get("X-BASALT-COLOR")
                        .map(|(_, v)| v.trim().to_string())
                        .filter(|s| !s.is_empty());
                    let raw_lines = block
                        .iter()
                        .filter(|(k, _)| !KNOWN.contains(&k.as_str()))
                        .map(|(_, (left, value))| format!("{left}:{value}"))
                        .collect();
                    events.push(CalendarEvent {
                        uid: unescape(uid),
                        title,
                        start: to_iso(start_val, all_day),
                        end,
                        all_day,
                        description,
                        status,
                        color,
                        raw_lines,
                    });
                }
            }
        } else if let Some(block) = current.as_mut() {
            if let Some((name, value)) = prop_name(&line) {
                let left = line
                    .split_once(':')
                    .map(|(l, _)| l.to_string())
                    .unwrap_or_default();
                block
                    .entry(name.to_string())
                    .or_insert((left, value.to_string()));
            }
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
}
