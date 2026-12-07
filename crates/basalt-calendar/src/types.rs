//! Typed model for a calendar note: frontmatter marker + one fenced `ics`
//! block holding the `VCALENDAR` text.
//!
//! The model mirrors the former calendar guest's snapshot shape (`allDay`,
//! omitted-empty `description`); `raw_lines` never leave the crate boundary
//! in spirit — they ride the model so serialize can carry unknown lines
//! (`ATTENDEE`, `RRULE`, `VTIMEZONE`) verbatim through the round-trip.
//!
//! - `CalendarModel` = verbatim frontmatter + ordered events + verbatim
//!   `VCALENDAR` shell lines outside any `VEVENT`.
//! - `CalendarEvent.title`/`description` are unescaped display text; the raw
//!   ICS escaping is re-applied on serialize.

use serde::{Deserialize, Serialize};

/// A parsed calendar note: the marker frontmatter block plus its events.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ts_rs::TS)]
pub struct CalendarModel {
    /// Verbatim YAML frontmatter block, open and close fences included
    /// (`"---\ncalendar-plugin: calendar\n---\n"`). `None` when the file has
    /// no frontmatter (never classifies as calendar then).
    pub frontmatter: Option<String>,
    /// Ordered events from the fenced `VCALENDAR` block.
    #[serde(default)]
    pub events: Vec<CalendarEvent>,
    /// Verbatim `VCALENDAR` shell lines outside any `VEVENT` (typically
    /// `VERSION`/`PRODID`), replayed in position on serialize so unknown
    /// shell content survives the round-trip.
    #[serde(default)]
    pub shell_lines: Vec<String>,
    /// Verbatim text between the frontmatter fence and the opening ` ```ics `
    /// fence (typically a single blank line), replayed on serialize so
    /// parse → serialize is lossless.
    #[serde(default)]
    pub prefix: String,
    /// Verbatim text after the closing fence, replayed on serialize.
    #[serde(default)]
    pub suffix: String,
}
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ts_rs::TS)]
pub struct CalendarEvent {
    pub uid: String,
    pub title: String,
    pub start: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub end: Option<String>,
    #[serde(rename = "allDay")]
    pub all_day: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    #[ts(as = "Option<String>", optional)]
    pub description: String,
    /// ICS `STATUS` (`CONFIRMED`/`TENTATIVE`/`CANCELLED`); `COMPLETED` is
    /// the "done" checkbox the calendar leaf toggles.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub status: Option<String>,
    /// `X-BASALT-COLOR` token the leaf paints the event chip with.
    /// Non-standard on purpose: other ICS readers ignore it, we round-trip it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<String>,
    /// ICS `PRIORITY` (1 = highest, 5 = medium, 9 = lowest).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub priority: Option<u8>,
    /// ICS `LOCATION` display text (unescaped in the model, escaped on serialize).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub location: Option<String>,
    /// `X-BASALT-NOTE` vault-relative path to a linked note.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub linked_note: Option<String>,
    #[serde(skip)]
    pub raw_lines: Vec<String>,
}

/// True when a frontmatter block carries the calendar marker
/// (`calendar-plugin: calendar`). Single source for the model method and the
/// parser's pre-model check.
pub fn frontmatter_has_calendar_marker(frontmatter: &str) -> bool {
    frontmatter.lines().any(|line| {
        let line = line.trim();
        let Some(value) = line.strip_prefix("calendar-plugin:") else {
            return false;
        };
        value.trim() == "calendar"
    })
}

impl CalendarModel {
    /// True when the frontmatter carries the calendar marker
    /// (`calendar-plugin: calendar`). This is the marker-authoritative
    /// classification half used by [`crate::is_calendar_content`].
    pub fn has_calendar_marker(&self) -> bool {
        self.frontmatter
            .as_deref()
            .is_some_and(frontmatter_has_calendar_marker)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_detection() {
        let mut model = CalendarModel::default();
        assert!(!model.has_calendar_marker());

        model.frontmatter = Some("---\ncalendar-plugin: calendar\n---\n".to_string());
        assert!(model.has_calendar_marker());

        model.frontmatter = Some("---\ncssclass: note\n---\n".to_string());
        assert!(!model.has_calendar_marker());

        model.frontmatter = Some("---\ncalendar-plugin: board\n---\n".to_string());
        assert!(!model.has_calendar_marker());
    }
}
