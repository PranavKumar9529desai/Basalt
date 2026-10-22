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
        out.push(Candidate::skip("app.json", "attachmentFolder", "expected string", SettingScope::Vault));
        return;
    };
    let (folder, organization) = match decode(raw) {
        Some(decoded) => decoded,
        None => {
            out.push(Candidate::skip("app.json", "attachmentFolder", "unsupported or unsafe attachment path", SettingScope::Vault));
            return;
        }
    };
    out.push(Candidate::new("app.json", "attachmentFolder", json!(folder), SettingScope::Vault));
    out.push(Candidate::new("app.json", "attachmentOrganization", json!(organization), SettingScope::Vault));
}

fn decode(raw: &str) -> Option<(String, &'static str)> {
    let (path, organization) = if raw.is_empty() {
        ("", "vault_root")
    } else if raw == "./" || raw == "." {
        ("", "same_folder")
    } else if let Some(folder) = raw.strip_prefix("$currentFolder/") {
        (folder, "flat")
    } else if let Some(folder) = raw.strip_prefix("./") {
        (folder, "subfolder")
    } else {
        (raw, "flat")
    };
    let safe = path.is_empty()
        || (path
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
            && !path.starts_with('/')
            && !path.contains('\\')
            && !path.contains('\0'));
    safe.then(|| (path.to_owned(), organization))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachment_paths_decode_to_native_policy() {
        assert_eq!(decode(""), Some((String::new(), "vault_root")));
        assert_eq!(decode("./"), Some((String::new(), "same_folder")));
        assert_eq!(decode("./assets"), Some(("assets".into(), "subfolder")));
        assert_eq!(decode("assets"), Some(("assets".into(), "flat")));
        assert_eq!(decode("$currentFolder/assets"), Some(("assets".into(), "flat")));
        assert_eq!(decode("../outside"), None);
        assert_eq!(decode("C:\\outside"), None);
    }
}
