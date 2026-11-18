use serde_json::json;

use crate::types::{ObsidianFiles, SettingScope};

use super::{read_json, Candidate};

pub(super) fn append(files: &ObsidianFiles, out: &mut Vec<Candidate>) {
    let Some(data) = read_json(files, "app.json", SettingScope::Vault, out) else {
        return;
    };
    let Some(value) = data.get("attachmentFolderPath") else {
        return;
    };
    let Some(raw) = value.as_str() else {
        out.push(Candidate::skip(
            "app.json",
            "attachmentFolder",
            "expected string",
            SettingScope::Vault,
        ));
        return;
    };
    let (folder, organization, lossy) = match decode(raw) {
        Some(decoded) => decoded,
        None => {
            out.push(Candidate::skip(
                "app.json",
                "attachmentFolder",
                "unsupported or unsafe attachment path",
                SettingScope::Vault,
            ));
            return;
        }
    };
    out.push(Candidate::new(
        "app.json",
        "attachmentFolder",
        json!(folder),
        SettingScope::Vault,
    ));
    if lossy {
        out.push(Candidate::skip(
            "app.json",
            "attachmentOrganization",
            "Basalt cannot nest under the note folder; applied as flat",
            SettingScope::Vault,
        ));
    } else {
        out.push(Candidate::new(
            "app.json",
            "attachmentOrganization",
            json!(organization),
            SettingScope::Vault,
        ));
    }
}

fn decode(raw: &str) -> Option<(String, &'static str, bool)> {
    let (path, organization, lossy) = if raw.is_empty() {
        ("", "vault_root", false)
    } else if raw == "./" || raw == "." || raw == "$currentFolder" {
        ("", "same_folder", false)
    } else if let Some(folder) = raw.strip_prefix("$currentFolder/") {
        // Basalt cannot nest under the note's folder: keep the folder, fall
        // back to flat, and report the mix as lossy (ADR-083 §2.7).
        (folder, "flat", true)
    } else if let Some(folder) = raw.strip_prefix("./") {
        (folder, "subfolder", false)
    } else {
        (raw, "flat", false)
    };
    let safe = path.is_empty()
        || (path.split('/').all(|part| {
            !part.is_empty() && part != "." && part != ".." && part != "$currentFolder"
        }) && !path.starts_with('/')
            && !path.contains('\\')
            && !path.contains('\0'));
    safe.then(|| (path.to_owned(), organization, lossy))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachment_paths_decode_to_native_policy() {
        assert_eq!(decode(""), Some((String::new(), "vault_root", false)));
        assert_eq!(decode("./"), Some((String::new(), "same_folder", false)));
        assert_eq!(
            decode("$currentFolder"),
            Some((String::new(), "same_folder", false))
        );
        assert_eq!(
            decode("./assets"),
            Some(("assets".into(), "subfolder", false))
        );
        assert_eq!(decode("assets"), Some(("assets".into(), "flat", false)));
        assert_eq!(
            decode("$currentFolder/assets"),
            Some(("assets".into(), "flat", true))
        );
        assert_eq!(decode("../outside"), None);
        assert_eq!(decode("C:\\outside"), None);
    }
}
