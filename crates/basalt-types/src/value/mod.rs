//! The single unified value type used by the DQL engine and the frontmatter
//! engine alike. `FrontmatterValue` is an alias for `TypedValue`.

mod compare;
mod date_utils;
mod yaml;

pub use compare::{compare_typed, type_tier};
pub use date_utils::{parse_date_ts, parse_datetime_ts};
pub use yaml::{inline_str_to_typed, yaml_to_typed, yaml_to_typed_pairs};

use crate::CompactString;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// A typed value. Internally-tagged with a `type` discriminant, matching the
/// frontend `query.ts` / `dql-widget.ts` mirrors.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TypedValue {
    Text {
        #[ts(type = "string")]
        value: CompactString,
    },
    Number {
        value: f64,
    },
    Date {
        #[ts(type = "string")]
        value: CompactString,
    },
    /// ISO-8601 date-time (`YYYY-MM-DDTHH:mm:…`). Only frontmatter emits this;
    /// DQL collapses datetime strings to `Date`.
    #[serde(rename = "datetime")]
    DateTime {
        #[ts(type = "string")]
        value: CompactString,
    },
    Checkbox {
        value: bool,
    },
    Link {
        name: Box<String>,
        path: Box<String>,
    },
    List {
        items: Vec<TypedValue>,
    },
    /// A Luxon-style calendar duration. Kept in written units so calendar
    /// arithmetic (a date plus one month) stays exact.
    Duration {
        value: Box<DurationValue>,
    },
    /// A DataView object literal / `meta()` result.
    Object {
        value: Box<BTreeMap<String, TypedValue>>,
    },
    Null,
}

/// A calendar duration, mirroring the units DataView's `dur()` exposes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, ts_rs::TS)]
pub struct DurationValue {
    pub years: f64,
    pub months: f64,
    pub weeks: f64,
    pub days: f64,
    pub hours: f64,
    pub minutes: f64,
    pub seconds: f64,
    pub milliseconds: f64,
}

/// A setter for one duration unit, shared by the parser's `dur()` grammar and
/// the evaluator's `dur("...")` constructor so the unit table exists once.
pub type DurationUnitSetter = fn(&mut DurationValue, f64);

/// Duration units, longest spelling first so `minutes` never matches `m`.
pub const DURATION_UNITS: &[(&str, DurationUnitSetter)] = &[
    ("milliseconds", |d, v| d.milliseconds = v),
    ("millisecond", |d, v| d.milliseconds = v),
    ("minutes", |d, v| d.minutes = v),
    ("minute", |d, v| d.minutes = v),
    ("seconds", |d, v| d.seconds = v),
    ("second", |d, v| d.seconds = v),
    ("months", |d, v| d.months = v),
    ("month", |d, v| d.months = v),
    ("years", |d, v| d.years = v),
    ("year", |d, v| d.years = v),
    ("weeks", |d, v| d.weeks = v),
    ("week", |d, v| d.weeks = v),
    ("hours", |d, v| d.hours = v),
    ("hour", |d, v| d.hours = v),
    ("days", |d, v| d.days = v),
    ("day", |d, v| d.days = v),
    ("mins", |d, v| d.minutes = v),
    ("min", |d, v| d.minutes = v),
    ("secs", |d, v| d.seconds = v),
    ("sec", |d, v| d.seconds = v),
    ("yrs", |d, v| d.years = v),
    ("yr", |d, v| d.years = v),
    ("wks", |d, v| d.weeks = v),
    ("wk", |d, v| d.weeks = v),
    ("hrs", |d, v| d.hours = v),
    ("hr", |d, v| d.hours = v),
    ("mos", |d, v| d.months = v),
    ("mo", |d, v| d.months = v),
    ("ms", |d, v| d.milliseconds = v),
    ("w", |d, v| d.weeks = v),
    ("d", |d, v| d.days = v),
    ("h", |d, v| d.hours = v),
    ("m", |d, v| d.minutes = v),
    ("s", |d, v| d.seconds = v),
    ("y", |d, v| d.years = v),
];

impl DurationValue {
    /// Longest unit prefix of `input`, with its byte length.
    pub fn unit_prefix(input: &str) -> Option<(DurationUnitSetter, usize)> {
        DURATION_UNITS
            .iter()
            .find(|(unit, _)| input.starts_with(unit))
            .map(|(unit, setter)| (*setter, unit.len()))
    }

    /// Parse `4 hr 15 min`, `4h15m`, `2 days, 6 minutes`.
    pub fn parse_text(text: &str) -> Option<Self> {
        let mut duration = Self::default();
        let mut rest = text.trim();
        let mut parsed_any = false;
        while !rest.is_empty() {
            rest = rest.trim_start_matches([' ', ',', '\t', '\n']);
            if rest.is_empty() {
                break;
            }
            let number_end = rest
                .find(|c: char| !(c.is_ascii_digit() || c == '.'))
                .unwrap_or(rest.len());
            if number_end == 0 {
                return None;
            }
            let count: f64 = rest[..number_end].parse().ok()?;
            let after_number = rest[number_end..].trim_start();
            let (setter, unit_len) = DurationValue::unit_prefix(after_number)?;
            setter(&mut duration, count);
            rest = &after_number[unit_len..];
            parsed_any = true;
        }
        parsed_any.then_some(duration)
    }

    /// DataView `renderMinimalDuration`: weeks collapse to days, zero units are
    /// omitted, and unit names pluralize.
    pub fn to_text(self) -> String {
        let days = self.days + self.weeks * 7.0;
        let parts = [
            plural_unit(self.years, "year"),
            plural_unit(self.months, "month"),
            plural_unit(days, "day"),
            plural_unit(self.hours, "hour"),
            plural_unit(self.minutes, "minute"),
            plural_unit(self.seconds, "second"),
            plural_unit(self.milliseconds, "millisecond"),
        ];
        let rendered: Vec<String> = parts.into_iter().flatten().collect();
        if rendered.is_empty() {
            "0 seconds".to_string()
        } else {
            rendered.join(", ")
        }
    }

    /// Approximate length in milliseconds; a year is 365.2425 days and a
    /// month 30.436875 days, matching Luxon's comparison order.
    pub fn as_millis(self) -> f64 {
        const DAY: f64 = 86_400_000.0;
        self.years * 365.2425 * DAY
            + self.months * 30.436_875 * DAY
            + self.weeks * 7.0 * DAY
            + self.days * DAY
            + self.hours * 3_600_000.0
            + self.minutes * 60_000.0
            + self.seconds * 1_000.0
            + self.milliseconds
    }
}

fn plural_unit(value: f64, unit: &str) -> Option<String> {
    if value == 0.0 {
        return None;
    }
    let number = if value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    };
    let name = if value.abs() == 1.0 {
        unit.to_string()
    } else {
        format!("{unit}s")
    };
    Some(format!("{number} {name}"))
}

/// Detect an ISO-8601 date string: exactly `YYYY-MM-DD`. Format-check only
/// (positions 4 and 7 are dashes, the rest digits); calendar validity is not
/// validated, matching the parser's frontmatter convention.
pub fn is_iso_date_string(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b[0..4].iter().all(|c| c.is_ascii_digit())
        && b[5..7].iter().all(|c| c.is_ascii_digit())
        && b[8..10].iter().all(|c| c.is_ascii_digit())
}

/// Detect an ISO-8601 date-time string: `YYYY-MM-DDTHH:mm:…` (position 10 is
/// `T`). Date vs datetime is distinct for frontmatter but folded to `Date` in
/// DQL.
pub fn is_iso_datetime_string(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() >= 11 && b[10] == b'T' && is_iso_date_string(&s[..10])
}

impl TypedValue {
    /// Canonical total comparison against another `TypedValue`.
    #[inline]
    pub fn compare(&self, other: &Self) -> std::cmp::Ordering {
        compare_typed(self, other)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_date_and_datetime_strings_become_typed_dates() {
        let date = serde_yaml_ng::Value::String("2024-01-15".to_string());
        assert_eq!(
            yaml_to_typed(&date),
            TypedValue::Date {
                value: "2024-01-15".to_string().into()
            }
        );
        let datetime = serde_yaml_ng::Value::String("2024-01-15T10:30:00".to_string());
        assert_eq!(
            yaml_to_typed(&datetime),
            TypedValue::DateTime {
                value: "2024-01-15T10:30:00".to_string().into()
            }
        );
    }

    #[test]
    fn wikilink_strings_become_links() {
        let link = serde_yaml_ng::Value::String("[[Other Note]]".to_string());
        assert_eq!(
            yaml_to_typed(&link),
            TypedValue::Link {
                name: Box::new("Other Note".to_string()),
                path: Box::new("Other Note".to_string()),
            }
        );
    }

    #[test]
    fn link_ignores_alias_and_heading() {
        let with_alias = serde_yaml_ng::Value::String("[[Note|alias]]".to_string());
        assert_eq!(
            yaml_to_typed(&with_alias),
            TypedValue::Link {
                name: Box::new("Note".to_string()),
                path: Box::new("Note".to_string()),
            }
        );
        let with_heading = serde_yaml_ng::Value::String("[[Note#Section]]".to_string());
        assert!(matches!(
            yaml_to_typed(&with_heading),
            TypedValue::Link { .. }
        ));
    }

    #[test]
    fn non_iso_strings_stay_text() {
        let plain = serde_yaml_ng::Value::String("Tuesday".to_string());
        assert_eq!(
            yaml_to_typed(&plain),
            TypedValue::Text {
                value: "Tuesday".to_string().into()
            }
        );
        let short = serde_yaml_ng::Value::String("2024-1-5".to_string());
        assert!(matches!(yaml_to_typed(&short), TypedValue::Text { .. }));
    }

    #[test]
    fn sequence_becomes_list() {
        let val = serde_yaml_ng::Value::Sequence(vec![
            serde_yaml_ng::Value::String("alpha".to_string()),
            serde_yaml_ng::Value::Number(42.into()),
            serde_yaml_ng::Value::Bool(true),
        ]);
        assert_eq!(
            yaml_to_typed(&val),
            TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "alpha".to_string().into()
                    },
                    TypedValue::Number { value: 42.0 },
                    TypedValue::Checkbox { value: true },
                ]
            }
        );
    }

    #[test]
    fn empty_sequence_becomes_empty_list() {
        let val = serde_yaml_ng::Value::Sequence(vec![]);
        assert_eq!(yaml_to_typed(&val), TypedValue::List { items: vec![] });
    }

    #[test]
    fn serializes_internally_tagged_like_the_frontend_query_types() {
        let cases: Vec<(TypedValue, &str)> = vec![
            (
                TypedValue::Text {
                    value: "hi".to_string().into(),
                },
                r#"{"type":"text","value":"hi"}"#,
            ),
            (
                TypedValue::Number { value: 3.0 },
                r#"{"type":"number","value":3.0}"#,
            ),
            (
                TypedValue::DateTime {
                    value: "2024-01-15T10:00:00".to_string().into(),
                },
                r#"{"type":"datetime","value":"2024-01-15T10:00:00"}"#,
            ),
            (
                TypedValue::Link {
                    name: Box::new("Note".to_string()),
                    path: Box::new("Note".to_string()),
                },
                r#"{"type":"link","name":"Note","path":"Note"}"#,
            ),
            (TypedValue::Null, r#"{"type":"null"}"#),
        ];
        for (value, expected) in cases {
            let actual = serde_json::to_string(&value).unwrap();
            assert_eq!(actual, expected, "mismatch for {value:?}");
        }
    }

    #[test]
    fn helper_date_and_link_boundary_cases() {
        assert!(is_iso_date_string("2026-12-31"));
        assert!(!is_iso_date_string("2026-1-31"));
        assert!(!is_iso_date_string("2026-12-3"));
        assert!(!is_iso_date_string("2026/12/31"));
        assert!(!is_iso_date_string(""));

        assert!(is_iso_datetime_string("2026-12-31T23:59:59"));
        assert!(is_iso_datetime_string("2026-12-31T23:59:59Z"));
        assert!(!is_iso_datetime_string("2026-12-31 23:59:59"));
        assert!(!is_iso_datetime_string("short"));
    }

    #[test]
    fn inline_wikilink_preserves_alias_and_target() {
        assert_eq!(
            inline_str_to_typed("[[Home|Alias]]"),
            TypedValue::Link {
                name: Box::new("Alias".to_string()),
                path: Box::new("Home".to_string()),
            }
        );
        assert_eq!(
            inline_str_to_typed("[[Home]]"),
            TypedValue::Link {
                name: Box::new("Home".to_string()),
                path: Box::new("Home".to_string()),
            }
        );
    }

    #[test]
    fn layout_stays_within_compact_budget() {
        assert!(
            std::mem::size_of::<TypedValue>() <= 32,
            "TypedValue is {} bytes",
            std::mem::size_of::<TypedValue>()
        );
    }

    #[test]
    fn boxing_preserves_bincode_and_json_wire_shape() {
        #[derive(Serialize)]
        #[serde(tag = "type", rename_all = "snake_case")]
        enum Unboxed {
            Text { value: String },
            Link { name: String, path: String },
            Duration { value: DurationValue },
            Object { value: BTreeMap<String, TypedValue> },
        }

        let cases = vec![
            (
                TypedValue::Text {
                    value: "hi".to_string().into(),
                },
                Unboxed::Text {
                    value: "hi".to_string(),
                },
            ),
            (
                TypedValue::Link {
                    name: Box::new("Note".to_string()),
                    path: Box::new("Note.md".to_string()),
                },
                Unboxed::Link {
                    name: "Note".to_string(),
                    path: "Note.md".to_string(),
                },
            ),
            (
                TypedValue::Duration {
                    value: Box::new(DurationValue {
                        days: 2.0,
                        hours: 3.0,
                        ..DurationValue::default()
                    }),
                },
                Unboxed::Duration {
                    value: DurationValue {
                        days: 2.0,
                        hours: 3.0,
                        ..DurationValue::default()
                    },
                },
            ),
            (
                TypedValue::Object {
                    value: Box::new(BTreeMap::from([(
                        "k".to_string(),
                        TypedValue::Number { value: 1.5 },
                    )])),
                },
                Unboxed::Object {
                    value: BTreeMap::from([("k".to_string(), TypedValue::Number { value: 1.5 })]),
                },
            ),
        ];
        for (boxed, unboxed) in cases {
            assert_eq!(
                bincode::serialize(&boxed).unwrap(),
                bincode::serialize(&unboxed).unwrap()
            );
            let json = serde_json::to_string(&boxed).unwrap();
            assert_eq!(json, serde_json::to_string(&unboxed).unwrap());
            let round_trip: TypedValue = serde_json::from_str(&json).unwrap();
            assert_eq!(round_trip, boxed);
        }
    }

    #[test]
    fn compact_string_payloads_preserve_json_wire_shape() {
        let long = "x".repeat(64);
        let cases = vec![
            (
                TypedValue::Text {
                    value: "short".into(),
                },
                serde_json::json!({"type": "text", "value": "short"}),
            ),
            (
                TypedValue::Text {
                    value: long.clone().into(),
                },
                serde_json::json!({"type": "text", "value": long}),
            ),
            (
                TypedValue::Date {
                    value: "2026-12-30".into(),
                },
                serde_json::json!({"type": "date", "value": "2026-12-30"}),
            ),
            (
                TypedValue::DateTime {
                    value: "2026-12-30T10:11:12".into(),
                },
                serde_json::json!({"type": "datetime", "value": "2026-12-30T10:11:12"}),
            ),
        ];
        for (value, expected) in cases {
            let json = serde_json::to_value(&value).unwrap();
            assert_eq!(json, expected);
            let round_trip: TypedValue = serde_json::from_value(json).unwrap();
            assert_eq!(round_trip, value);
        }
    }

}
