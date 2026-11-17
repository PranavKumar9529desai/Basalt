use serde_json::json;

use crate::types::{ObsidianFiles, SettingScope};

use super::{add_bool, read_json, Candidate};

pub(super) fn append(files: &ObsidianFiles, out: &mut Vec<Candidate>) {
    let Some(data) = read_json(files, "app.json", SettingScope::Vault, out) else {
        return;
    };
    for (field, key) in [
        ("readableLineLength", "readableLineLength"),
        ("strictLineBreaks", "strictLineBreaks"),
        ("showLineNumber", "showLineNumbers"),
        ("foldHeading", "foldHeading"),
        ("autoPairBrackets", "autoPairBrackets"),
        ("vimMode", "vimMode"),
    ] {
        add_bool(out, "app.json", &data, field, key);
    }
    if let Some(value) = data.get("useMarkdownLinks") {
        match value.as_bool() {
            Some(true) => out.push(Candidate::new(
                "app.json",
                "newLinkFormat",
                json!("markdown"),
                SettingScope::Vault,
            )),
            Some(false) => out.push(Candidate::new(
                "app.json",
                "newLinkFormat",
                json!("wikilink"),
                SettingScope::Vault,
            )),
            None => out.push(Candidate::skip(
                "app.json",
                "newLinkFormat",
                "expected boolean",
                SettingScope::Vault,
            )),
        }
    }
    if let Some(value) = data.get("defaultViewMode") {
        match value.as_str() {
            Some("source") => out.push(Candidate::new(
                "app.json",
                "defaultViewMode",
                json!("live-preview"),
                SettingScope::Vault,
            )),
            Some("preview") => out.push(Candidate::new(
                "app.json",
                "defaultViewMode",
                json!("reading"),
                SettingScope::Vault,
            )),
            Some(_) => out.push(Candidate::skip(
                "app.json",
                "defaultViewMode",
                "unsupported view mode",
                SettingScope::Vault,
            )),
            None => out.push(Candidate::skip(
                "app.json",
                "defaultViewMode",
                "expected string",
                SettingScope::Vault,
            )),
        }
    }
    if let Some(value) = data.get("useTab") {
        match value.as_bool() {
            Some(true) => out.push(Candidate::new(
                "app.json",
                "tabSize",
                json!("tab"),
                SettingScope::Vault,
            )),
            Some(false) => match data.get("tabSize").and_then(|size| size.as_u64()) {
                Some(2) => out.push(Candidate::new(
                    "app.json",
                    "tabSize",
                    json!("2"),
                    SettingScope::Vault,
                )),
                Some(4) => out.push(Candidate::new(
                    "app.json",
                    "tabSize",
                    json!("4"),
                    SettingScope::Vault,
                )),
                _ => out.push(Candidate::skip(
                    "app.json",
                    "tabSize",
                    "only 2- or 4-space indentation is supported",
                    SettingScope::Vault,
                )),
            },
            None => out.push(Candidate::skip(
                "app.json",
                "tabSize",
                "expected boolean",
                SettingScope::Vault,
            )),
        }
    }
    if let Some(value) = data.get("newFileLocation") {
        match value.as_str() {
            Some("root") => out.push(Candidate::new(
                "app.json",
                "defaultNoteLocation",
                json!("vault-root"),
                SettingScope::Vault,
            )),
            Some("current") => out.push(Candidate::new(
                "app.json",
                "defaultNoteLocation",
                json!("same-folder"),
                SettingScope::Vault,
            )),
            Some("folder") => out.push(Candidate::skip(
                "app.json",
                "defaultNoteLocation",
                "specified-folder needs a destination path setting",
                SettingScope::Vault,
            )),
            Some(_) => out.push(Candidate::skip(
                "app.json",
                "defaultNoteLocation",
                "unsupported note location",
                SettingScope::Vault,
            )),
            None => out.push(Candidate::skip(
                "app.json",
                "defaultNoteLocation",
                "expected string",
                SettingScope::Vault,
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::collections::HashMap;

    #[test]
    fn translates_link_style_and_does_not_import_path_style() {
        let files = ObsidianFiles {
            files: HashMap::from([(
                "app.json".into(),
                br#"{"useMarkdownLinks":true,"newLinkFormat":"relative"}"#.to_vec(),
            )]),
            unreadable: Vec::new(),
        };
        let mut entries = Vec::new();
        append(&files, &mut entries);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].key, "newLinkFormat");
        assert_eq!(entries[0].value, Some(Value::String("markdown".into())));
    }
}
