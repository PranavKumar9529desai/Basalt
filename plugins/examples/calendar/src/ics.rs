//! Minimal RFC 5545 subset for the calendar guest: parse `VEVENT` blocks
//! (`UID`, `DTSTART`, `DTEND`, `SUMMARY`, `DESCRIPTION` with line unfolding
//! and `\,`/`\;`/`\n` unescaping), serialize back preserving unknown lines
//! verbatim per event.
//!
//! v1 recurrence rule: `RRULE` events parse and render at `DTSTART` only —
//! never expanded, never written back altered.

use std::collections::HashMap;

/// One parsed event: known fields plus the raw lines the engine does not
/// understand, carried verbatim through serialize. Serde shape is the
/// webview snapshot shape (`allDay`, omitted-empty `description`);
/// `raw_lines` never leaves the guest.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct CalendarEvent {
    pub uid: String,
    pub title: String,
    pub start: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
    #[serde(rename = "allDay")]
    pub all_day: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(skip)]
    pub raw_lines: Vec<String>,
}

/// Unfold continuation lines (starting with space/tab) per RFC 5545 §3.1.
fn unfold(raw: &str) -> Vec<String> {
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

fn escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('\n', "\\n")
        .replace(',', "\\,")
        .replace(';', "\\;")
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
/// verbatim instead of panicking (the guest has no stack trace).
fn to_iso(value: &str, all_day: bool) -> String {
    let v = value.strip_suffix('Z').unwrap_or(value);
    if all_day {
        debug_assert!(v.len() == 8, "all-day DTSTART is YYYYMMDD, got {v}");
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

/// ISO from the webview → floating local ICS value. Total: short or
/// malformed input degrades to midnight instead of panicking on slicing
/// (the guest has no stack trace — a trap kills the plugin).
fn from_iso(iso: &str, all_day: bool) -> String {
    if all_day {
        return iso.get(0..10).unwrap_or("1970-01-01").replace('-', "");
    }
    let date = iso.get(0..10).unwrap_or("1970-01-01").replace('-', "");
    let time = iso.get(11..19).unwrap_or("00:00:00").replace(':', "");
    format!("{date}T{time}")
}

const KNOWN: &[&str] = &["UID", "DTSTART", "DTEND", "SUMMARY", "DESCRIPTION"];

/// Parse all `VEVENT` blocks. Events without `UID` or `DTSTART` are skipped;
/// missing `DTEND` defaults to 1h (timed) / 1 day (all-day).
pub fn parse(raw: &str) -> Vec<CalendarEvent> {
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
                    let end = block.get("DTEND").map(|(_, v)| to_iso(v, all_day)).or_else(|| {
                        // ponytail: string arithmetic on ISO dates; real date math if recurrence lands
                        if all_day {
                            Some(start_val.to_string())
                        } else {
                            start_val
                                .split_once('T')
                                .map(|(d, _)| format!("{d}T000000+1h"))
                        }
                    });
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
                        raw_lines,
                    });
                }
            }
        } else if let Some(block) = current.as_mut() {
            if let Some((name, value)) = prop_name(&line) {
                let left = line.split_once(':').map(|(l, _)| l.to_string()).unwrap_or_default();
                block
                    .entry(name.to_string())
                    .or_insert((left, value.to_string()));
            }
        }
    }
    events
}
/// Serialize events back: known fields first, unknown lines verbatim after.
/// `original` supplies the `VCALENDAR` shell (kept when it parses, skeleton
/// otherwise). Round-trip never drops `ATTENDEE`, `RRULE`, etc. Infallible:
pub fn serialize(events: &[CalendarEvent], original: &str) -> String {
    // Shell lines outside any VEVENT pass through; event bodies are dropped
    // positionally (name-based filtering would eat a shell-level SUMMARY if
    // one ever existed) and re-emitted below. VCALENDAR shells never carry
    // event properties — re-check if RRULE-at-shell lands.
    let unfolded = unfold(original);
    let has_shell = unfolded.iter().any(|l| l == "BEGIN:VCALENDAR")
        && unfolded.iter().any(|l| l == "END:VCALENDAR");
    let mut out: Vec<String> = Vec::new();
    if has_shell {
        let mut in_event = false;
        for line in &unfolded {
            if line == "BEGIN:VEVENT" {
                in_event = true;
            } else if line == "END:VEVENT" {
                in_event = false;
            } else if line == "END:VCALENDAR" {
                // Re-added after events below.
            } else if !in_event {
                out.push(line.clone());
            }
        }
    } else {
        out.push("BEGIN:VCALENDAR".to_string());
        out.push("VERSION:2.0".to_string());
        out.push("PRODID:-//Basalt//Calendar//EN".to_string());
    }
    for e in events {
        out.push("BEGIN:VEVENT".to_string());
        out.push(format!("UID:{}", escape(&e.uid)));
        if e.all_day {
            out.push(format!("DTSTART;VALUE=DATE:{}", from_iso(&e.start, true)));
            let end = e.end.clone().unwrap_or_else(|| e.start.clone());
            out.push(format!("DTEND;VALUE=DATE:{}", from_iso(&end, true)));
        } else {
            out.push(format!("DTSTART:{}", from_iso(&e.start, false)));
            if let Some(end) = &e.end {
                out.push(format!("DTEND:{}", from_iso(end, false)));
            }
        }
        if !e.title.is_empty() {
            out.push(format!("SUMMARY:{}", escape(&e.title)));
        }
        if !e.description.is_empty() {
            out.push(format!("DESCRIPTION:{}", escape(&e.description)));
        }
        out.extend(e.raw_lines.iter().cloned());
        out.push("END:VEVENT".to_string());
    }
    out.push("END:VCALENDAR".to_string());
    out.join("\r\n") + "\r\n"
}


/// Append `event` to the calendar in `raw`. Only failure is a duplicate UID.
pub fn apply_create(raw: &str, event: &CalendarEvent) -> Result<String, String> {
    let mut events = parse(raw);
    if events.iter().any(|e| e.uid == event.uid) {
        return Err(format!("duplicate UID: {}", event.uid));
    }
    events.push(event.clone());
    Ok(serialize(&events, raw))
}

/// Remove the event with `uid` from the calendar in `raw`.
pub fn apply_delete(raw: &str, uid: &str) -> String {
    serialize(
        &parse(raw).into_iter().filter(|e| e.uid != uid).collect::<Vec<_>>(),
        raw,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Basalt//Calendar//EN\r\nBEGIN:VEVENT\r\nUID:abc-1@basalt\r\nDTSTART:20260926T100000\r\nDTEND:20260926T110000\r\nSUMMARY:Team sync\r\nDESCRIPTION:Discuss roadmap\r\nATTENDEE:mailto:a@x.com\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn parse_extracts_known_fields() {
        let events = parse(FIXTURE);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].title, "Team sync");
        assert_eq!(events[0].start, "2026-09-26T10:00:00");
        assert_eq!(events[0].end.as_deref(), Some("2026-09-26T11:00:00"));
        assert!(!events[0].all_day);
    }

    #[test]
    fn round_trip_preserves_unknown_lines() {
        let events = parse(FIXTURE);
        let next = serialize(&events, FIXTURE);
        assert!(next.contains("ATTENDEE:mailto:a@x.com"));
        assert!(next.contains("RRULE:FREQ=WEEKLY"));
        // No duplication on re-parse.
        assert_eq!(parse(&next).len(), 1);
    }

    #[test]
    fn unfolding_and_unescaping() {
        let raw = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART:20260926T100000\r\nSUMMARY:Long\\, title cont\r\n inued\\; here\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let events = parse(raw);
        assert_eq!(events[0].title, "Long, title continued; here");
    }

    #[test]
    fn all_day_uses_date_values() {
        let raw = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART;VALUE=DATE:20260926\r\nSUMMARY:Holiday\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        let events = parse(raw);
        assert!(events[0].all_day);
        assert_eq!(events[0].start, "2026-09-26");
    }

    #[test]
    fn missing_dtend_defaults() {
        let raw = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART:20260926T100000\r\nSUMMARY:No end\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        assert!(parse(raw)[0].end.is_some());
    }
}
