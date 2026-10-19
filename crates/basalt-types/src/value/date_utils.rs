//! ISO-8601 date and datetime string parsing.

use chrono::{DateTime, NaiveDate};

/// Parse a `YYYY-MM-DD` date string to a UNIX timestamp.
pub fn parse_date_ts(s: &str) -> Option<i64> {
    let nd = NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()?;
    Some(nd.and_hms_opt(0, 0, 0)?.and_utc().timestamp())
}

/// Parse an ISO-8601 datetime string (RFC-3339 or bare `YYYY-MM-DD`) to a UNIX timestamp.
pub fn parse_datetime_ts(s: &str) -> Option<i64> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        Some(dt.timestamp())
    } else if let Ok(nd) = NaiveDate::parse_from_str(s, "%Y-%m-%d") {
        Some(nd.and_hms_opt(0, 0, 0)?.and_utc().timestamp())
    } else {
        None
    }
}

/// True for the exact `YYYY-MM-DD` shape (10 ASCII bytes).
#[inline]
pub(crate) fn is_iso_date_str(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && [0, 1, 2, 3, 5, 6, 8, 9]
            .iter()
            .all(|&i| b[i].is_ascii_digit())
}
