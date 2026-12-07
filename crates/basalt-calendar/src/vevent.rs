//! `VEVENT` block parser: ordered, nesting-aware RFC 5545 event extraction.

use crate::types::CalendarEvent;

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
pub(crate) fn to_iso(value: &str, all_day: bool) -> String {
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
        let left = line.split_once(':').map(|(l, _)| l).unwrap_or_default();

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
            "PRIORITY" if self.priority.is_none() => match value.trim().parse::<u8>() {
                Ok(p) if (1..=9).contains(&p) => self.priority = Some(p),
                _ => self.raw_lines.push(line.to_string()),
            },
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

pub(crate) fn parse_vevents_from_lines(lines: &[String]) -> Vec<CalendarEvent> {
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
