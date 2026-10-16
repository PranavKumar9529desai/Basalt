//! Recurrence rule parsing and next-occurrence calculation.
//!
//! Rules arrive as plain text from the signifier parser (e.g. "every day",
//! "every 2 weeks on Tuesday"). `when_done` is a separate flag — the parser
//! strips the suffix before the rule reaches this module.

use chrono::{Datelike, Duration, Local, NaiveDate};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecurrenceUnit {
    Day,
    Week,
    Month,
    Year,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RecurrenceRule {
    pub step: u32,
    pub unit: RecurrenceUnit,
}

/// Parse a recurrence rule string. Returns None for unrecognised text.
/// Covers: `every day|week|month|year`, `every N days|weeks|months|years`,
/// `every <weekday>` (step=1, unit=Week).
#[must_use]
pub fn parse_recurrence_rule(rule: &str) -> Option<RecurrenceRule> {
    let text = rule.trim().to_lowercase();
    let text = text.strip_prefix("every ")?.trim();

    // "every <weekday>" — step=1, unit=Week
    if is_weekday(text) {
        return Some(RecurrenceRule {
            step: 1,
            unit: RecurrenceUnit::Week,
        });
    }

    // "every N <unit>"
    let parts: Vec<&str> = text.split_whitespace().collect();
    if parts.len() == 2 {
        if let Ok(step) = parts[0].parse::<u32>() {
            let unit = match parts[1].trim_end_matches('s') {
                "day" => RecurrenceUnit::Day,
                "week" => RecurrenceUnit::Week,
                "month" => RecurrenceUnit::Month,
                "year" => RecurrenceUnit::Year,
                _ => return None,
            };
            return Some(RecurrenceRule { step, unit });
        }
    }

    // "every <unit>" — step=1
    let unit = match text.trim_end_matches('s') {
        "day" => RecurrenceUnit::Day,
        "week" => RecurrenceUnit::Week,
        "month" => RecurrenceUnit::Month,
        "year" => RecurrenceUnit::Year,
        _ => return None,
    };
    Some(RecurrenceRule { step: 1, unit })
}

fn is_weekday(s: &str) -> bool {
    matches!(
        s,
        "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday"
    )
}

/// Compute the next occurrence date. When `when_done` is true the anchor is
/// today; otherwise it is the task's due date. Month/year addition clamps to
/// the last day of the target month.
#[must_use]
pub fn calculate_next_occurrence(
    base_date: NaiveDate,
    rule: &RecurrenceRule,
    when_done: bool,
    today: NaiveDate,
) -> Option<NaiveDate> {
    let anchor = if when_done { today } else { base_date };

    match rule.unit {
        RecurrenceUnit::Day => Some(anchor + Duration::days(rule.step as i64)),
        RecurrenceUnit::Week => Some(anchor + Duration::weeks(rule.step as i64)),
        RecurrenceUnit::Month => add_months_clamped(anchor, rule.step),
        RecurrenceUnit::Year => add_years_clamped(anchor, rule.step),
    }
}

fn add_months_clamped(date: NaiveDate, months: u32) -> Option<NaiveDate> {
    let total_months = date.year() * 12 + date.month() as i32 - 1 + months as i32;
    let new_year = total_months.div_euclid(12);
    let new_month = total_months.rem_euclid(12) + 1;
    let new_day = date.day().min(days_in_month(new_year, new_month as u32));
    NaiveDate::from_ymd_opt(new_year, new_month as u32, new_day)
}

fn add_years_clamped(date: NaiveDate, years: u32) -> Option<NaiveDate> {
    let new_year = date.year() + years as i32;
    let new_day = date.day().min(days_in_month(new_year, date.month()));
    NaiveDate::from_ymd_opt(new_year, date.month(), new_day)
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

/// Today's date in local timezone — the anchor for `when done` recurrence.
#[must_use]
pub fn today() -> NaiveDate {
    Local::now().date_naive()
}
/// Compute the next due date string for a recurring task. Returns the
/// formatted `YYYY-MM-DD` string, or None if the rule is unparseable.
#[must_use]
pub fn next_recurrence_due(
    due_str: Option<&str>,
    rule_text: &str,
    when_done: bool,
) -> Option<String> {
    let rule = parse_recurrence_rule(rule_text)?;
    let base = due_str
        .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
        .unwrap_or_else(today);
    let next = calculate_next_occurrence(base, &rule, when_done, today())?;
    Some(next.format("%Y-%m-%d").to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_every_day() {
        let rule = parse_recurrence_rule("every day").unwrap();
        assert_eq!(rule.step, 1);
        assert_eq!(rule.unit, RecurrenceUnit::Day);
    }

    #[test]
    fn parses_every_n_weeks() {
        let rule = parse_recurrence_rule("every 2 weeks").unwrap();
        assert_eq!(rule.step, 2);
        assert_eq!(rule.unit, RecurrenceUnit::Week);
    }

    #[test]
    fn parses_every_month() {
        let rule = parse_recurrence_rule("every month").unwrap();
        assert_eq!(rule.step, 1);
        assert_eq!(rule.unit, RecurrenceUnit::Month);
    }

    #[test]
    fn parses_weekday() {
        let rule = parse_recurrence_rule("every Tuesday").unwrap();
        assert_eq!(rule.step, 1);
        assert_eq!(rule.unit, RecurrenceUnit::Week);
    }

    #[test]
    fn rejects_garbage() {
        assert!(parse_recurrence_rule("sometimes").is_none());
        assert!(parse_recurrence_rule("").is_none());
    }

    #[test]
    fn next_day_from_due_date() {
        let base = NaiveDate::from_ymd_opt(2026, 10, 12).unwrap();
        let rule = RecurrenceRule {
            step: 1,
            unit: RecurrenceUnit::Day,
        };
        let next = calculate_next_occurrence(base, &rule, false, base).unwrap();
        assert_eq!(next, NaiveDate::from_ymd_opt(2026, 10, 13).unwrap());
    }

    #[test]
    fn next_month_clamps_jan_31() {
        let base = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        let rule = RecurrenceRule {
            step: 1,
            unit: RecurrenceUnit::Month,
        };
        let next = calculate_next_occurrence(base, &rule, false, base).unwrap();
        assert_eq!(next, NaiveDate::from_ymd_opt(2026, 2, 28).unwrap());
    }

    #[test]
    fn next_year_clamps_feb_29() {
        let base = NaiveDate::from_ymd_opt(2024, 2, 29).unwrap();
        let rule = RecurrenceRule {
            step: 1,
            unit: RecurrenceUnit::Year,
        };
        let next = calculate_next_occurrence(base, &rule, false, base).unwrap();
        assert_eq!(next, NaiveDate::from_ymd_opt(2025, 2, 28).unwrap());
    }

    #[test]
    fn when_done_anchors_to_today() {
        let due = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 10, 12).unwrap();
        let rule = RecurrenceRule {
            step: 1,
            unit: RecurrenceUnit::Day,
        };
        let next = calculate_next_occurrence(due, &rule, true, today).unwrap();
        assert_eq!(next, NaiveDate::from_ymd_opt(2026, 10, 13).unwrap());
    }
}
