//! Runtime value model for the DQL expression evaluator.
//!
//! Mirrors DataView's `Literal` union: the wire `TypedValue` has no duration,
//! object, or function variants, so the evaluator keeps its own richer value
//! and converts once at the engine boundary (`to_typed`).

use std::cmp::Ordering;
use std::fmt::Write as _;
use std::sync::Arc;

use basalt_parser::query::{DurationLit, Expr, LinkType};
use basalt_types::TypedValue;
use chrono::{NaiveDate, NaiveDateTime, NaiveTime};

use super::scope::Scope;

/// A runtime value.
#[derive(Clone, Debug)]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    Date(DateValue),
    Duration(DurationLit),
    Link(LinkValue),
    List(Vec<Value>),
    Object(Vec<(String, Value)>),
    Function(Arc<Lambda>),
}

/// A date (`YYYY-MM-DD`) or date-time (`YYYY-MM-DDTHH:MM:SS`), zone ignored.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DateValue {
    pub datetime: NaiveDateTime,
    pub has_time: bool,
}

impl DateValue {
    pub fn parse(input: &str) -> Option<Self> {
        let trimmed = input.trim();
        if let Ok(datetime) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S") {
            return Some(Self {
                datetime,
                has_time: true,
            });
        }
        if let Ok(date) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
            return Some(Self {
                datetime: date.and_time(NaiveTime::MIN),
                has_time: false,
            });
        }
        // `YYYY-MM` (DataView's month-precision date literal).
        if let Some((year, month)) = trimmed.split_once('-') {
            if year.len() == 4 && month.len() == 2 {
                if let (Ok(year), Ok(month)) = (year.parse::<i32>(), month.parse::<u32>()) {
                    if let Some(date) = NaiveDate::from_ymd_opt(year, month, 1) {
                        return Some(Self {
                            datetime: date.and_time(NaiveTime::MIN),
                            has_time: false,
                        });
                    }
                }
            }
        }
        // ISO strings with fractional seconds / zone suffixes.
        if let Ok(datetime) = chrono::DateTime::parse_from_rfc3339(trimmed) {
            return Some(Self {
                datetime: datetime.naive_local(),
                has_time: true,
            });
        }
        let date_part = trimmed.get(..10)?;
        let date = NaiveDate::parse_from_str(date_part, "%Y-%m-%d").ok()?;
        Some(Self {
            datetime: date.and_time(NaiveTime::MIN),
            has_time: trimmed.len() > 10,
        })
    }

    pub fn timestamp(&self) -> i64 {
        self.datetime.and_utc().timestamp()
    }

    pub fn iso_date(&self) -> String {
        self.datetime.format("%Y-%m-%d").to_string()
    }

    pub fn iso_datetime(&self) -> String {
        self.datetime.format("%Y-%m-%dT%H:%M:%S").to_string()
    }
}

/// A link value with DataView's display/subpath/embed metadata.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LinkValue {
    pub path: String,
    pub display: Option<String>,
    pub subpath: Option<String>,
    pub embed: bool,
    pub kind: LinkType,
}

impl LinkValue {
    pub fn markdown(&self) -> String {
        let mut out = String::from(if self.embed { "![[" } else { "[[" });
        out.push_str(&self.path);
        if let Some(sub) = &self.subpath {
            out.push('#');
            if self.kind == LinkType::Block {
                out.push('^');
            }
            out.push_str(sub);
        }
        if let Some(display) = &self.display {
            out.push('|');
            out.push_str(display);
        }
        out.push_str("]]");
        out
    }
}

/// A lambda closure: parameter names, body, and captured scope.
#[derive(Debug)]
pub struct Lambda {
    pub params: Vec<String>,
    pub body: Expr,
    pub scope: Scope,
}

impl Value {
    pub fn type_name(&self) -> &'static str {
        match self {
            Value::Null => "null",
            Value::Bool(_) => "boolean",
            Value::Number(_) => "number",
            Value::Text(_) => "string",
            Value::Date(_) => "date",
            Value::Duration(_) => "duration",
            Value::Link(_) => "link",
            Value::List(_) => "array",
            Value::Object(_) => "object",
            Value::Function(_) => "function",
        }
    }

    pub fn truthy(&self) -> bool {
        match self {
            Value::Null => false,
            Value::Bool(b) => *b,
            Value::Number(n) => *n != 0.0,
            Value::Text(s) => !s.is_empty(),
            Value::Date(d) => d.timestamp() != 0,
            Value::Duration(d) => d.as_millis() != 0.0,
            Value::Link(l) => !l.path.is_empty(),
            Value::List(items) => !items.is_empty(),
            Value::Object(entries) => !entries.is_empty(),
            Value::Function(_) => true,
        }
    }

    pub fn get(&self, key: &str) -> Value {
        match self {
            Value::Object(entries) => entries
                .iter()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value.clone())
                .unwrap_or(Value::Null),
            _ => Value::Null,
        }
    }

    pub fn number(&self) -> Option<f64> {
        match self {
            Value::Number(n) => Some(*n),
            _ => None,
        }
    }

    /// DataView `Values.toString`: the display text used by `string()`,
    /// `join()`, string concatenation, and object rendering.
    pub fn to_text(&self) -> String {
        match self {
            Value::Null => "\\-".to_string(),
            Value::Bool(b) => b.to_string(),
            Value::Number(n) => format_number(*n),
            Value::Text(s) => s.clone(),
            Value::Date(d) => {
                if d.has_time {
                    d.datetime.format("%-I:%M %p - %B %d, %Y").to_string()
                } else {
                    d.datetime.format("%B %d, %Y").to_string()
                }
            }
            Value::Duration(d) => d.to_text(),
            Value::Link(l) => l.markdown(),
            Value::List(items) => items
                .iter()
                .map(Value::to_text)
                .collect::<Vec<_>>()
                .join(", "),
            Value::Object(entries) => {
                let mut out = String::from("{ ");
                for (index, (key, value)) in entries.iter().enumerate() {
                    if index > 0 {
                        out.push_str(", ");
                    }
                    let _ = write!(out, "{key}: {}", value.to_text());
                }
                out.push_str(" }");
                out
            }
            Value::Function(_) => "<function>".to_string(),
        }
    }

    /// DataView `Values.compareValue`, including the null-first and
    /// cross-type-by-type-name rules.
    pub fn compare(&self, other: &Value) -> Ordering {
        match (self, other) {
            (Value::Null, Value::Null) => Ordering::Equal,
            (Value::Null, _) => Ordering::Less,
            (_, Value::Null) => Ordering::Greater,
            _ => {
                let ta = self.type_name();
                let tb = other.type_name();
                if ta != tb {
                    return ta.cmp(tb);
                }
                match (self, other) {
                    (Value::Bool(a), Value::Bool(b)) => a.cmp(b),
                    (Value::Number(a), Value::Number(b)) => a.total_cmp(b),
                    (Value::Text(a), Value::Text(b)) => a.cmp(b),
                    (Value::Date(a), Value::Date(b)) => a.datetime.cmp(&b.datetime),
                    (Value::Duration(a), Value::Duration(b)) => {
                        a.as_millis().total_cmp(&b.as_millis())
                    }
                    (Value::Link(a), Value::Link(b)) => a
                        .path
                        .cmp(&b.path)
                        .then_with(|| link_kind_name(a.kind).cmp(link_kind_name(b.kind)))
                        .then_with(|| a.subpath.cmp(&b.subpath)),
                    (Value::List(a), Value::List(b)) => {
                        for (x, y) in a.iter().zip(b.iter()) {
                            let cmp = x.compare(y);
                            if cmp != Ordering::Equal {
                                return cmp;
                            }
                        }
                        a.len().cmp(&b.len())
                    }
                    (Value::Object(a), Value::Object(b)) => {
                        let mut keys_a: Vec<&String> = a.iter().map(|(k, _)| k).collect();
                        let mut keys_b: Vec<&String> = b.iter().map(|(k, _)| k).collect();
                        keys_a.sort();
                        keys_b.sort();
                        let key_cmp = keys_a.cmp(&keys_b);
                        if key_cmp != Ordering::Equal {
                            return key_cmp;
                        }
                        for key in keys_a {
                            let cmp = self.get(key).compare(&other.get(key));
                            if cmp != Ordering::Equal {
                                return cmp;
                            }
                        }
                        Ordering::Equal
                    }
                    _ => Ordering::Equal,
                }
            }
        }
    }

    /// Convert to the wire value. `Duration`/`Object`/`Function` have no wire
    /// variant and render as their DataView text form.
    pub fn to_typed(&self) -> TypedValue {
        match self {
            Value::Null => TypedValue::Null,
            Value::Bool(value) => TypedValue::Checkbox { value: *value },
            Value::Number(value) => TypedValue::Number { value: *value },
            Value::Text(value) => TypedValue::Text {
                value: value.clone().into(),
            },
            Value::Date(date) => {
                if date.has_time {
                    TypedValue::DateTime {
                        value: date.iso_datetime().into(),
                    }
                } else {
                    TypedValue::Date {
                        value: date.iso_date().into(),
                    }
                }
            }
            Value::Duration(duration) => TypedValue::Duration {
                value: Box::new(basalt_types::DurationValue {
                    years: duration.years,
                    months: duration.months,
                    weeks: duration.weeks,
                    days: duration.days,
                    hours: duration.hours,
                    minutes: duration.minutes,
                    seconds: duration.seconds,
                    milliseconds: duration.milliseconds,
                }),
            },
            Value::Link(link) => TypedValue::Link {
                name: Box::new(link.display.clone().unwrap_or_else(|| link.path.clone())),
                path: Box::new(link.path.clone()),
            },
            Value::List(items) => TypedValue::List {
                items: items.iter().map(Value::to_typed).collect(),
            },
            Value::Object(entries) => TypedValue::Object {
                value: Box::new(
                    entries
                        .iter()
                        .map(|(key, value)| (key.clone(), value.to_typed()))
                        .collect(),
                ),
            },
            Value::Function(_) => TypedValue::Text {
                value: "<function>".into(),
            },
        }
    }

    /// Convert an indexed value into the evaluator model.
    pub fn from_typed(value: &TypedValue) -> Value {
        match value {
            TypedValue::Null => Value::Null,
            TypedValue::Checkbox { value } => Value::Bool(*value),
            TypedValue::Number { value } => Value::Number(*value),
            TypedValue::Text { value } => Value::Text(value.to_string()),
            TypedValue::Date { value } | TypedValue::DateTime { value } => {
                match DateValue::parse(value) {
                    Some(date) => Value::Date(date),
                    None => Value::Text(value.to_string()),
                }
            }
            TypedValue::Link { name, path } => Value::Link(LinkValue {
                path: path.as_ref().clone(),
                display: if name == path {
                    None
                } else {
                    Some(name.as_ref().clone())
                },
                subpath: None,
                embed: false,
                kind: LinkType::File,
            }),
            TypedValue::List { items } => {
                Value::List(items.iter().map(Value::from_typed).collect())
            }
            TypedValue::Duration { value } => Value::Duration(DurationLit {
                years: value.years,
                months: value.months,
                weeks: value.weeks,
                days: value.days,
                hours: value.hours,
                minutes: value.minutes,
                seconds: value.seconds,
                milliseconds: value.milliseconds,
            }),
            TypedValue::Object { value } => Value::Object(
                value
                    .iter()
                    .map(|(key, value)| (key.clone(), Value::from_typed(value)))
                    .collect(),
            ),
        }
    }
}

fn link_kind_name(kind: LinkType) -> &'static str {
    match kind {
        LinkType::File => "file",
        LinkType::Header => "header",
        LinkType::Block => "block",
    }
}

fn format_number(n: f64) -> String {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    }
}

/// DataView `renderMinimalDuration`.
pub fn duration_to_text(duration: &DurationLit) -> String {
    duration.to_text()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duration_renders_like_dataview() {
        let duration = DurationLit {
            hours: 4.0,
            minutes: 15.0,
            ..DurationLit::default()
        };
        assert_eq!(duration_to_text(&duration), "4 hours, 15 minutes");
        let weeks = DurationLit {
            weeks: 1.0,
            ..DurationLit::default()
        };
        assert_eq!(duration_to_text(&weeks), "7 days");
    }

    #[test]
    fn nulls_sort_first_and_match_across_types() {
        assert_eq!(Value::Null.compare(&Value::Number(1.0)), Ordering::Less);
        assert_eq!(
            Value::Text("a".into()).compare(&Value::Number(1.0)),
            "string".cmp("number")
        );
    }
}
