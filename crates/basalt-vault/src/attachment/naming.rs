//! Token expansion for attachment destinations: turns an Obsidian-style
//! `${token}` template into a vault-relative directory or filename stem.
//!
//! Pure — no clock, no IO, no config reads. `resolve_at` is the only entry
//! point; everything here is an implementation detail of it.

use chrono::{DateTime, Datelike, Local, Timelike};
use std::borrow::Cow;
use std::path::Path;

#[cfg(test)]
use super::Request;
use crate::asset_index::infer_file_type_by_ext;
use basalt_types::FileType;

pub(crate) const DEFAULT_ATTACHMENT_DATE_FORMAT: &str = "YYYYMMDD";

/// Everything a template can reference, resolved by the caller.
pub(crate) struct NamingContext<'a> {
    /// Vault-relative, forward slashes. `None` = no owning note.
    pub note_path: Option<&'a str>,
    /// Name as delivered, extension optional.
    pub original_name: &'a str,
    /// Resolved extension, no dot.
    pub extension: &'a str,
    pub md5: &'a str,
    /// The `attachmentFolder` setting (default `_attachments`).
    pub attachment_folder: &'a str,
    pub now: DateTime<Local>,
}

impl<'a> NamingContext<'a> {
    #[cfg(test)]
    pub fn from_request(
        req: &Request<'a>,
        attachment_folder: &'a str,
        now: DateTime<Local>,
    ) -> Self {
        NamingContext {
            note_path: req.note_path,
            original_name: req.original_name,
            extension: req.extension,
            md5: req.md5,
            attachment_folder,
            now,
        }
    }
}

/// Expand every `${token}` in `template`. Unknown tokens, a lone `$`, and an
/// unterminated `${` are copied through verbatim.
pub(super) fn expand(template: &str, ctx: &NamingContext<'_>, date_format: &str) -> String {
    let mut out = String::with_capacity(template.len());
    let mut i = 0;
    while i < template.len() {
        if template[i..].starts_with("${") {
            if let Some(end) = template[i + 2..].find('}') {
                let body = &template[i + 2..i + 2 + end];
                out.push_str(&token_value(body, ctx, date_format));
                i += 2 + end + 1;
                continue;
            }
        }
        // Advance one whole character so multi-byte text survives intact.
        let ch = template[i..].chars().next().unwrap_or_default();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn token_value(body: &str, ctx: &NamingContext<'_>, date_format: &str) -> String {
    let (name, arg) = match body.split_once(':') {
        Some((name, arg)) => (name, Some(arg)),
        None => (body, None),
    };
    let note_path = ctx.note_path;
    match name {
        "notepath" => note_dir(note_path).to_string(),
        "notename" => note_path.map(note_stem).unwrap_or("").to_string(),
        "parent" => note_dir(note_path)
            .rsplit('/')
            .next()
            .unwrap_or("")
            .to_string(),
        "originalname" => sanitize_segment(strip_ext_from_name(ctx.original_name)),
        "date" => format_date(ctx.now, arg.unwrap_or(date_format)),
        "md5" => ctx.md5.to_string(),
        "extension" => ctx.extension.to_string(),
        "filetype" => type_dir(ctx.extension).to_string(),
        "attachmentfolder" => ctx.attachment_folder.to_string(),
        _ => format!("${{{body}}}"),
    }
}

/// Whether `template` references a `${date…}` token. The `${date` prefix scan
/// matches the `"date"` arm of [`token_value`] above, so the two can never
/// disagree about what counts as a date reference.
pub(super) fn template_uses_date(template: &str) -> bool {
    let mut rest = template;
    while let Some(start) = rest.find("${date") {
        let after = &rest[start + "${date".len()..];
        if after.starts_with(':') || after.starts_with('}') {
            return true;
        }
        rest = after;
    }
    false
}

/// Directory part of a forward-slash vault path (`""` at the vault root).
fn note_dir(note_path: Option<&str>) -> &str {
    note_path
        .and_then(|p| p.rsplit_once('/'))
        .map(|(dir, _)| dir)
        .unwrap_or("")
}

/// Filename without its final extension (bare name kept when it has none).
fn note_stem(note_path: &str) -> &str {
    let file = note_path.rsplit('/').next().unwrap_or(note_path);
    match file.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => stem,
        _ => file,
    }
}

/// Format `now` with the filename-safe subset of the `moment` tokens:
/// `YYYY YY MM M DD D HH H mm m ss s SSS`, plus `[literal]` escapes. Every
/// other character is copied through unchanged. Mirrors the TypeScript
/// formatter in `features/templates/lib/date-format.ts`, restricted to tokens
/// that make sense in a filename (no month or weekday names).
pub(super) fn format_date(now: DateTime<Local>, format: &str) -> String {
    // Longest-first so `YYYY` wins over `YY` and `MM` over `M`.
    const TOKENS: [&str; 13] = [
        "YYYY", "SSS", "YY", "MM", "DD", "HH", "mm", "ss", "M", "D", "H", "m", "s",
    ];

    let chars: Vec<char> = format.chars().collect();
    let mut out = String::with_capacity(format.len() + 8);
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '[' {
            if let Some(end) = chars[i + 1..].iter().position(|&c| c == ']') {
                out.extend(&chars[i + 1..i + 1 + end]);
                i += end + 2;
                continue;
            }
        }
        let mut matched = false;
        for token in TOKENS {
            let len = token.chars().count();
            if chars.len() - i >= len && token.chars().zip(&chars[i..]).all(|(t, c)| t == *c) {
                push_date_token(&mut out, now, token);
                i += len;
                matched = true;
                break;
            }
        }
        if !matched {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}

fn push_date_token(out: &mut String, now: DateTime<Local>, token: &str) {
    use std::fmt::Write;
    let _ = match token {
        "YYYY" => write!(out, "{:04}", now.year()),
        "YY" => write!(out, "{:02}", now.year().rem_euclid(100)),
        "MM" => write!(out, "{:02}", now.month()),
        "M" => write!(out, "{}", now.month()),
        "DD" => write!(out, "{:02}", now.day()),
        "D" => write!(out, "{}", now.day()),
        "HH" => write!(out, "{:02}", now.hour()),
        "H" => write!(out, "{}", now.hour()),
        "mm" => write!(out, "{:02}", now.minute()),
        "m" => write!(out, "{}", now.minute()),
        "ss" => write!(out, "{:02}", now.second()),
        "s" => write!(out, "{}", now.second()),
        "SSS" => write!(out, "{:03}", now.timestamp_subsec_millis()),
        _ => Ok(()),
    };
}

/// `by_type` folder for an extension, using the one classifier the asset index
/// already stores on every asset.
pub(super) fn type_dir(extension: &str) -> &'static str {
    // Placement policy lives with the attachment rules, not on the shared
    // `FileType` enum — `basalt-types` stays a data-model crate.
    match infer_file_type_by_ext(extension) {
        FileType::Image => "images",
        FileType::Video => "video",
        FileType::Audio => "audio",
        FileType::Document => "documents",
        FileType::Other => "other",
    }
}

/// Strip the file extension from a name, if present and known.
fn strip_ext_from_name(name: &str) -> &str {
    let stem = Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(name);
    if stem.len() == name.len() {
        name
    } else {
        stem
    }
}

/// Extension of a file name without the dot (`"bin"` when it has none).
pub fn extension_of(file_name: &str) -> &str {
    std::path::Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("bin")
}

/// Make a string safe as a single path segment on every target OS.
pub(super) fn sanitize_segment(segment: &str) -> String {
    const REPLACED: [char; 9] = ['/', '\\', ':', '*', '?', '"', '<', '>', '|'];
    // Windows reserves these names regardless of extension ("con.png" fails to
    // create on `C:`), and a trailing `-` from illegal-char replacement reads
    // badly and can collide with the collision counter's separator.
    const WINDOWS_RESERVED: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    let mut out = String::with_capacity(segment.len());
    for ch in segment.chars() {
        if REPLACED.contains(&ch) || ch.is_control() {
            out.push('-');
        } else {
            out.push(ch);
        }
    }
    let trimmed = out.trim_matches(|c: char| c == ' ' || c == '.');
    let trimmed = trimmed.strip_suffix('-').unwrap_or(trimmed);
    if trimmed.is_empty() {
        "attachment".to_string()
    } else if WINDOWS_RESERVED
        .iter()
        .any(|r| trimmed.eq_ignore_ascii_case(r))
    {
        format!("attachment-{trimmed}")
    } else {
        trimmed.to_string()
    }
}

/// Normalise a directory template: drop empty segments, rejoin with `/`.
/// A `..` segment survives so the caller can reject the escape.
pub(super) fn join_segments(dir_template_expanded: &str) -> String {
    dir_template_expanded
        .split('/')
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

/// Normalise an absolute or vault-relative path to a forward-slash path that
/// is relative to `vault_root` (a `Cow` keeps the borrow when nothing changes).
pub fn vault_relative_path<'a>(vault_root: &Path, path: &'a str) -> Cow<'a, str> {
    match Path::new(path).strip_prefix(vault_root) {
        Ok(relative) => Cow::Owned(relative.to_string_lossy().replace('\\', "/")),
        Err(_) => Cow::Borrowed(path),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn ctx<'a>(note_path: Option<&'a str>, original_name: &'a str) -> NamingContext<'a> {
        NamingContext::from_request(
            &Request {
                note_path,
                original_name,
                extension: "png",
                md5: "9f2c1d",
            },
            "_attachments",
            Local.with_ymd_and_hms(2026, 10, 21, 13, 5, 9).unwrap(),
        )
    }

    #[test]
    fn expands_every_documented_token() {
        let c = ctx(Some("projects/report.md"), "photo.png");
        assert_eq!(expand("${notepath}", &c, "YYYYMMDD"), "projects");
        assert_eq!(expand("${notename}", &c, "YYYYMMDD"), "report");
        assert_eq!(expand("${parent}", &c, "YYYYMMDD"), "projects");
        assert_eq!(expand("${originalname}", &c, "YYYYMMDD"), "photo");
        assert_eq!(expand("${date}", &c, "YYYYMMDD"), "20261021");
        assert_eq!(expand("${md5}", &c, "YYYYMMDD"), "9f2c1d");
        assert_eq!(expand("${extension}", &c, "YYYYMMDD"), "png");
        assert_eq!(expand("${filetype}", &c, "YYYYMMDD"), "images");
        assert_eq!(
            expand("${attachmentfolder}", &c, "YYYYMMDD"),
            "_attachments"
        );
    }

    #[test]
    fn vault_root_note_has_empty_path_and_parent() {
        let c = ctx(Some("report.md"), "photo.png");
        assert_eq!(
            join_segments(&expand("${notepath}/${notename}", &c, "YYYYMMDD")),
            "report"
        );
        assert_eq!(expand("${parent}", &c, "YYYYMMDD"), "");
        assert_eq!(expand("${notename}", &c, "YYYYMMDD"), "report");
    }

    #[test]
    fn no_owning_note_yields_empty_tokens() {
        let c = ctx(None, "photo.png");
        assert_eq!(expand("${notepath}", &c, "YYYYMMDD"), "");
        assert_eq!(expand("${notename}", &c, "YYYYMMDD"), "");
        assert_eq!(expand("${parent}", &c, "YYYYMMDD"), "");
    }

    #[test]
    fn date_tokens_use_argument_then_default_format() {
        let c = ctx(Some("a.md"), "photo.png");
        assert_eq!(expand("${date:YYYY-MM-DD}", &c, "YYYYMMDD"), "2026-10-21");
        assert_eq!(expand("${date}", &c, "YYYYMMDD"), "20261021");
        // Single-letter tokens drop the pad; `[..]` is a literal escape.
        assert_eq!(
            expand("${date:YYYY-M-D_H.m.s}", &c, "YYYYMMDD"),
            "2026-10-21_13.5.9"
        );
        assert_eq!(expand("${date:[IMG-]YYYY}", &c, "YYYYMMDD"), "IMG-2026");
    }

    #[test]
    fn format_date_supports_the_documented_subset() {
        let now = Local.with_ymd_and_hms(2026, 10, 21, 13, 5, 9).unwrap();
        assert_eq!(format_date(now, "YYYYYY"), "202626");
        assert_eq!(format_date(now, "MMM"), "1010");
        assert_eq!(format_date(now, "DD/HH:mm:ss"), "21/13:05:09");
        assert_eq!(format_date(now, "SSS"), "000");
        assert_eq!(format_date(now, "literal-text"), "literal-text");
    }

    #[test]
    fn unknown_and_unterminated_tokens_are_preserved() {
        let c = ctx(Some("a.md"), "photo.png");
        assert_eq!(expand("${nope}", &c, "YYYYMMDD"), "${nope}");
        assert_eq!(expand("a${b", &c, "YYYYMMDD"), "a${b");
        assert_eq!(expand("$5 and $", &c, "YYYYMMDD"), "$5 and $");
    }

    #[test]
    fn originalname_is_sanitised() {
        let c = ctx(Some("a.md"), "a:b.png");
        assert_eq!(expand("${originalname}", &c, "YYYYMMDD"), "a-b");
    }

    #[test]
    fn sanitize_replaces_illegal_chars_and_trims() {
        assert_eq!(
            sanitize_segment("a/b\\c:d*e?f\"g<h>i|j"),
            "a-b-c-d-e-f-g-h-i-j"
        );
        assert_eq!(sanitize_segment("  .name.  "), "name");
        assert_eq!(sanitize_segment(""), "attachment");
        assert_eq!(sanitize_segment("..."), "attachment");
    }

    #[test]
    fn sanitize_rejects_windows_reserved_names_and_trailing_dash() {
        assert_eq!(sanitize_segment("con"), "attachment-con");
        assert_eq!(sanitize_segment("COM1"), "attachment-COM1");
        assert_eq!(sanitize_segment("logo-"), "logo");
    }

    #[test]
    fn join_segments_drops_empty_and_keeps_escapes() {
        assert_eq!(join_segments("a//b/"), "a/b");
        assert_eq!(join_segments("/"), "");
        assert_eq!(join_segments("../x"), "../x");
    }

    #[test]
    fn type_dir_uses_the_asset_classifier() {
        assert_eq!(type_dir("png"), "images");
        assert_eq!(type_dir("PDF"), "documents");
        assert_eq!(type_dir("mp4"), "video");
        assert_eq!(type_dir("flac"), "audio");
        assert_eq!(type_dir("xyz"), "other");
    }
}
