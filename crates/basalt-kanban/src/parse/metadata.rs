use crate::types::CardMetadata;

/// Extract a trailing `^blockid` (plugin's `removeBlockId`:
/// `\s+\^([a-zA-Z0-9-]+)$` on the first line).
pub(crate) fn extract_block_id(title_raw: &str) -> Option<String> {
    let first = title_raw.lines().next().unwrap_or(title_raw);
    let trimmed = first.trim_end();
    let space = trimmed.rfind(' ')?;
    let id = &trimmed[space + 1..];
    if space > 0
        && id.starts_with('^')
        && id.len() > 1
        && id[1..]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        Some(id[1..].to_string())
    } else {
        None
    }
}

/// Display-only metadata: classic `@YYYY-MM-DD` dates, `@@HH:MM` times, and
/// `#tag` hashtags, scanned from the first line without a regex dependency.
pub(crate) fn extract_metadata(title_raw: &str) -> CardMetadata {
    let first = title_raw.lines().next().unwrap_or(title_raw);
    let mut meta = CardMetadata::default();

    let bytes = first.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'@' => {
                // `@@HH:MM` time trigger (longest match first).
                if i + 1 < bytes.len() && bytes[i + 1] == b'@' {
                    if let Some((end, time)) = scan_fixed(first, i + 2, b':', 2, 2) {
                        if meta.time.is_none() {
                            meta.time = Some(time);
                        }
                        i = end;
                        continue;
                    }
                    i += 2;
                    continue;
                }
                // `@YYYY-MM-DD` date trigger.
                if let Some((end, date)) = scan_date(first, i + 1) {
                    if meta.date.is_none() {
                        meta.date = Some(date);
                    }
                    i = end;
                    continue;
                }
                i += 1;
            }
            b'#' => {
                let start = i + 1;
                let mut j = start;
                while j < bytes.len() {
                    let c = bytes[j];
                    if c.is_ascii_alphanumeric() || c == b'/' || c == b'-' || c == b'_' {
                        j += 1;
                    } else {
                        break;
                    }
                }
                if j > start {
                    let tag = format!("#{}", &first[start..j]);
                    if !meta.tags.contains(&tag) {
                        meta.tags.push(tag);
                    }
                    i = j;
                    continue;
                }
                i += 1;
            }
            _ => i += 1,
        }
    }
    meta
}

/// Scan `d1` digits, a separator, `d2` digits starting at `start`; return the
/// consumed end index and the matched text.
pub(crate) fn scan_fixed(
    s: &str,
    start: usize,
    sep: u8,
    d1: usize,
    d2: usize,
) -> Option<(usize, String)> {
    let bytes = s.as_bytes();
    let end1 = start + d1;
    if end1 > bytes.len() {
        return None;
    }
    if !bytes[start..end1].iter().all(u8::is_ascii_digit) {
        return None;
    }
    if bytes.get(end1) != Some(&sep) {
        return None;
    }
    let end2 = end1 + 1 + d2;
    if end2 > bytes.len() {
        return None;
    }
    if !bytes[end1 + 1..end2].iter().all(u8::is_ascii_digit) {
        return None;
    }
    Some((end2, s[start..end2].to_string()))
}

/// Scan a full `YYYY-MM-DD` date starting at `start`; return the consumed
/// end index and the matched text.
pub(crate) fn scan_date(s: &str, start: usize) -> Option<(usize, String)> {
    let bytes = s.as_bytes();
    let mut i = start;
    let mut seg = 0usize; // digit count in the current segment
    let mut dashes = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            seg += 1;
            if dashes == 0 && seg > 4 {
                return None;
            }
            i += 1;
        } else if bytes[i] == b'-' && (seg == 4 || seg == 2) {
            dashes += 1;
            seg = 0;
            i += 1;
        } else {
            break;
        }
    }
    if dashes == 2 && seg == 2 {
        Some((i, s[start..i].to_string()))
    } else {
        None
    }
}
