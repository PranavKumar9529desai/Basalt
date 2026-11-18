use crate::types::{ObsidianFiles, SettingScope};

use super::{add_string, read_json, Candidate};

pub(super) fn append(files: &ObsidianFiles, out: &mut Vec<Candidate>) {
    let Some(data) = read_json(files, "templates.json", SettingScope::Vault, out) else {
        return;
    };
    add_string(
        out,
        "templates.json",
        &data,
        "folder",
        "templateFolder",
        SettingScope::Vault,
    );
}
