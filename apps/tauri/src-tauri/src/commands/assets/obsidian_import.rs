//! One-time, read-only import of the Obsidian *Attachment Management* plugin's
//! config, so a vault that already files attachments that way keeps doing so
//! after switching to Basalt.
//!
//! Native settings win: once `attachmentPathTemplate` or `attachmentNameTemplate`
//! exists, the import never runs again (which also makes it idempotent).

use std::path::Path;

use serde_json::{Map, Value};

use crate::app_state::AppState;

/// Path of the plugin config inside a vault.
const PLUGIN_DATA: &str = ".obsidian/plugins/attachment-management/data.json";

/// Import the plugin config for `vault_root` into the global settings map.
/// Silently does nothing when the plugin is absent, its config is unreadable,
/// or it carries nothing translatable.
pub(crate) fn import_attachment_management(
    state: &AppState,
    vault_root: &Path,
    app: &tauri::AppHandle,
) {
    let path = vault_root.join(PLUGIN_DATA);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(err)
            if matches!(
                err.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::InvalidData
            ) =>
        {
            return;
        }
        Err(err) => {
            eprintln!("[attachments] import skipped: {err}");
            return;
        }
    };
    let Ok(raw) = serde_json::from_str::<Value>(&text) else {
        return;
    };
    let Some(pairs) = translate(&raw) else {
        return;
    };

    let config_to_persist = {
        let mut config = state.config.write();
        if config.settings.contains_key("attachmentPathTemplate")
            || config.settings.contains_key("attachmentNameTemplate")
        {
            return;
        }
        for (key, value) in pairs {
            config.settings.insert(key, value);
        }
        config.clone()
    };
    crate::config::save_config(app, &config_to_persist);
}

/// Translate a plugin `data.json` into native settings pairs. `None` when the
/// config carries no usable placement or naming rule.
pub(crate) fn translate(raw: &Value) -> Option<Vec<(String, Value)>> {
    let attach = raw.get("attachPath")?.as_object()?;
    let global_prefix = prefix_for(attach.get("saveAttE"), attach.get("attachmentRoot"));

    let path_template = non_empty_str(attach.get("attachmentPath"))
        .map(|path| format!("{global_prefix}{path}"));
    let name_template = non_empty_str(attach.get("attachFormat"));
    if path_template.is_none() && name_template.is_none() {
        return None;
    }

    let mut pairs: Vec<(String, Value)> = Vec::new();
    if let Some(template) = path_template {
        pairs.push(("attachmentPathTemplate".into(), Value::String(template)));
    }
    if let Some(template) = name_template {
        pairs.push(("attachmentNameTemplate".into(), Value::String(template)));
    }
    if let Some(format) = non_empty_str(raw.get("dateFormat")) {
        pairs.push(("attachmentDateFormat".into(), Value::String(format)));
    }
    let overrides = translate_overrides(raw.get("overridePath"), &global_prefix);
    if !overrides.is_empty() {
        pairs.push(("attachmentOverrides".into(), Value::Object(overrides)));
    }
    let excludes = excluded_paths(raw);
    if !excludes.is_empty() {
        pairs.push((
            "attachmentExcludePaths".into(),
            Value::Array(excludes.into_iter().map(Value::String).collect()),
        ));
    }
    if let Some(auto_rename) = raw.get("autoRenameAttachment").and_then(Value::as_bool) {
        pairs.push(("renameAttachmentsWithNote".into(), Value::Bool(auto_rename)));
    }
    if let Some(extensions) = excluded_extension_pattern(raw.get("excludeExtensionPattern")) {
        pairs.push((
            "attachmentExcludeExtensions".into(),
            Value::Array(extensions.into_iter().map(Value::String).collect()),
        ));
    }

    Some(pairs)
}

/// The `saveAttE` location maps onto the prefix the plugin prepends to its own
/// `attachmentPath`.
fn prefix_for(save_att_e: Option<&Value>, attachment_root: Option<&Value>) -> String {
    match non_empty_str(save_att_e).as_deref() {
        Some("obsFolder") => "${attachmentfolder}/".to_string(),
        Some("inFolderBelow") => match non_empty_str(attachment_root) {
            Some(root) => format!("{}/", root.trim_matches('/')),
            None => String::new(),
        },
        Some("nextToNote") => "${notepath}/".to_string(),
        _ => String::new(),
    }
}

/// Each override applies the same prefix rule, inheriting the global prefix
/// when it does not name its own `saveAttE`.
fn translate_overrides(value: Option<&Value>, global_prefix: &str) -> Map<String, Value> {
    let mut out = Map::new();
    let Some(entries) = value.and_then(Value::as_object) else {
        return out;
    };
    for (key, entry) in entries {
        let Some(entry) = entry.as_object() else {
            continue;
        };
        let prefix = match entry.get("saveAttE") {
            Some(_) => prefix_for(entry.get("saveAttE"), entry.get("attachmentRoot")),
            None => global_prefix.to_string(),
        };
        let mut translated = Map::new();
        if let Some(path) = non_empty_str(entry.get("attachmentPath")) {
            translated.insert("pathTemplate".into(), Value::String(format!("{prefix}{path}")));
        }
        if let Some(name) = non_empty_str(entry.get("attachFormat")) {
            translated.insert("nameTemplate".into(), Value::String(name));
        }
        if let Some(format) = non_empty_str(entry.get("dateFormat")) {
            translated.insert("dateFormat".into(), Value::String(format));
        }
        let normalized = key.replace('\\', "/").trim_matches('/').to_string();
        if !normalized.is_empty() {
            out.insert(normalized, Value::Object(translated));
        }
    }
    out
}

/// `excludedPaths` is a `;`-separated string; `excludePathsArray` is the newer
/// array form. Both feed one list, deduplicated.
fn excluded_paths(raw: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let from_string = raw
        .get("excludedPaths")
        .and_then(Value::as_str)
        .unwrap_or_default();
    for path in from_string.split(';').map(str::trim).filter(|p| !p.is_empty()) {
        if !out.iter().any(|seen| seen == path) {
            out.push(path.to_string());
        }
    }
    if let Some(items) = raw.get("excludePathsArray").and_then(Value::as_array) {
        for path in items
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .filter(|p| !p.is_empty())
        {
            if !out.iter().any(|seen| seen == path) {
                out.push(path.to_string());
            }
        }
    }
    out
}

/// The plugin stores one regex-ish string (`^(png|jpg)$`). Import it only when
/// it is a plain alternation of extensions; anything richer is skipped out loud
/// rather than silently approximated.
fn excluded_extension_pattern(value: Option<&Value>) -> Option<Vec<String>> {
    let raw = non_empty_str(value)?;
    let mut inner = raw.as_str();
    if let Some(rest) = inner.strip_prefix('^') {
        inner = rest;
    }
    if let Some(rest) = inner.strip_suffix('$') {
        inner = rest;
    }
    if inner.len() >= 2 && inner.starts_with('(') && inner.ends_with(')') {
        inner = &inner[1..inner.len() - 1];
    }
    let is_plain_alternation = !inner.is_empty()
        && inner
            .split('|')
            .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric()));
    if !is_plain_alternation {
        eprintln!("[attachments] excludeExtensionPattern not imported: {raw}");
        return None;
    }
    Some(inner.split('|').map(str::to_string).collect())
}

fn non_empty_str(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn find<'a>(pairs: &'a [(String, Value)], key: &str) -> Option<&'a Value> {
        pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    /// The plugin's documented defaults.
    #[test]
    fn translates_plugin_defaults() {
        let raw = json!({
            "attachPath": {
                "attachmentRoot": "",
                "saveAttE": "obsFolder",
                "attachmentPath": "${notepath}/${notename}",
                "attachFormat": "IMG-${date}",
                "type": "GLOBAL"
            },
            "dateFormat": "YYYYMMDDHHmmssSSS",
            "autoRenameAttachment": true,
            "excludedPaths": "",
            "excludePathsArray": [],
            "excludeSubpaths": false,
            "originalNameStorage": [],
            "overridePath": {},
            "disableNotification": false
        });

        let pairs = translate(&raw).expect("defaults translate");
        assert_eq!(
            find(&pairs, "attachmentPathTemplate"),
            Some(&json!("${attachmentfolder}/${notepath}/${notename}"))
        );
        assert_eq!(
            find(&pairs, "attachmentNameTemplate"),
            Some(&json!("IMG-${date}"))
        );
        assert_eq!(
            find(&pairs, "attachmentDateFormat"),
            Some(&json!("YYYYMMDDHHmmssSSS"))
        );
        assert_eq!(
            find(&pairs, "renameAttachmentsWithNote"),
            Some(&json!(true))
        );
        assert!(find(&pairs, "attachmentOverrides").is_none());
    }

    #[test]
    fn translates_folder_prefix_overrides_and_excludes() {
        let raw = json!({
            "attachPath": {
                "attachmentRoot": "media",
                "saveAttE": "inFolderBelow",
                "attachmentPath": "${notename}",
                "attachFormat": "IMG-${date}"
            },
            "dateFormat": "YYYYMMDD",
            "excludedPaths": "tmp/; archive",
            "excludePathsArray": ["drafts"],
            "overridePath": {
                "/projects/": { "attachmentPath": "files", "attachFormat": "P-${date}" },
                "inbox": {
                    "saveAttE": "nextToNote",
                    "attachmentPath": "pics",
                    "dateFormat": "YYYY-MM"
                }
            }
        });

        let pairs = translate(&raw).expect("config translates");
        assert_eq!(
            find(&pairs, "attachmentPathTemplate"),
            Some(&json!("media/${notename}"))
        );
        assert_eq!(
            find(&pairs, "attachmentExcludePaths"),
            Some(&json!(["tmp/", "archive", "drafts"]))
        );

        let overrides = find(&pairs, "attachmentOverrides")
            .and_then(Value::as_object)
            .expect("overrides translated");
        assert_eq!(
            overrides.get("projects"),
            Some(&json!({
                "pathTemplate": "media/files",
                "nameTemplate": "P-${date}"
            }))
        );
        // An entry with its own `saveAttE` uses that prefix instead of the global one.
        assert_eq!(
            overrides.get("inbox"),
            Some(&json!({
                "pathTemplate": "${notepath}/pics",
                "dateFormat": "YYYY-MM"
            }))
        );
    }

    #[test]
    fn empty_attach_path_translates_to_nothing() {
        assert!(translate(&json!({ "attachPath": {} })).is_none());
        assert!(translate(&json!({})).is_none());
    }

    #[test]
    fn excludes_extension_pattern_only_when_plain_alternation() {
        let mut raw = json!({
            "attachPath": { "saveAttE": "obsFolder", "attachmentPath": "x", "attachFormat": "y" },
            "excludeExtensionPattern": "^(png|jpg)$"
        });
        let pairs = translate(&raw).unwrap();
        assert_eq!(
            find(&pairs, "attachmentExcludeExtensions"),
            Some(&json!(["png", "jpg"]))
        );

        // A real regex is skipped rather than approximated.
        raw["excludeExtensionPattern"] = json!("^(png|jpe?g)$");
        let pairs = translate(&raw).unwrap();
        assert!(find(&pairs, "attachmentExcludeExtensions").is_none());
    }
}
