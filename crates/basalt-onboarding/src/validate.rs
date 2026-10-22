use serde_json::Value;

use crate::types::SettingScope;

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

pub fn scope_of(key: &str) -> Option<SettingScope> {
    Some(match key {
        "theme" | "accentColor" | "fontSize" | "fontFamily" | "textFontFamily"
        | "monospaceFontFamily" => SettingScope::App,
        "attachmentFolder" | "attachmentOrganization" | "newLinkFormat"
        | "defaultNoteLocation" | "readableLineLength" | "strictLineBreaks"
        | "showLineNumbers" | "foldHeading" | "autoPairBrackets" | "vimMode"
        | "tabSize" | "defaultViewMode" | "dailyNotesFolder" | "dailyNoteDateFormat"
        | "dailyNoteTemplate" | "templateFolder" | "enabledPlugins" => SettingScope::Vault,
        _ => return None,
    })
}

pub fn validate_target(key: &str, value: &Value) -> Result<(), &'static str> {
    if !IMPORT_KEYS.contains(&key) {
        return Err("unknown import key");
    }
    match key {
        "theme" => enum_string(value, &["dark", "light"]),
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
        "fontFamily" | "textFontFamily" | "monospaceFontFamily" => bounded_text(value, 128),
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
        "attachmentOrganization" => enum_string(
            value,
            &["flat", "by_note", "by_type", "by_date", "vault_root", "same_folder", "subfolder"],
        ),
        "newLinkFormat" => enum_string(value, &["wikilink", "markdown"]),
        "defaultNoteLocation" => enum_string(value, &["vault-root", "same-folder"]),
        "defaultViewMode" => enum_string(value, &["live-preview", "reading"]),
        "tabSize" => enum_string(value, &["2", "4", "tab"]),
        "dailyNoteDateFormat" => bounded_text(value, 128),
        "readableLineLength" | "strictLineBreaks" | "showLineNumbers" | "foldHeading"
        | "autoPairBrackets" | "vimMode" => value
            .as_bool()
            .map(|_| ())
            .ok_or("expected boolean"),
        "enabledPlugins" => {
            let map = value.as_object().ok_or("expected plugin toggle object")?;
            if map.iter().any(|(id, enabled)| {
                !["backlinks", "canvas", "command-palette", "dailies", "graph", "templates"]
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
            assert!(scope_of(key).is_some(), "missing scope for {key}");
        }
        assert!(validate_target("newLinkFormat", &json!("markdown")).is_ok());
        assert!(validate_target("enabledPlugins", &json!({"canvas": true})).is_ok());
    }
}
