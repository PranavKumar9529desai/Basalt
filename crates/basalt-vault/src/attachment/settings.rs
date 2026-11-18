//! Typed attachment rules: the policy part of [`crate::attachment`]. Placement
//! knowledge lives here; see the module docs for the caller contract.
//!
//! Pure: no clock, no IO, no config reads. The caller supplies `now` through
//! [`resolve_at`]; [`resolve`] uses the current clock.

use std::collections::HashMap;

use chrono::{DateTime, Local};
use serde_json::Value;
use thiserror::Error;

use super::naming::{
    expand, join_segments, sanitize_segment, NamingContext, DEFAULT_ATTACHMENT_DATE_FORMAT,
};

/// What can go wrong while turning a [`Request`] into a [`Placement`].
#[derive(Debug, Error)]
pub enum PlacementError {
    /// The path template resolved outside the vault (a `..` walk, a Windows
    /// drive path, or a UNC share).
    #[error("attachment path escapes vault: {0}")]
    EscapesVault(String),
}

/// One placement question: a file, optionally owned by a note.
#[derive(Debug)]
pub struct Request<'a> {
    /// Vault-relative, forward slashes. `None` = no owning note.
    pub note_path: Option<&'a str>,
    /// Name as delivered, extension optional.
    pub original_name: &'a str,
    /// Resolved extension, no dot. Drives override selection, not the name —
    /// the actual file keeps the caller's extension.
    pub extension: &'a str,
    /// Content hash, used only by the `${md5}` token.
    pub md5: &'a str,
}

/// The effective placement rules for one note (or for one excluded extension).
#[derive(Debug, Clone)]
struct AttachmentPolicy {
    path_template: String,
    name_template: String,
    date_format: String,
}

/// Every policy the settings map can produce, precomputed so `for_note` only
/// ever hands out borrowed references.
#[derive(Debug)]
pub struct Settings {
    /// `attachmentFolder`, also the value of `${attachmentfolder}`.
    folder: String,
    global: AttachmentPolicy,
    /// Keyed by normalised note/folder path, sorted deepest first.
    overrides: Vec<(String, AttachmentPolicy)>,
    /// Normalised folder prefixes that skip overrides.
    exclude_paths: Vec<String>,
    /// Lowercase extensions saved under their original name.
    exclude_extensions: Vec<String>,
    /// Policy for an excluded extension: global path, original name.
    excluded_extension: AttachmentPolicy,
}

/// A resolved destination: vault-relative directory (may be empty) + file stem.
/// `dir` carries no leading slash and no `..` segment; `stem` is sanitised and
/// never empty. Joining `dir` under the vault root and appending the caller's
/// extension is always safe.
#[derive(Debug, PartialEq, Eq)]
pub struct Placement {
    pub dir: String,
    pub stem: String,
}

impl Settings {
    pub fn from_map(settings: &HashMap<String, Value>) -> Self {
        let get_str = |key: &str| {
            settings
                .get(key)
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or("")
        };
        let non_empty = |key: &str| {
            let value = get_str(key);
            (!value.is_empty()).then(|| value.to_string())
        };

        let folder = non_empty("attachmentFolder").unwrap_or_else(|| "_attachments".to_string());
        let naming = non_empty("attachmentNaming").unwrap_or_else(|| "{original_name}".to_string());
        let explicit_name_template = non_empty("attachmentNameTemplate");

        let path_template = non_empty("attachmentPathTemplate")
            .unwrap_or_else(|| legacy_path_template(get_str("attachmentOrganization")));
        let name_template = explicit_name_template
            .clone()
            .unwrap_or_else(|| legacy_name_template(&naming));
        let mut date_format = non_empty("attachmentDateFormat")
            .unwrap_or_else(|| DEFAULT_ATTACHMENT_DATE_FORMAT.to_string());
        if naming == "{date}-{original_name}" && explicit_name_template.is_none() {
            // The legacy date-naming rule is fixed at YYYYMMDD.
            date_format = "YYYYMMDD".to_string();
        }

        let global = AttachmentPolicy {
            path_template,
            name_template,
            date_format,
        };

        let mut overrides: Vec<(String, AttachmentPolicy)> = settings
            .get("attachmentOverrides")
            .and_then(Value::as_object)
            .map(|map| {
                map.iter()
                    .filter_map(|(key, value)| {
                        let key = normalize_key(key);
                        (!key.is_empty()).then(|| (key, merge_override(&global, value)))
                    })
                    .collect()
            })
            .unwrap_or_default();
        // Deepest ancestor first, so the first prefix hit is the most specific.
        overrides.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then_with(|| a.0.cmp(&b.0)));

        let exclude_paths = string_list(settings.get("attachmentExcludePaths"))
            .into_iter()
            .map(|p| normalize_key(&p))
            .filter(|p| !p.is_empty())
            .collect();
        let exclude_extensions = string_list(settings.get("attachmentExcludeExtensions"))
            .into_iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect::<Vec<_>>();

        let excluded_extension = AttachmentPolicy {
            path_template: global.path_template.clone(),
            name_template: "${originalname}".to_string(),
            date_format: global.date_format.clone(),
        };

        Self {
            folder,
            global,
            overrides,
            exclude_paths,
            exclude_extensions,
            excluded_extension,
        }
    }

    /// Whether the effective path template for this note/extension references
    /// a `${date…}` token. The caller needs this before resolving: date-filed
    /// assets keep their own mtime instead of the current clock.
    pub fn uses_date_template(&self, note_path: Option<&str>, extension: &str) -> bool {
        crate::attachment::naming::template_uses_date(
            &self.for_note(note_path, extension).path_template,
        )
    }

    /// Effective policy for a note path and the resolved extension.
    ///
    /// Precedence: excluded extension → excluded path → exact note override →
    /// deepest ancestor folder override → global.
    fn for_note(&self, note_path: Option<&str>, extension: &str) -> &AttachmentPolicy {
        let ext = extension.trim_start_matches('.').to_ascii_lowercase();
        if self.exclude_extensions.contains(&ext) {
            return &self.excluded_extension;
        }
        let note = note_path.map(normalize_key).unwrap_or_default();
        if note.is_empty() {
            return &self.global;
        }
        if self
            .exclude_paths
            .iter()
            .any(|prefix| path_has_prefix(&note, prefix))
        {
            return &self.global;
        }
        if let Some((_, policy)) = self.overrides.iter().find(|(key, _)| key == &note) {
            return policy;
        }
        if let Some((_, policy)) = self
            .overrides
            .iter()
            .find(|(key, _)| path_has_prefix(&note, key))
        {
            return policy;
        }
        &self.global
    }
}

/// Turn a [`Request`] into a [`Placement`]. Takes the timestamp explicitly so
/// this crate stays clock-free (no `Local::now()` in library code); the host
/// adapter passes `Local::now()`, tests pass a fixed timestamp.
pub fn resolve_at(
    settings: &Settings,
    req: &Request<'_>,
    now: DateTime<Local>,
) -> Result<Placement, PlacementError> {
    let policy = settings.for_note(req.note_path, req.extension);
    let ctx = NamingContext {
        note_path: req.note_path,
        original_name: req.original_name,
        extension: req.extension,
        md5: req.md5,
        attachment_folder: &settings.folder,
        now,
    };
    // `join_segments` drops the empty first segment, so a template of
    // `${notepath}/x` with no owning note (`""`) resolves to `x`, not `/x`.
    let dir = join_segments(&expand(&policy.path_template, &ctx, &policy.date_format));
    if escapes_vault(&dir) {
        return Err(PlacementError::EscapesVault(policy.path_template.clone()));
    }
    // `sanitize_segment` maps an empty expansion to "attachment", so the stem
    // is always usable.
    let stem = sanitize_segment(&expand(&policy.name_template, &ctx, &policy.date_format));
    Ok(Placement { dir, stem })
}

/// A joined directory would escape `vault_root.join(dir)` only as a `..` walk,
/// a Windows drive path (`C:/x` — absolute there, a plain folder here), or a
/// UNC share. A leading `/` cannot: `join_segments` produces no leading slash.
fn escapes_vault(dir: &str) -> bool {
    dir.starts_with('\\')
        || dir.as_bytes().get(1) == Some(&b':')
        || dir.split('/').any(|segment| segment == "..")
}

/// Legacy `attachmentOrganization` → path template, used while
/// `attachmentPathTemplate` is empty.
fn legacy_path_template(organization: &str) -> String {
    match organization {
        "by_note" => "${attachmentfolder}/${notename}",
        "by_type" => "${attachmentfolder}/${filetype}",
        "by_date" => "${attachmentfolder}/${date:YYYY-MM}",
        "vault_root" => "",
        "same_folder" => "${notepath}",
        "subfolder" => "${notepath}/${attachmentfolder}",
        // "flat" and anything unknown.
        _ => "${attachmentfolder}",
    }
    .to_string()
}

/// Legacy `attachmentNaming` → name template, used while
/// `attachmentNameTemplate` is empty. `{n}` is a collision counter applied by
/// the caller, so it contributes no template token.
fn legacy_name_template(naming: &str) -> String {
    match naming {
        "{note_name}-{n}" => "${notename}",
        "{date}-{original_name}" => "${date:YYYYMMDD}-${originalname}",
        _ => "${originalname}",
    }
    .to_string()
}

fn merge_override(base: &AttachmentPolicy, value: &Value) -> AttachmentPolicy {
    let field = |key: &str, fallback: &str| {
        value
            .get(key)
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| fallback.to_string())
    };
    AttachmentPolicy {
        path_template: field("pathTemplate", &base.path_template),
        name_template: field("nameTemplate", &base.name_template),
        date_format: field("dateFormat", &base.date_format),
    }
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Strip surrounding separators and unify to forward slashes. Case is
/// significant (paths are case-sensitive on Linux).
fn normalize_key(key: &str) -> String {
    key.replace('\\', "/").trim_matches('/').to_string()
}

/// Whether `path` is `prefix` itself or lives under it (segment boundary).
fn path_has_prefix(path: &str, prefix: &str) -> bool {
    path == prefix
        || path
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('/'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn map(pairs: &[(&str, Value)]) -> HashMap<String, Value> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect()
    }

    fn now() -> DateTime<Local> {
        Local.with_ymd_and_hms(2026, 10, 21, 13, 5, 9).unwrap()
    }

    fn req<'a>(note_path: Option<&'a str>, extension: &'a str) -> Request<'a> {
        Request {
            note_path,
            original_name: "photo.png",
            extension,
            md5: "abc123",
        }
    }

    fn placed(settings: &Settings, note_path: Option<&str>, extension: &str) -> Placement {
        resolve_at(settings, &req(note_path, extension), now()).unwrap()
    }

    #[test]
    fn legacy_organizations_map_to_path_templates() {
        let cases = [
            ("flat", "_attachments"),
            ("by_note", "_attachments/report"),
            ("by_type", "_attachments/images"),
            ("by_date", "_attachments/2026-10"),
            ("vault_root", ""),
            ("same_folder", "projects"),
            ("subfolder", "projects/_attachments"),
            ("nonsense", "_attachments"),
        ];
        for (organization, expected) in cases {
            let settings =
                Settings::from_map(&map(&[("attachmentOrganization", organization.into())]));
            let target = placed(&settings, Some("projects/report.md"), "png");
            assert_eq!(target.dir, expected, "organization {organization}");
            assert_eq!(target.stem, "photo", "organization {organization}");
        }
    }

    #[test]
    fn legacy_naming_maps_to_name_templates() {
        let cases = [
            ("{original_name}", "photo"),
            ("{note_name}-{n}", "report"),
            ("{date}-{original_name}", "20261021-photo"),
        ];
        for (naming, expected) in cases {
            let settings = Settings::from_map(&map(&[("attachmentNaming", naming.into())]));
            let target = placed(&settings, Some("projects/report.md"), "png");
            assert_eq!(target.stem, expected, "naming {naming}");
        }
    }

    #[test]
    fn explicit_templates_win_over_legacy_keys() {
        let settings = Settings::from_map(&map(&[
            ("attachmentOrganization", "flat".into()),
            ("attachmentNaming", "{original_name}".into()),
            ("attachmentPathTemplate", "${notepath}".into()),
            ("attachmentNameTemplate", "${notename}-${date}".into()),
            ("attachmentDateFormat", "YYYY-MM-DD".into()),
        ]));
        let global = settings.for_note(Some("projects/report.md"), "png");
        assert_eq!(global.path_template, "${notepath}");
        assert_eq!(global.name_template, "${notename}-${date}");
        assert_eq!(global.date_format, "YYYY-MM-DD");
        let target = placed(&settings, Some("projects/report.md"), "png");
        assert_eq!(target.dir, "projects");
        assert_eq!(target.stem, "report-2026-10-21");
    }

    #[test]
    fn overrides_inherit_absent_fields_and_apply_by_depth() {
        let settings = Settings::from_map(&map(&[
            ("attachmentPathTemplate", "${attachmentfolder}".into()),
            ("attachmentNameTemplate", "${originalname}".into()),
            (
                "attachmentOverrides",
                serde_json::json!({
                    "/projects/": { "pathTemplate": "${notepath}" },
                    "projects/report.md": { "nameTemplate": "IMG-${date}" },
                    "projects/deep": { "nameTemplate": "DEEP-${date}" },
                }),
            ),
        ]));

        assert_eq!(placed(&settings, None, "png").dir, "_attachments");

        let exact = placed(&settings, Some("projects/report.md"), "png");
        assert_eq!(
            exact.dir, "_attachments",
            "exact override inherits the global path template"
        );
        assert_eq!(exact.stem, "IMG-20261021");

        let folder = placed(&settings, Some("projects/other.md"), "png");
        assert_eq!(folder.dir, "projects");
        assert_eq!(folder.stem, "photo");

        let deeper = placed(&settings, Some("projects/deep/x.md"), "png");
        assert_eq!(
            deeper.stem, "DEEP-20261021",
            "deepest ancestor wins over the shallower folder"
        );
        assert_eq!(
            deeper.dir, "_attachments",
            "an override inherits unspecified fields from the global policy"
        );

        assert_eq!(
            placed(&settings, Some("notes/x.md"), "png").dir,
            "_attachments"
        );
    }

    #[test]
    fn excluded_paths_and_extensions_beat_overrides() {
        let settings = Settings::from_map(&map(&[
            ("attachmentPathTemplate", "${notepath}".into()),
            (
                "attachmentOverrides",
                serde_json::json!({ "projects": { "nameTemplate": "IMG" } }),
            ),
            ("attachmentExcludePaths", serde_json::json!(["projects"])),
            ("attachmentExcludeExtensions", serde_json::json!([".Png"])),
        ]));

        let excluded_path = placed(&settings, Some("projects/report.md"), "pdf");
        assert_eq!(excluded_path.stem, "photo");

        let excluded_ext = placed(&settings, Some("projects/report.md"), "png");
        assert_eq!(excluded_ext.stem, "photo");
        assert_eq!(excluded_ext.dir, "projects");

        // Sibling folder sharing a name prefix is not excluded.
        let not_excluded = placed(&settings, Some("projects2/report.md"), "pdf");
        assert_eq!(not_excluded.stem, "photo");
    }

    #[test]
    fn resolve_rejects_escaping_paths_and_sanitises_stems() {
        let settings = Settings::from_map(&map(&[
            ("attachmentPathTemplate", "../outside".into()),
            ("attachmentNameTemplate", "a/b".into()),
        ]));
        let err = resolve_at(&settings, &req(None, "png"), now()).unwrap_err();
        assert!(err.to_string().contains("escapes vault"), "{err}");

        let ok = Settings::from_map(&map(&[
            ("attachmentPathTemplate", "a//b/".into()),
            ("attachmentNameTemplate", "a/b".into()),
        ]));
        let target = resolve_at(&ok, &req(None, "png"), now()).unwrap();
        assert_eq!(target.dir, "a/b");
        assert_eq!(target.stem, "a-b");
    }

    #[test]
    fn resolve_rejects_windows_absolute_directories() {
        let settings =
            Settings::from_map(&map(&[("attachmentPathTemplate", "${notepath}".into())]));

        let err = resolve_at(
            &settings,
            &req(Some("C:/vault/notes/report.md"), "png"),
            now(),
        )
        .unwrap_err();
        assert!(
            err.to_string().contains("escapes vault"),
            "a drive-absolute template must not resolve outside the vault: {err}"
        );

        // A Unix-absolute note path is vault-relative once joined (vault paths
        // carry no leading slash), so it stays inside the vault.
        let target = resolve_at(
            &settings,
            &req(Some("/tmp/vault/notes/report.md"), "png"),
            now(),
        )
        .unwrap();
        assert_eq!(target.dir, "tmp/vault/notes");
    }
}
