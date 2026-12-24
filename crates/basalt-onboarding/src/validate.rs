use serde_json::Value;

use crate::types::{SettingScope, SettingsSchema};

pub const IMPORT_KEYS: &[&str] = &[
    "theme",
    "accentColor",
    "fontSize",
    "fontFamily",
    "textFontFamily",
    "monospaceFontFamily",
    "attachmentFolder",
    "attachmentOrganization",
    "newLinkFormat",
    "defaultNoteLocation",
    "readableLineLength",
    "strictLineBreaks",
    "showLineNumbers",
    "foldHeading",
    "autoPairBrackets",
    "vimMode",
    "tabSize",
    "defaultViewMode",
    "dailyNotesFolder",
    "dailyNoteDateFormat",
    "dailyNoteTemplate",
    "templateFolder",
    "enabledPlugins",
];

/// The tier that owns a setting, derived from the canonical Rust schema.
pub fn scope_of(key: &str) -> Option<SettingScope> {
    SettingsSchema::scope_of(key)
}

pub fn validate_target(key: &str, value: &Value) -> Result<(), &'static str> {
    if SettingsSchema::scope_of(key).is_none() || !IMPORT_KEYS.contains(&key) {
        return Err("unknown import key");
    }
    match key {
        "theme" => enum_set(value, "theme"),
        "accentColor" => match value.as_str() {
            Some(color)
                if color.len() == 7
                    && color.starts_with('#')
                    && color[1..].bytes().all(|b| b.is_ascii_hexdigit()) =>
            {
                Ok(())
            }
            _ => Err("invalid hex color"),
        },
        "fontSize" => match value.as_u64() {
            Some(12..=24) => Ok(()),
            _ => Err("font size must be between 12 and 24"),
        },
        "fontFamily" | "textFontFamily" | "monospaceFontFamily" => {
            let family = value.as_str().ok_or("expected font family string")?;
            if family.contains('\0') || family.len() > 128 {
                return Err("expected bounded text");
            }
            // Membership in `get_system_fonts()` is checked by the appearance
            // decoder, which emits a skip for uninstalled families. A bare
            // bounded-text check here would bless values the decoder rejects,
            // so the validator requires the decoder's canonical single-family
            // shape: no list separators, no surrounding quotes, non-empty.
            if family.contains(',') || family.is_empty() {
                return Err("expected a single installed font family");
            }
            let trimmed = family.trim_matches(['\'', '"']);
            if trimmed.is_empty() || trimmed.len() != family.len() {
                return Err("expected a single installed font family");
            }
            Ok(())
        }
        "attachmentFolder" | "dailyNotesFolder" | "dailyNoteTemplate" | "templateFolder" => {
            let path = value.as_str().ok_or("expected string path")?;
            if path.len() > 1024
                || path.starts_with('/')
                || path.contains('\\')
                || path.contains('\0')
                || path.split('/').any(|part| part == "..")
            {
                return Err("unsafe or oversized vault-relative path");
            }
            Ok(())
        }
        "attachmentOrganization" => enum_set(value, "attachmentOrganization"),
        "newLinkFormat" => enum_set(value, "newLinkFormat"),
        "defaultNoteLocation" => enum_set(value, "defaultNoteLocation"),
        "defaultViewMode" => enum_set(value, "defaultViewMode"),
        "tabSize" => enum_set(value, "tabSize"),
        "dailyNoteDateFormat" => bounded_text(value, 128),
        "readableLineLength" | "strictLineBreaks" | "showLineNumbers" | "foldHeading"
        | "autoPairBrackets" | "vimMode" => value.as_bool().map(|_| ()).ok_or("expected boolean"),
        "enabledPlugins" => {
            let map = value.as_object().ok_or("expected plugin toggle object")?;
            if map.iter().any(|(id, enabled)| {
                ![
                    "backlinks",
                    "canvas",
                    "command-palette",
                    "dailies",
                    "graph",
                    "templates",
                ]
                .contains(&id.as_str())
                    || !enabled.is_boolean()
            }) {
                return Err("unknown plugin id or non-boolean toggle");
            }
            Ok(())
        }
        _ => Err("unsupported import key"),
    }
}

fn enum_string(value: &Value, allowed: &[&str]) -> Result<(), &'static str> {
    match value.as_str() {
        Some(value) if allowed.contains(&value) => Ok(()),
        _ => Err("unsupported setting value"),
    }
}

fn enum_set(value: &Value, key: &str) -> Result<(), &'static str> {
    let allowed = DECLARED_SETS
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, values)| *values)
        .ok_or("unsupported setting value")?;
    enum_string(value, allowed)
}

/// Declared value sets mirrored from the TypeScript settings unions.
/// The `settings-import-contract` vitest asserts these match `settings-data.ts`.
pub const DECLARED_SETS: &[(&str, &[&str])] = &[
    (
        "attachmentOrganization",
        &[
            "flat",
            "by_note",
            "by_type",
            "by_date",
            "vault_root",
            "same_folder",
            "subfolder",
        ],
    ),
    ("newLinkFormat", &["wikilink", "markdown"]),
    ("defaultNoteLocation", &["vault-root", "same-folder"]),
    ("defaultViewMode", &["live-preview", "reading"]),
    ("tabSize", &["2", "4", "tab"]),
    ("theme", &["dark", "light"]),
];

fn bounded_text(value: &Value, max_len: usize) -> Result<(), &'static str> {
    match value.as_str() {
        Some(text) if !text.contains('\0') && text.len() <= max_len => Ok(()),
        _ => Err("expected bounded text"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_values_outside_basalt_setting_unions() {
        assert!(validate_target("newLinkFormat", &json!("relative")).is_err());
        assert!(validate_target("tabSize", &json!("8")).is_err());
        assert!(validate_target("defaultNoteLocation", &json!("specified-folder")).is_err());
        assert!(validate_target("enabledPlugins", &json!({"community-plugin": true})).is_err());
        assert!(validate_target("futureSetting", &json!(true)).is_err());
    }

    #[test]
    fn accepts_supported_values_and_scopes_every_import_key() {
        for key in IMPORT_KEYS {
            let declared = SettingsSchema::scope_of(key)
                .unwrap_or_else(|| panic!("missing schema entry for {key}"));
            assert_eq!(scope_of(key), Some(declared), "scope drift for {key}");
        }
        assert_eq!(scope_of("misspelledKey"), None);
        assert!(validate_target("newLinkFormat", &json!("markdown")).is_ok());
        assert!(validate_target("enabledPlugins", &json!({"canvas": true})).is_ok());
    }

    #[test]
    fn schema_defaults_are_importable_for_declared_sets() {
        for (key, allowed) in DECLARED_SETS {
            let default = SettingsSchema::default_value(key)
                .unwrap_or_else(|| panic!("missing schema default for {key}"));
            let default = default.as_str().unwrap_or_else(|| {
                panic!("declared-set default for {key} must be a string")
            });
            assert!(
                allowed.contains(&default),
                "{key} default {default:?} is not in its declared set"
            );
        }
    }

    #[test]
    fn declared_sets_accept_members_and_reject_outsiders() {
        for (key, allowed) in DECLARED_SETS {
            assert!(!allowed.is_empty(), "empty declared set for {key}");
            for value in *allowed {
                assert!(
                    validate_target(key, &json!(value)).is_ok(),
                    "{key} should accept {value}"
                );
            }
            assert!(
                validate_target(key, &json!("__no_such_value__")).is_err(),
                "{key} should reject unknown values"
            );
        }
    }
}
