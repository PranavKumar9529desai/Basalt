//! Canonical settings schema (ADR-0152): every setting key declares its
//! persistence tier and default exactly once. TypeScript and onboarding
//! consume this table instead of maintaining their own copies.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Which persistence tier owns a setting (ADR-030 §6, ADR-083 §2.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum SettingScope {
    App,
    Vault,
}

/// One classified setting: its explicit tier and canonical default encoded as
/// JSON text so the table can stay `'static`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SettingDefinition {
    pub key: &'static str,
    pub scope: SettingScope,
    pub default_json: &'static str,
}

impl SettingDefinition {
    /// Decode the canonical default value.
    #[must_use]
    pub fn default_value(&self) -> Value {
        serde_json::from_str(self.default_json)
            .expect("settings schema default must be valid JSON")
    }
}

/// One key whose app-tier and vault-tier values disagreed during migration.
/// The effective vault value wins (matching `DEFAULTS ⊕ app ⊕ vault`) and is
/// reported here before the stale tier is removed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SettingsMigrationConflict {
    pub key: String,
    pub declared_scope: SettingScope,
    pub app_value: Value,
    pub vault_value: Value,
    pub kept_value: Value,
}

/// Result of the lossless settings scope migration.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct SettingsMigrationReport {
    /// Keys whose value lived in `WorkspaceDb::vault_settings` and moved to
    /// app `config.json`.
    pub moved_to_app: Vec<String>,
    /// Keys whose value lived in app `config.json` and moved to the vault tier.
    pub moved_to_vault: Vec<String>,
    /// Setting keys whose stale wrong-tier copy was removed.
    pub removed_stale: Vec<String>,
    /// Keys present in both tiers with differing values.
    pub conflicts: Vec<SettingsMigrationConflict>,
}

impl SettingsMigrationReport {
    /// Whether the migration changed persisted state.
    #[must_use]
    pub fn changed(&self) -> bool {
        !self.moved_to_app.is_empty()
            || !self.moved_to_vault.is_empty()
            || !self.removed_stale.is_empty()
    }
}

/// The single canonical settings schema. No wildcard fallback: an unknown key
/// has no declared scope and is rejected by `set_setting`.
pub struct SettingsSchema;

impl SettingsSchema {
    pub const ENTRIES: &'static [SettingDefinition] = &[
    SettingDefinition {
        key: "theme",
        scope: SettingScope::App,
        default_json: "\"dark\"",
    },
    SettingDefinition {
        key: "themeTransitionShape",
        scope: SettingScope::App,
        default_json: "\"circle\"",
    },
    SettingDefinition {
        key: "themeContrast",
        scope: SettingScope::App,
        default_json: "\"0\"",
    },
    SettingDefinition {
        key: "writingVoice",
        scope: SettingScope::App,
        default_json: "\"modern\"",
    },
    SettingDefinition {
        key: "gpuPreference",
        scope: SettingScope::App,
        default_json: "\"auto\"",
    },
    SettingDefinition {
        key: "attachmentFolder",
        scope: SettingScope::Vault,
        default_json: "\"_attachments\"",
    },
    SettingDefinition {
        key: "fileAssociations",
        scope: SettingScope::Vault,
        default_json: "{}",
    },
    SettingDefinition {
        key: "fileSortOrder",
        scope: SettingScope::Vault,
        default_json: "\"name-asc\"",
    },
    SettingDefinition {
        key: "autoRevealActiveFile",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "mermaidVaultTrust",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "attachmentOrganization",
        scope: SettingScope::Vault,
        default_json: "\"flat\"",
    },
    SettingDefinition {
        key: "attachmentNaming",
        scope: SettingScope::Vault,
        default_json: "\"{original_name}\"",
    },
    SettingDefinition {
        key: "attachmentPathTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "attachmentNameTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "attachmentDateFormat",
        scope: SettingScope::Vault,
        default_json: "\"YYYYMMDD\"",
    },
    SettingDefinition {
        key: "attachmentOverrides",
        scope: SettingScope::Vault,
        default_json: "{}",
    },
    SettingDefinition {
        key: "attachmentExcludePaths",
        scope: SettingScope::Vault,
        default_json: "[]",
    },
    SettingDefinition {
        key: "attachmentExcludeExtensions",
        scope: SettingScope::Vault,
        default_json: "[]",
    },
    SettingDefinition {
        key: "renameAttachmentsWithNote",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "templateFolder",
        scope: SettingScope::Vault,
        default_json: "\"Templates\"",
    },
    SettingDefinition {
        key: "dailyNotesFolder",
        scope: SettingScope::Vault,
        default_json: "\"Daily\"",
    },
    SettingDefinition {
        key: "dailyNoteDateFormat",
        scope: SettingScope::Vault,
        default_json: "\"YYYY-MM-DD\"",
    },
    SettingDefinition {
        key: "dailyNoteTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "calendarWeekStart",
        scope: SettingScope::Vault,
        default_json: "\"auto\"",
    },
    SettingDefinition {
        key: "calendarShowWeekNumbers",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "weeklyNotesEnabled",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "weeklyNotesFolder",
        scope: SettingScope::Vault,
        default_json: "\"Weekly\"",
    },
    SettingDefinition {
        key: "weeklyNoteFormat",
        scope: SettingScope::Vault,
        default_json: "\"gggg-[W]ww\"",
    },
    SettingDefinition {
        key: "weeklyNoteTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "monthlyNotesEnabled",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "monthlyNotesFolder",
        scope: SettingScope::Vault,
        default_json: "\"Monthly\"",
    },
    SettingDefinition {
        key: "monthlyNoteFormat",
        scope: SettingScope::Vault,
        default_json: "\"YYYY-MM\"",
    },
    SettingDefinition {
        key: "monthlyNoteTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "quarterlyNotesEnabled",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "quarterlyNotesFolder",
        scope: SettingScope::Vault,
        default_json: "\"Quarterly\"",
    },
    SettingDefinition {
        key: "quarterlyNoteFormat",
        scope: SettingScope::Vault,
        default_json: "\"YYYY-[Q]Q\"",
    },
    SettingDefinition {
        key: "quarterlyNoteTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "yearlyNotesEnabled",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "yearlyNotesFolder",
        scope: SettingScope::Vault,
        default_json: "\"Yearly\"",
    },
    SettingDefinition {
        key: "yearlyNoteFormat",
        scope: SettingScope::Vault,
        default_json: "\"YYYY\"",
    },
    SettingDefinition {
        key: "yearlyNoteTemplate",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "autoUpdates",
        scope: SettingScope::App,
        default_json: "true",
    },
    SettingDefinition {
        key: "autoCheckUpdates",
        scope: SettingScope::App,
        default_json: "true",
    },
    SettingDefinition {
        key: "earlyAccess",
        scope: SettingScope::App,
        default_json: "false",
    },
    SettingDefinition {
        key: "language",
        scope: SettingScope::App,
        default_json: "\"en\"",
    },
    SettingDefinition {
        key: "accentColor",
        scope: SettingScope::App,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "fontFamily",
        scope: SettingScope::App,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "textFontFamily",
        scope: SettingScope::App,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "monospaceFontFamily",
        scope: SettingScope::App,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "fontSize",
        scope: SettingScope::App,
        default_json: "14",
    },
    SettingDefinition {
        key: "editorFontSize",
        scope: SettingScope::App,
        default_json: "16",
    },
    SettingDefinition {
        key: "zoomLevel",
        scope: SettingScope::App,
        default_json: "100",
    },
    SettingDefinition {
        key: "defaultViewMode",
        scope: SettingScope::Vault,
        default_json: "\"live-preview\"",
    },
    SettingDefinition {
        key: "readableLineLength",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "strictLineBreaks",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "showLineNumbers",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "foldHeading",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "foldIndent",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "autoPairBrackets",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "showFloatingToolbar",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "showInsertPlaceholder",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "spellcheck",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "spellcheckLanguages",
        scope: SettingScope::Vault,
        default_json: "[]",
    },
    SettingDefinition {
        key: "tabSize",
        scope: SettingScope::Vault,
        default_json: "\"2\"",
    },
    SettingDefinition {
        key: "vimMode",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "lintTrailingWhitespace",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "lintCollapseBlankLines",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "lintHeadingSpacing",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "lintListMarkers",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "lintYamlSort",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "defaultNoteLocation",
        scope: SettingScope::Vault,
        default_json: "\"vault-root\"",
    },
    SettingDefinition {
        key: "newLinkFormat",
        scope: SettingScope::Vault,
        default_json: "\"wikilink\"",
    },
    SettingDefinition {
        key: "autoUpdateLinks",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "defaultPasteMode",
        scope: SettingScope::Vault,
        default_json: "\"smart\"",
    },
    SettingDefinition {
        key: "pastedUrlMode",
        scope: SettingScope::Vault,
        default_json: "\"smart\"",
    },
    SettingDefinition {
        key: "pasteMediaFetch",
        scope: SettingScope::Vault,
        default_json: "\"all\"",
    },
    SettingDefinition {
        key: "pasteShowProvenance",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "tasksGlobalFilter",
        scope: SettingScope::Vault,
        default_json: "\"\"",
    },
    SettingDefinition {
        key: "tasksDefaultPriority",
        scope: SettingScope::Vault,
        default_json: "\"none\"",
    },
    SettingDefinition {
        key: "tasksDoneDateAutoAdd",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "tasksCancelledDateAutoAdd",
        scope: SettingScope::Vault,
        default_json: "true",
    },
    SettingDefinition {
        key: "tasksCreatedDateAutoAdd",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "tasksStatusSequence",
        scope: SettingScope::Vault,
        default_json: "\"in_progress,done\"",
    },
    SettingDefinition {
        key: "tasksNewTaskPosition",
        scope: SettingScope::Vault,
        default_json: "\"above\"",
    },
    SettingDefinition {
        key: "tasksRemoveScheduledOnRecurrence",
        scope: SettingScope::Vault,
        default_json: "false",
    },
    SettingDefinition {
        key: "enabledPlugins",
        scope: SettingScope::Vault,
        default_json: "{}",
    },
    ];

    /// Look up one classified setting.
    #[must_use]
    pub fn get(key: &str) -> Option<&'static SettingDefinition> {
        Self::ENTRIES.iter().find(|entry| entry.key == key)
    }

    /// The explicit persistence tier for `key`, or `None` when unclassified.
    #[must_use]
    pub fn scope_of(key: &str) -> Option<SettingScope> {
        Self::get(key).map(|entry| entry.scope)
    }

    /// The canonical default for `key`, or `None` when unclassified.
    #[must_use]
    pub fn default_value(key: &str) -> Option<Value> {
        Self::get(key).map(SettingDefinition::default_value)
    }

    /// Render the generated TypeScript module consumed by the renderer.
    #[must_use]
    pub fn render_typescript() -> String {
        let mut out = String::from(
            "// Generated by `bun scripts/generate-settings-schema.ts`. Do not edit by hand.\n\n",
        );
        out.push_str("export const SETTINGS_SCHEMA = {\n");
        for entry in Self::ENTRIES {
            let scope = match entry.scope {
                SettingScope::App => "app",
                SettingScope::Vault => "vault",
            };
            out.push_str(&format!(
                "  {}: {{ scope: \"{}\", default: {} }},\n",
                entry.key, scope, entry.default_json
            ));
        }
        out.push_str("} as const;\n\n");
        out.push_str("export const SETTINGS_DEFAULTS = {\n");
        for entry in Self::ENTRIES {
            out.push_str(&format!(
                "  {}: {},\n",
                entry.key, entry.default_json
            ));
        }
        out.push_str("} as const;\n\n");
        out.push_str("export type SettingsKey = keyof typeof SETTINGS_SCHEMA;\n");
        out.push_str(
            "export type SettingsScopeName = (typeof SETTINGS_SCHEMA)[SettingsKey][\"scope\"];\n\n",
        );
        out.push_str("export const SETTINGS_KEYS = [\n");
        for entry in Self::ENTRIES {
            out.push_str(&format!("  \"{}\",\n", entry.key));
        }
        out.push_str("] as const;\n");
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn every_schema_key_is_unique_and_classified_with_a_valid_default() {
        let mut seen = HashSet::new();
        for entry in SettingsSchema::ENTRIES {
            assert!(!entry.key.is_empty(), "empty setting key");
            assert!(seen.insert(entry.key), "duplicate setting key {}", entry.key);
            assert!(
                entry
                    .key
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_'),
                "setting key {} is not an identifier",
                entry.key
            );
            let _ = entry.default_value();
            assert_eq!(
                SettingsSchema::scope_of(entry.key),
                Some(entry.scope),
                "{} must resolve to its declared scope",
                entry.key
            );
        }
        assert!(!SettingsSchema::ENTRIES.is_empty());
    }

    #[test]
    fn unknown_keys_have_no_wildcard_scope_or_default() {
        assert_eq!(SettingsSchema::scope_of("misspelledKey"), None);
        assert_eq!(SettingsSchema::default_value("misspelledKey"), None);
        assert!(SettingsSchema::get("futureSetting").is_none());
    }

    #[test]
    fn generated_typescript_is_deterministic_and_contains_every_entry() {
        let once = SettingsSchema::render_typescript();
        assert_eq!(once, SettingsSchema::render_typescript());
        for entry in SettingsSchema::ENTRIES {
            assert!(once.contains(&format!("  {}: {{ scope:", entry.key)));
            assert!(once.contains(&format!("  {}: {}", entry.key, entry.default_json)));
        }
    }
}
