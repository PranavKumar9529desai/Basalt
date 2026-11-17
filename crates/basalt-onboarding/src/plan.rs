use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::sources;
use crate::types::{EntryStatus, ObsidianFiles, Plan, PlanEntry, SettingScope};
use crate::validate::{scope_of, validate_target};

/// Build a read-only plan. Existing values in either tier are conflicts and
/// are never overwritten; unknown or invalid values remain visible as skips.
#[must_use]
pub fn plan_import(
    files: &ObsidianFiles,
    app_settings: &HashMap<String, Value>,
    vault_settings: &HashMap<String, Value>,
    installed_fonts: &[String],
) -> Plan {
    let mut plan = Plan::default();
    let mut seen = HashSet::new();
    for candidate in sources::candidates(files, installed_fonts) {
        // Multiple source handlers can observe the same malformed shared file.
        if !seen.insert((candidate.source.clone(), candidate.key.clone())) {
            continue;
        }
        let (status, reason, value) = if let Some(reason) = candidate.reason {
            (EntryStatus::Skipped, Some(reason), None)
        } else if scope_of(&candidate.key) != Some(candidate.scope) {
            (
                EntryStatus::Skipped,
                Some("setting scope is not declared".into()),
                None,
            )
        } else if let Some(value) = candidate.value {
            if let Err(reason) = validate_target(&candidate.key, &value) {
                (EntryStatus::Skipped, Some(reason.into()), None)
            } else if app_settings.contains_key(&candidate.key)
                || vault_settings.contains_key(&candidate.key)
            {
                (
                    EntryStatus::Conflict,
                    Some("already configured in Basalt".into()),
                    Some(value),
                )
            } else {
                match candidate.scope {
                    SettingScope::App => plan.counts.app_settings += 1,
                    SettingScope::Vault => plan.counts.vault_settings += 1,
                }
                (EntryStatus::Ready, None, Some(value))
            }
        } else {
            (
                EntryStatus::Skipped,
                Some("no importable value".into()),
                None,
            )
        };
        match status {
            EntryStatus::Conflict => plan.counts.conflicts += 1,
            EntryStatus::Skipped => plan.counts.skipped += 1,
            EntryStatus::Ready => {}
        }
        plan.entries.push(PlanEntry {
            source: candidate.source,
            key: candidate.key,
            value,
            scope: candidate.scope,
            status,
            reason,
        });
    }
    plan
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn files(contents: &str) -> ObsidianFiles {
        ObsidianFiles {
            files: HashMap::from([("app.json".into(), contents.as_bytes().to_vec())]),
            unreadable: Vec::new(),
        }
    }

    #[test]
    fn only_absent_settings_are_ready_and_existing_values_are_conflicts() {
        let app = HashMap::new();
        let vault = HashMap::from([("newLinkFormat".into(), json!("wikilink"))]);
        let plan = plan_import(
            &files(r#"{"useMarkdownLinks":true,"vimMode":true}"#),
            &app,
            &vault,
            &[],
        );
        assert_eq!(plan.counts.vault_settings, 1);
        assert_eq!(plan.counts.conflicts, 1);
        assert!(plan.ready_entries().any(|entry| entry.key == "vimMode"));
        assert!(!plan
            .ready_entries()
            .any(|entry| entry.key == "newLinkFormat"));
    }

    #[test]
    fn malformed_files_and_unsupported_values_are_skipped() {
        let plan = plan_import(
            &files(r#"{"useMarkdownLinks":"yes"}"#),
            &HashMap::new(),
            &HashMap::new(),
            &[],
        );
        assert_eq!(plan.counts.skipped, 1);
        assert_eq!(plan.counts.vault_settings, 0);
    }
}
