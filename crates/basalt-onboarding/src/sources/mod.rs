mod app;
mod appearance;
mod attachments;
mod core_plugins;
mod daily_notes;
mod templates;

use serde_json::Value;

use crate::types::{ObsidianFiles, SettingScope};

#[derive(Debug)]
pub(crate) struct Candidate {
    pub source: String,
    pub key: String,
    pub value: Option<Value>,
    pub scope: SettingScope,
    pub reason: Option<String>,
}

impl Candidate {
    fn new(source: &str, key: &str, value: Value, scope: SettingScope) -> Self {
        Self {
            source: source.to_owned(),
            key: key.to_owned(),
            value: Some(value),
            scope,
            reason: None,
        }
    }

    fn skip(source: &str, key: &str, reason: &str, scope: SettingScope) -> Self {
        Self {
            source: source.to_owned(),
            key: key.to_owned(),
            value: None,
            scope,
            reason: Some(reason.to_owned()),
        }
    }
}

pub(crate) fn candidates(files: &ObsidianFiles, fonts: &[String]) -> Vec<Candidate> {
    let mut out = Vec::new();
    for name in &files.unreadable {
        out.push(Candidate::skip(
            name,
            "",
            "could not read file",
            SettingScope::Vault,
        ));
    }
    appearance::append(files, fonts, &mut out);
    app::append(files, &mut out);
    attachments::append(files, &mut out);
    daily_notes::append(files, &mut out);
    templates::append(files, &mut out);
    core_plugins::append(files, &mut out);
    for name in ["community-plugins.json", "hotkeys.json", "graph.json"] {
        if files.files.contains_key(name) {
            out.push(Candidate::skip(
                name,
                name.trim_end_matches(".json"),
                "no Basalt equivalent",
                SettingScope::Vault,
            ));
        }
    }
    out
}

fn read_json(
    files: &ObsidianFiles,
    name: &str,
    scope: SettingScope,
    out: &mut Vec<Candidate>,
) -> Option<Value> {
    let bytes = files.files.get(name)?;
    match serde_json::from_slice(bytes) {
        Ok(value) => Some(value),
        Err(_) => {
            out.push(Candidate::skip(name, "", "invalid JSON", scope));
            None
        }
    }
}

fn add_string(
    out: &mut Vec<Candidate>,
    source: &str,
    object: &Value,
    field: &str,
    key: &str,
    scope: SettingScope,
) {
    if let Some(value) = object.get(field) {
        match value.as_str() {
            Some(value) => out.push(Candidate::new(
                source,
                key,
                Value::String(value.to_owned()),
                scope,
            )),
            None => out.push(Candidate::skip(source, key, "expected string", scope)),
        }
    }
}

fn add_bool(out: &mut Vec<Candidate>, source: &str, object: &Value, field: &str, key: &str) {
    if let Some(value) = object.get(field) {
        match value.as_bool() {
            Some(value) => out.push(Candidate::new(
                source,
                key,
                Value::Bool(value),
                SettingScope::Vault,
            )),
            None => out.push(Candidate::skip(
                source,
                key,
                "expected boolean",
                SettingScope::Vault,
            )),
        }
    }
}
