/// Convert an epoch-day count to a civil (year, month, day) triple using the
/// Howard Hinnant civil date algorithm (no `chrono` dependency).
pub(crate) fn date_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let d = doy - (153 * mp + 2) / 5 + 1;
    let yr = if m <= 2 { y + 1 } else { y };
    (yr as i32, m as u32, d as u32)
}

/// Return today's date as (year, month, day).
pub(crate) fn current_date() -> (i32, u32, u32) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    date_from_days((secs / 86400) as i64)
}

/// Return a file's last-modified date as (year, month, day), falling back to
/// today when the mtime is unavailable. Used for `by_date` organization.
pub(crate) fn file_mtime_date(path: &std::path::Path) -> (i32, u32, u32) {
    use std::time::UNIX_EPOCH;
    let mtime = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() / 86400_u64);
    match mtime {
        Some(days) => date_from_days(days as i64),
        None => current_date(),
    }
}
