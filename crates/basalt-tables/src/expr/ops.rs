//! Binary operators and comparison semantics, ported from DataView's
//! `expression/binaryop.ts` and `data-model/value.ts`.

use std::cmp::Ordering;

use basalt_parser::query::{BinOp, CompareOp, DurationLit};
use chrono::{Datelike, Duration as ChronoDuration, NaiveDateTime};

use super::value::{DateValue, LinkValue, Value};

/// Evaluate an arithmetic operator. Unsupported combinations yield `Null`
/// (DataView raises a query error; the engine treats unrepresentable
/// expressions as no value rather than aborting the whole query).
pub fn binary(op: BinOp, left: &Value, right: &Value) -> Value {
    match op {
        BinOp::Add => add(left, right),
        BinOp::Sub => sub(left, right),
        BinOp::Mul => mul(left, right),
        BinOp::Div => div(left, right),
        BinOp::Rem => rem(left, right),
    }
}

fn add(left: &Value, right: &Value) -> Value {
    match (left, right) {
        (Value::Number(a), Value::Number(b)) => Value::Number(a + b),
        (Value::Text(a), b) => Value::Text(format!("{a}{}", b.to_text())),
        (a, Value::Text(b)) => Value::Text(format!("{}{b}", a.to_text())),
        (Value::Date(date), Value::Duration(duration)) => {
            Value::Date(add_duration(date, duration, 1.0))
        }
        (Value::Duration(duration), Value::Date(date)) => {
            Value::Date(add_duration(date, duration, 1.0))
        }
        (Value::Duration(a), Value::Duration(b)) => Value::Duration(duration_add(a, b, 1.0)),
        (Value::List(a), Value::List(b)) => {
            let mut items = a.clone();
            items.extend(b.iter().cloned());
            Value::List(items)
        }
        (Value::Object(a), Value::Object(b)) => {
            let mut entries = a.clone();
            for (key, value) in b {
                if let Some(existing) = entries.iter_mut().find(|(k, _)| k == key) {
                    existing.1 = value.clone();
                } else {
                    entries.push((key.clone(), value.clone()));
                }
            }
            Value::Object(entries)
        }
        (Value::Null, Value::Null)
        | (Value::Date(_), Value::Null)
        | (Value::Null, Value::Date(_)) => Value::Null,
        _ => Value::Null,
    }
}

fn sub(left: &Value, right: &Value) -> Value {
    match (left, right) {
        (Value::Number(a), Value::Number(b)) => Value::Number(a - b),
        (Value::Date(a), Value::Date(b)) => Value::Duration(diff_dates(a, b)),
        (Value::Date(date), Value::Duration(duration)) => {
            Value::Date(add_duration(date, duration, -1.0))
        }
        (Value::Duration(a), Value::Duration(b)) => Value::Duration(duration_add(a, b, -1.0)),
        (Value::Null, Value::Null)
        | (Value::Date(_), Value::Null)
        | (Value::Null, Value::Date(_)) => Value::Null,
        _ => Value::Null,
    }
}

fn mul(left: &Value, right: &Value) -> Value {
    match (left, right) {
        (Value::Number(a), Value::Number(b)) => Value::Number(a * b),
        (Value::Text(text), Value::Number(count)) => repeat_text(text, *count),
        (Value::Number(count), Value::Text(text)) => repeat_text(text, *count),
        (Value::Duration(duration), Value::Number(count)) => {
            Value::Duration(duration_scale(duration, *count))
        }
        (Value::Number(count), Value::Duration(duration)) => {
            Value::Duration(duration_scale(duration, *count))
        }
        _ => Value::Null,
    }
}

/// Bound text repetition so a typo'd literal cannot exhaust memory.
const MAX_REPEAT_LEN: f64 = 100_000.0;

fn repeat_text(text: &str, count: f64) -> Value {
    if !count.is_finite() || count > MAX_REPEAT_LEN {
        return Value::Null;
    }
    Value::Text(text.repeat(count.max(0.0) as usize))
}

fn div(left: &Value, right: &Value) -> Value {
    match (left, right) {
        (Value::Number(a), Value::Number(b)) => Value::Number(a / b),
        (Value::Duration(duration), Value::Number(count)) => {
            if *count == 0.0 {
                Value::Null
            } else {
                Value::Duration(duration_scale(duration, 1.0 / count))
            }
        }
        _ => Value::Null,
    }
}

fn rem(left: &Value, right: &Value) -> Value {
    match (left, right) {
        (Value::Number(a), Value::Number(b)) => Value::Number(a % b),
        _ => Value::Null,
    }
}

/// Evaluate a comparison operator with DataView semantics (null sorts first,
/// cross-type comparisons use the type name).
pub fn compare(op: CompareOp, left: &Value, right: &Value) -> bool {
    let ordering = left.compare(right);
    match op {
        CompareOp::Eq => ordering == Ordering::Equal,
        CompareOp::Ne => ordering != Ordering::Equal,
        CompareOp::Lt => ordering == Ordering::Less,
        CompareOp::Gt => ordering == Ordering::Greater,
        CompareOp::Le => ordering != Ordering::Greater,
        CompareOp::Ge => ordering != Ordering::Less,
        CompareOp::In => contains(right, left),
        CompareOp::Contains => contains(left, right),
    }
}

/// DataView `contains`: recursive over arrays, substring for strings, key
/// lookup for objects, equality otherwise.
pub fn contains(haystack: &Value, needle: &Value) -> bool {
    match (haystack, needle) {
        (Value::List(items), needle) => items.iter().any(|item| contains(item, needle)),
        (Value::Text(haystack), Value::Text(needle)) => haystack.contains(needle),
        (Value::Object(entries), Value::Text(key)) => entries.iter().any(|(k, _)| k == key),
        _ => haystack.compare(needle) == Ordering::Equal,
    }
}

/// DataView `econtains`: list membership without recursion into nested arrays.
pub fn econtains(haystack: &Value, needle: &Value) -> bool {
    match (haystack, needle) {
        (Value::List(items), needle) => items
            .iter()
            .any(|item| item.compare(needle) == Ordering::Equal),
        (Value::Text(haystack), Value::Text(needle)) => haystack.contains(needle),
        (Value::Object(entries), Value::Text(key)) => entries.iter().any(|(k, _)| k == key),
        _ => haystack.compare(needle) == Ordering::Equal,
    }
}

pub fn icontains(haystack: &Value, needle: &Value) -> bool {
    match (haystack, needle) {
        (Value::List(items), needle) => items.iter().any(|item| icontains(item, needle)),
        (Value::Text(haystack), Value::Text(needle)) => {
            haystack.to_lowercase().contains(&needle.to_lowercase())
        }
        (Value::Object(entries), Value::Text(key)) => entries
            .iter()
            .any(|(k, _)| k.to_lowercase() == key.to_lowercase()),
        _ => haystack.compare(needle) == Ordering::Equal,
    }
}

// ---------------------------------------------------------------------------
// Date and duration arithmetic
// ---------------------------------------------------------------------------

fn duration_scale(duration: &DurationLit, factor: f64) -> DurationLit {
    DurationLit {
        years: duration.years * factor,
        months: duration.months * factor,
        weeks: duration.weeks * factor,
        days: duration.days * factor,
        hours: duration.hours * factor,
        minutes: duration.minutes * factor,
        seconds: duration.seconds * factor,
        milliseconds: duration.milliseconds * factor,
    }
}

fn duration_add(a: &DurationLit, b: &DurationLit, sign: f64) -> DurationLit {
    DurationLit {
        years: a.years + b.years * sign,
        months: a.months + b.months * sign,
        weeks: a.weeks + b.weeks * sign,
        days: a.days + b.days * sign,
        hours: a.hours + b.hours * sign,
        minutes: a.minutes + b.minutes * sign,
        seconds: a.seconds + b.seconds * sign,
        milliseconds: a.milliseconds + b.milliseconds * sign,
    }
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let next = if month == 12 {
        chrono::NaiveDate::from_ymd_opt(year + 1, 1, 1)
    } else {
        chrono::NaiveDate::from_ymd_opt(year, month + 1, 1)
    };
    next.and_then(|d| d.pred_opt())
        .map(|d| d.day())
        .unwrap_or(28)
}

fn add_months(datetime: NaiveDateTime, months: i64) -> NaiveDateTime {
    let total = datetime.year() as i64 * 12 + (datetime.month() as i64 - 1) + months;
    let year = (total.div_euclid(12)) as i32;
    let month = (total.rem_euclid(12) + 1) as u32;
    let day = datetime.day().min(days_in_month(year, month));
    chrono::NaiveDate::from_ymd_opt(year, month, day)
        .unwrap_or_else(|| datetime.date())
        .and_time(datetime.time())
}

/// Add (or subtract) a duration from a date, month/year units first so
/// calendar arithmetic matches Luxon.
fn add_duration(date: &DateValue, duration: &DurationLit, sign: f64) -> DateValue {
    let mut datetime = date.datetime;
    datetime = add_months(datetime, (duration.years * 12.0 * sign) as i64);
    datetime = add_months(datetime, (duration.months * sign) as i64);
    let days = (duration.weeks * 7.0 + duration.days) * sign;
    let millis = (duration.hours * 3_600_000.0
        + duration.minutes * 60_000.0
        + duration.seconds * 1_000.0
        + duration.milliseconds)
        * sign;
    datetime += ChronoDuration::milliseconds((days * 86_400_000.0) as i64);
    datetime += ChronoDuration::milliseconds(millis as i64);
    DateValue {
        datetime,
        has_time: date.has_time
            || duration.hours != 0.0
            || duration.minutes != 0.0
            || duration.seconds != 0.0
            || duration.milliseconds != 0.0,
    }
}

/// Calendar difference `a - b`, in DataView's normalized units.
fn diff_dates(a: &DateValue, b: &DateValue) -> DurationLit {
    if a.datetime == b.datetime {
        return DurationLit::default();
    }
    if a.datetime > b.datetime {
        return calendar_diff(b.datetime, a.datetime);
    }
    let mut duration = calendar_diff(a.datetime, b.datetime);
    duration.years = -duration.years;
    duration.months = -duration.months;
    duration.days = -duration.days;
    duration.hours = -duration.hours;
    duration.minutes = -duration.minutes;
    duration.seconds = -duration.seconds;
    duration.milliseconds = -duration.milliseconds;
    duration
}

fn calendar_diff(start: NaiveDateTime, end: NaiveDateTime) -> DurationLit {
    let mut years = end.year() - start.year();
    let mut cursor = add_months(start, years as i64 * 12);
    if cursor > end {
        years -= 1;
        cursor = add_months(start, years as i64 * 12);
    }
    let mut months = (end.year() as i64 * 12 + end.month() as i64)
        - (cursor.year() as i64 * 12 + cursor.month() as i64);
    let mut month_cursor = add_months(cursor, months);
    if month_cursor > end {
        months -= 1;
        month_cursor = add_months(cursor, months);
    }
    let delta = end - month_cursor;
    let total_ms = delta.num_milliseconds();
    // Luxon `shiftToAll().normalize()` folds whole weeks out of days.
    let total_days = total_ms / 86_400_000;
    let weeks = total_days / 7;
    let days = total_days % 7;
    let rem_ms = total_ms % 86_400_000;
    let hours = rem_ms / 3_600_000;
    let rem_ms = rem_ms % 3_600_000;
    let minutes = rem_ms / 60_000;
    let rem_ms = rem_ms % 60_000;
    let seconds = rem_ms / 1_000;
    let milliseconds = rem_ms % 1_000;
    DurationLit {
        years: years as f64,
        months: months as f64,
        days: days as f64,
        hours: hours as f64,
        minutes: minutes as f64,
        seconds: seconds as f64,
        milliseconds: milliseconds as f64,
        weeks: weeks as f64,
    }
}

/// DataView `meta(link)` object.
pub fn link_meta(link: &LinkValue) -> Value {
    Value::Object(vec![
        (
            "display".to_string(),
            link.display.clone().map(Value::Text).unwrap_or(Value::Null),
        ),
        ("embed".to_string(), Value::Bool(link.embed)),
        ("path".to_string(), Value::Text(link.path.clone())),
        (
            "subpath".to_string(),
            link.subpath.clone().map(Value::Text).unwrap_or(Value::Null),
        ),
        (
            "type".to_string(),
            Value::Text(
                match link.kind {
                    basalt_parser::query::LinkType::File => "file",
                    basalt_parser::query::LinkType::Header => "header",
                    basalt_parser::query::LinkType::Block => "block",
                }
                .to_string(),
            ),
        ),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn date_difference_matches_dataview_units() {
        let duration = diff_dates(
            &DateValue::parse("2021-05-04").unwrap(),
            &DateValue::parse("1997-05-17").unwrap(),
        );
        assert_eq!(duration.years, 23.0);
        assert_eq!(duration.months, 11.0);
        // 17 days normalizes to 2 weeks + 3 days (Luxon shiftToAll).
        assert_eq!(duration.weeks, 2.0);
        assert_eq!(duration.days, 3.0);
    }

    #[test]
    fn date_plus_month_clamps_day() {
        let result = add_duration(
            &DateValue::parse("2020-01-31").unwrap(),
            &DurationLit {
                months: 1.0,
                ..DurationLit::default()
            },
            1.0,
        );
        assert_eq!(result.iso_date(), "2020-02-29");
    }

    #[test]
    fn string_repetition_and_concatenation() {
        assert_eq!(
            binary(BinOp::Mul, &Value::Text("a".into()), &Value::Number(3.0)).to_text(),
            "aaa"
        );
        assert_eq!(
            binary(BinOp::Add, &Value::Text("a".into()), &Value::Number(12.0)).to_text(),
            "a12"
        );
    }

    #[test]
    fn unbounded_string_repeat_returns_null() {
        assert!(matches!(
            binary(BinOp::Mul, &Value::Text("a".into()), &Value::Number(1e12)),
            Value::Null
        ));
    }

    #[test]
    fn null_comparisons_follow_dataview() {
        assert!(compare(CompareOp::Eq, &Value::Null, &Value::Null));
        assert!(compare(CompareOp::Lt, &Value::Null, &Value::Number(1.0)));
    }
}
