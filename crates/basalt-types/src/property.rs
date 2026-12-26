//! Property-identifier vocabulary shared by the mutation and Bases lanes.

/// Restore the runtime spelling for a stored property id.
///
/// Obsidian's `Zs`: a stored `file` is the implicit file object, whose
/// canonical id is `file.file` (the catalog spelling). Plain note ids are
/// stored short (`status`) and stay short at runtime; explicit
/// `note.file`/`note.formula`/`note.note` namespaces stay intact.
#[must_use]
pub fn canonicalize(id: &str) -> String {
    if id == "file" || id == "file.file" {
        return "file.file".to_string();
    }
    if let Some(rest) = id.strip_prefix("note.") {
        let namespace = rest.split('.').next().unwrap_or("");
        if !matches!(namespace, "file" | "formula" | "note") {
            return rest.to_string();
        }
    }
    id.to_string()
}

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
    use super::{canonicalize, de_canonicalize};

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

    #[test]
    fn restores_the_file_alias_and_short_note_ids() {
        assert_eq!(canonicalize("file"), "file.file");
        assert_eq!(canonicalize("file.file"), "file.file");
        assert_eq!(canonicalize("status"), "status");
        assert_eq!(canonicalize("note.status"), "status");
        assert_eq!(canonicalize("note.file.name"), "note.file.name");
        assert_eq!(canonicalize("formula.total"), "formula.total");
    }
}
