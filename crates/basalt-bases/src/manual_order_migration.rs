//! One-time migration of persisted manual order from immediate child names
//! to row keys (file rows: vault path; task rows: path-and-line).

use std::collections::{HashMap, HashSet};

/// Convert persisted manual-order entries to row keys against the current
/// candidates, supplied as `(row_id, file_name)` pairs.
///
/// An entry that exactly matches a candidate row id is already a row key and
/// is kept. An entry matching a candidate file name is a legacy child name
/// and resolves to that candidate's row id (first match wins). Entries that
/// match neither are dropped. Duplicates collapse, order is preserved.
///
/// Returns the migrated list and whether it differs from the input.
pub(crate) fn migrate_manual_order(
    entries: &[String],
    candidates: &[(String, String)],
) -> (Vec<String>, bool) {
    let migrated = migrate_entries(entries, candidates);
    let changed = migrated != entries;
    (migrated, changed)
}

fn migrate_entries(entries: &[String], candidates: &[(String, String)]) -> Vec<String> {
    // Exact row-key matches win over child-name matches so migrated row keys
    // (and root-folder keys that look like child names) stay put on re-save.
    let mut by_row_id: std::collections::HashSet<&str> = HashSet::with_capacity(candidates.len());
    let mut by_file_name: HashMap<&str, &str> = HashMap::with_capacity(candidates.len());
    for (row_id, file_name) in candidates {
        by_row_id.insert(row_id.as_str());
        by_file_name
            .entry(file_name.as_str())
            .or_insert_with(|| row_id.as_str());
    }

    let mut seen: HashSet<String> = HashSet::with_capacity(entries.len());
    let mut migrated: Vec<String> = Vec::with_capacity(entries.len());
    for entry in entries {
        let normalized = entry.replace('\\', "/");
        let trimmed = normalized.trim_matches('/');
        let resolved: Option<String> = if by_row_id.contains(trimmed) {
            Some(trimmed.to_string())
        } else {
            by_file_name
                .get(trimmed)
                .map(|row_id| (*row_id).to_string())
        };
        let Some(row_id) = resolved else {
            continue;
        };
        if seen.insert(row_id.clone()) {
            migrated.push(row_id);
        }
    }
    migrated
}

/// File name component of a row key: strips a trailing `#<line>` task
/// discriminator, then takes the segment after the last `/`.
pub(crate) fn file_name_of_row_key(row_key: &str) -> &str {
    let path = match row_key.rsplit_once('#') {
        Some((path, line)) if !line.is_empty() && line.bytes().all(|b| b.is_ascii_digit()) => path,
        _ => row_key,
    };
    path.rsplit('/').next().unwrap_or(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidates(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(row_id, file_name)| (row_id.to_string(), file_name.to_string()))
            .collect()
    }

    #[test]
    fn legacy_child_names_convert_to_paths_preserving_order() {
        let candidates = candidates(&[
            ("proj/alpha.md", "alpha.md"),
            ("proj/beta.md", "beta.md"),
            ("proj/sub", "sub"),
        ]);
        let entries = vec![
            "beta.md".to_string(),
            "sub".to_string(),
            "alpha.md".to_string(),
        ];

        let (migrated, changed) = migrate_manual_order(&entries, &candidates);
        assert!(changed);
        assert_eq!(migrated, ["proj/beta.md", "proj/sub", "proj/alpha.md"]);
    }

    #[test]
    fn entries_for_deleted_files_drop() {
        let candidates = candidates(&[("proj/alpha.md", "alpha.md"), ("proj/beta.md", "beta.md")]);
        let entries = vec![
            "beta.md".to_string(),
            "gone.md".to_string(),
            "alpha.md".to_string(),
        ];

        let (migrated, changed) = migrate_manual_order(&entries, &candidates);
        assert!(changed);
        assert_eq!(migrated, ["proj/beta.md", "proj/alpha.md"]);
    }

    #[test]
    fn row_key_entries_are_format_stable_on_resave() {
        let candidates = candidates(&[
            ("proj/alpha.md", "alpha.md"),
            ("proj/beta.md", "beta.md"),
            ("notes/a.md#2", "a.md"),
            ("notes/a.md#1", "a.md"),
        ]);
        let entries = vec![
            "proj/beta.md".to_string(),
            "notes/a.md#2".to_string(),
            "proj/alpha.md".to_string(),
            "notes/a.md#1".to_string(),
        ];

        let (once, changed_once) = migrate_manual_order(&entries, &candidates);
        assert!(!changed_once);
        assert_eq!(once, entries);

        // Re-saving and re-running migration over the migrated format is stable.
        let (twice, changed_twice) = migrate_manual_order(&once, &candidates);
        assert!(!changed_twice);
        assert_eq!(twice, entries);
    }

    #[test]
    fn root_folder_row_keys_match_child_names_and_stay_put() {
        let candidates = candidates(&[("alpha.md", "alpha.md"), ("sub", "sub")]);
        let entries = vec!["sub".to_string(), "alpha.md".to_string()];

        let (migrated, changed) = migrate_manual_order(&entries, &candidates);
        assert!(!changed);
        assert_eq!(migrated, entries);
    }

    #[test]
    fn duplicate_entries_for_one_row_collapse_to_first_position() {
        let candidates = candidates(&[("proj/alpha.md", "alpha.md"), ("proj/beta.md", "beta.md")]);
        let entries = vec![
            "beta.md".to_string(),
            "proj/alpha.md".to_string(),
            "alpha.md".to_string(),
            "proj/beta.md".to_string(),
        ];

        let (migrated, changed) = migrate_manual_order(&entries, &candidates);
        assert!(changed);
        assert_eq!(migrated, ["proj/beta.md", "proj/alpha.md"]);
    }

    #[test]
    fn file_name_of_row_key_strips_task_line_suffix() {
        assert_eq!(file_name_of_row_key("notes/a.md#12"), "a.md");
        assert_eq!(file_name_of_row_key("notes/a.md"), "a.md");
        assert_eq!(file_name_of_row_key("a.md#3"), "a.md");
        assert_eq!(file_name_of_row_key("proj/sub"), "sub");
        assert_eq!(file_name_of_row_key("notes/weird#name.md"), "weird#name.md");
    }
}
