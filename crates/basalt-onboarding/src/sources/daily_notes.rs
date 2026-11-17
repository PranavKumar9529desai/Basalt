use crate::types::{ObsidianFiles, SettingScope};

use super::{add_string, read_json, Candidate};

pub(super) fn append(files: &ObsidianFiles, out: &mut Vec<Candidate>) {
    let Some(data) = read_json(files, "daily-notes.json", SettingScope::Vault, out) else {
        return;
    };
    add_string(
        out,
        "daily-notes.json",
        &data,
        "folder",
        "dailyNotesFolder",
        SettingScope::Vault,
    );
    add_string(
        out,
        "daily-notes.json",
        &data,
        "format",
        "dailyNoteDateFormat",
        SettingScope::Vault,
    );
    add_string(
        out,
        "daily-notes.json",
        &data,
        "template",
        "dailyNoteTemplate",
        SettingScope::Vault,
    );
}
