//! Property-identifier vocabulary shared by the mutation and Bases lanes.

/// Strip the `note.` namespace prefix while preserving explicit `file.*` and
/// `formula.*` names.
///
/// Obsidian's `M3`: stored files use short keys for plain note properties.
/// Namespaced ids keep their prefix, and `file.file` becomes `file`.
#[must_use]
pub fn de_canonicalize(id: &str) -> String {
    if id == "file.file" {
        return "file".to_string();
    }
    if let Some(rest) = id.strip_prefix("note.") {
        let namespace = rest.split('.').next().unwrap_or("");
        if !matches!(namespace, "file" | "formula" | "note") {
            return rest.to_string();
        }
    }
    id.to_string()
}

#[cfg(test)]
mod tests {
    use super::de_canonicalize;

    #[test]
    fn strips_only_the_plain_note_namespace() {
        assert_eq!(de_canonicalize("status"), "status");
        assert_eq!(de_canonicalize("note.status"), "status");
        assert_eq!(de_canonicalize("note.aliases"), "aliases");
        assert_eq!(de_canonicalize("note.file.name"), "note.file.name");
        assert_eq!(de_canonicalize("note.formula.total"), "note.formula.total");
        assert_eq!(de_canonicalize("note.note.id"), "note.note.id");
        assert_eq!(de_canonicalize("file.file"), "file");
        assert_eq!(de_canonicalize("file.tags"), "file.tags");
        assert_eq!(de_canonicalize("formula.total"), "formula.total");
    }
}
