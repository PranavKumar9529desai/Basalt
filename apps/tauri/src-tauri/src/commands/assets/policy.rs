//! One typed attachment policy shared by every path that moves bytes into the
//! vault: save, bulk reorganize, and rename-follow. Placement knowledge lives
//! here only; callers read the resolved [`Target`] instead of re-deriving
//! folder and name rules from raw settings.

use std::collections::HashMap;

use serde_json::Value;

use crate::error::{AppError, AppResult};

use super::naming::{
    expand, join_segments, sanitize_segment, NamingContext, DEFAULT_ATTACHMENT_DATE_FORMAT,
};

/// The effective placement rules for one note (or for one excluded extension).
#[derive(Debug, Clone, Default)]
pub(crate) struct AttachmentPolicy {
    pub path_template: String,
    pub name_template: String,
    pub date_format: String,
}

/// Every policy the settings map can produce, precomputed so `for_note` only
/// ever hands out borrowed references.
pub(crate) struct AttachmentSettings {
    /// `attachmentFolder`, also the value of `${attachmentfolder}`.
    pub folder: String,
    pub global: AttachmentPolicy,
    /// Keyed by normalised note/folder path, sorted deepest first.
    pub overrides: Vec<(String, AttachmentPolicy)>,
    /// Normalised folder prefixes that skip overrides.
    pub exclude_paths: Vec<String>,
    /// Lowercase extensions saved under their original name.
    pub exclude_extensions: Vec<String>,
    /// Policy for an excluded extension: global path, original name.
    pub excluded_extension: AttachmentPolicy,
}

/// A resolved destination: vault-relative directory (may be empty) + file stem.
#[derive(Debug)]
pub(crate) struct Target {
    pub dir: String,
    pub stem: String,
}

impl AttachmentSettings {
    pub(crate) fn from_map(settings: &HashMap<String, Value>) -> Self {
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

    /// Effective policy for a note path and the resolved extension.
    ///
    /// Precedence: excluded extension → excluded path → exact note override →
    /// deepest ancestor folder override → global.
    pub(crate) fn for_note(&self, note_path: Option<&str>, extension: &str) -> &AttachmentPolicy {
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

/// Expand a policy's templates into a concrete destination.
pub(crate) fn resolve(policy: &AttachmentPolicy, ctx: &NamingContext<'_>) -> AppResult<Target> {
    // `join_segments` drops the empty first segment, so a template of
    // `${notepath}/x` with no owning note (`""`) resolves to `x`, not `/x`.
    let dir = join_segments(&expand(&policy.path_template, ctx, &policy.date_format));
    if escapes_vault(&dir) {
        return Err(AppError::Validation(format!(
            "attachment path escapes vault: {}",
            policy.path_template
        )));
    }
    // `sanitize_segment` maps an empty expansion to "attachment", so the stem
    // is always usable.
    let stem = sanitize_segment(&expand(&policy.name_template, ctx, &policy.date_format));
    Ok(Target { dir, stem })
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
    use chrono::{Local, TimeZone};

    fn map(pairs: &[(&str, Value)]) -> HashMap<String, Value> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect()
    }

    fn ctx<'a>(note_path: Option<&'a str>) -> NamingContext<'a> {
        NamingContext {
            note_path,
            original_name: "photo.png",
            extension: "png",
            md5: "abc123",
            attachment_folder: "_attachments",
            now: Local.with_ymd_and_hms(2026, 10, 21, 13, 5, 9).unwrap(),
        }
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
                AttachmentSettings::from_map(&map(&[("attachmentOrganization", organization.into())]));
            let policy = settings.for_note(Some("projects/report.md"), "png");
            let target = resolve(policy, &ctx(Some("projects/report.md"))).unwrap();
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
            let settings = AttachmentSettings::from_map(&map(&[("attachmentNaming", naming.into())]));
            let policy = settings.for_note(Some("projects/report.md"), "png");
            let target = resolve(policy, &ctx(Some("projects/report.md"))).unwrap();
            assert_eq!(target.stem, expected, "naming {naming}");
        }
    }

    #[test]
    fn explicit_templates_win_over_legacy_keys() {
        let settings = AttachmentSettings::from_map(&map(&[
            ("attachmentOrganization", "flat".into()),
            ("attachmentNaming", "{original_name}".into()),
            ("attachmentPathTemplate", "${notepath}".into()),
            ("attachmentNameTemplate", "${notename}-${date}".into()),
            ("attachmentDateFormat", "YYYY-MM-DD".into()),
        ]));
        let policy = settings.for_note(Some("projects/report.md"), "png");
        assert_eq!(policy.path_template, "${notepath}");
        assert_eq!(policy.name_template, "${notename}-${date}");
        assert_eq!(policy.date_format, "YYYY-MM-DD");
    }

    #[test]
    fn overrides_inherit_absent_fields_and_apply_by_depth() {
        let settings = AttachmentSettings::from_map(&map(&[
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

        let global = settings.for_note(None, "png");
        assert_eq!(global.path_template, "${attachmentfolder}");

        let exact = settings.for_note(Some("projects/report.md"), "png");
        assert_eq!(
            exact.path_template, "${attachmentfolder}",
            "exact override inherits the global path template"
        );
        assert_eq!(exact.name_template, "IMG-${date}");

        let folder = settings.for_note(Some("projects/other.md"), "png");
        assert_eq!(folder.path_template, "${notepath}");
        assert_eq!(folder.name_template, "${originalname}");

        let deeper = settings.for_note(Some("projects/deep/x.md"), "png");
        assert_eq!(
            deeper.name_template, "DEEP-${date}",
            "deepest ancestor wins over the shallower folder"
        );
        assert_eq!(
            deeper.path_template, "${attachmentfolder}",
            "an override inherits unspecified fields from the global policy"
        );

        let outside = settings.for_note(Some("notes/x.md"), "png");
        assert_eq!(outside.path_template, "${attachmentfolder}");
    }

    #[test]
    fn excluded_paths_and_extensions_beat_overrides() {
        let settings = AttachmentSettings::from_map(&map(&[
            ("attachmentPathTemplate", "${notepath}".into()),
            (
                "attachmentOverrides",
                serde_json::json!({ "projects": { "nameTemplate": "IMG" } }),
            ),
            ("attachmentExcludePaths", serde_json::json!(["projects"])),
            ("attachmentExcludeExtensions", serde_json::json!([".Png"])),
        ]));

        let excluded_path = settings.for_note(Some("projects/report.md"), "pdf");
        assert_eq!(excluded_path.name_template, "${originalname}");

        let excluded_ext = settings.for_note(Some("projects/report.md"), "png");
        assert_eq!(excluded_ext.name_template, "${originalname}");
        assert_eq!(excluded_ext.path_template, "${notepath}");

        // Sibling folder sharing a name prefix is not excluded.
        let not_excluded = settings.for_note(Some("projects2/report.md"), "pdf");
        assert_eq!(not_excluded.name_template, "${originalname}");
    }

    #[test]
    fn resolve_rejects_escaping_paths_and_sanitises_stems() {
        let settings = AttachmentSettings::from_map(&map(&[
            ("attachmentPathTemplate", "../outside".into()),
            ("attachmentNameTemplate", "a/b".into()),
        ]));
        let policy = settings.for_note(None, "png");
        let err = resolve(policy, &ctx(None)).unwrap_err();
        assert!(err.to_string().contains("escapes vault"), "{err}");

        let ok = AttachmentSettings::from_map(&map(&[
            ("attachmentPathTemplate", "a//b/".into()),
            ("attachmentNameTemplate", "a/b".into()),
        ]));
        let target = resolve(ok.for_note(None, "png"), &ctx(None)).unwrap();
        assert_eq!(target.dir, "a/b");
        assert_eq!(target.stem, "a-b");
    }

    #[test]
    fn resolve_rejects_windows_absolute_directories() {
        let settings = AttachmentSettings::from_map(&map(&[(
            "attachmentPathTemplate",
            "${notepath}".into(),
        )]));

        let err = resolve(settings.for_note(None, "png"), &ctx(Some("C:/vault/notes/report.md")))
            .unwrap_err();
        assert!(
            err.to_string().contains("escapes vault"),
            "a drive-absolute template must not resolve outside the vault: {err}"
        );

        // A Unix-absolute note path is vault-relative once joined (vault paths
        // carry no leading slash), so it stays inside the vault.
        let target =
            resolve(settings.for_note(None, "png"), &ctx(Some("/tmp/vault/notes/report.md")))
                .unwrap();
        assert_eq!(target.dir, "tmp/vault/notes");
    }
}
