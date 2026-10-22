use serde_json::{json, Value};

use crate::types::{ObsidianFiles, SettingScope};

use super::{read_json, Candidate};

const PLUGIN_IDS: &[(&str, &str)] = &[
    ("backlink", "backlinks"),
    ("canvas", "canvas"),
    ("command-palette", "command-palette"),
    ("daily-notes", "dailies"),
    ("graph", "graph"),
    ("templates", "templates"),
];

pub(super) fn append(files: &ObsidianFiles, out: &mut Vec<Candidate>) {
    let Some(value) = read_json(files, "core-plugins.json", SettingScope::Vault, out) else {
        return;
    };
    let Some(enabled) = value.as_array() else {
        out.push(Candidate::skip(
            "core-plugins.json",
            "enabledPlugins",
            "expected array of plugin ids",
            SettingScope::Vault,
        ));
        return;
    };
    let malformed = enabled.iter().filter(|item| !item.is_string()).count();
    if malformed > 0 {
        out.push(Candidate::skip(
            "core-plugins.json",
            "enabledPlugins",
            "ignored non-string plugin entries",
            SettingScope::Vault,
        ));
    }
    let enabled: std::collections::HashSet<&str> = enabled.iter().filter_map(Value::as_str).collect();
    let native: serde_json::Map<String, Value> = PLUGIN_IDS
        .iter()
        .map(|(obsidian, basalt)| ((*basalt).to_owned(), json!(enabled.contains(obsidian))))
        .collect();
    out.push(Candidate::new(
        "core-plugins.json",
        "enabledPlugins",
        Value::Object(native),
        SettingScope::Vault,
    ));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn maps_only_native_plugin_toggles() {
        let files = ObsidianFiles {
            files: HashMap::from([(
                "core-plugins.json".into(),
                br#"["canvas","daily-notes","community-plugin"]"#.to_vec(),
            )]),
            unreadable: Vec::new(),
        };
        let mut entries = Vec::new();
        append(&files, &mut entries);
        assert_eq!(
            entries[0].value,
            Some(json!({
                "backlinks": false,
                "canvas": true,
                "command-palette": false,
                "dailies": true,
                "graph": false,
                "templates": false
            }))
        );
    }

    #[test]
    fn malformed_entries_are_skipped_with_reason() {
        let files = ObsidianFiles {
            files: HashMap::from([(
                "core-plugins.json".into(),
                br#"["canvas",42]"#.to_vec(),
            )]),
            unreadable: Vec::new(),
        };
        let mut entries = Vec::new();
        append(&files, &mut entries);
        assert!(entries.iter().any(|entry| entry.value.is_none() && entry.reason.is_some()));
        assert!(entries.iter().any(|entry| entry.value.is_some()));
    }
}
