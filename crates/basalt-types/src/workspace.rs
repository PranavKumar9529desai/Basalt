use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "kebab-case")]
pub enum FileSortOrder {
    #[default]
    NameAsc,
    NameDesc,
    MtimeDesc,
    MtimeAsc,
    CtimeDesc,
    CtimeAsc,
}

impl FileSortOrder {
    #[must_use]
    pub fn from_setting_str(s: &str) -> Self {
        match s {
            "name-desc" => Self::NameDesc,
            "mtime-desc" => Self::MtimeDesc,
            "mtime-asc" => Self::MtimeAsc,
            "ctime-desc" => Self::CtimeDesc,
            "ctime-asc" => Self::CtimeAsc,
            _ => Self::NameAsc,
        }
    }
}

fn default_version() -> u32 {
    1
}

/// Serialized tabs, split layout, and docks in the shape shared with TypeScript.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct TabsWorkspaceSnapshot {
    #[serde(default = "default_version")]
    pub version: u32,
    #[ts(type = "Array<unknown>")]
    #[serde(default)]
    pub tabs: Vec<serde_json::Value>,
    #[ts(optional, type = "unknown")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root: Option<serde_json::Value>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_pane_id: Option<String>,
    #[ts(optional, type = "Array<unknown>")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub panes: Option<Vec<serde_json::Value>>,
    #[ts(optional, type = "Array<unknown>")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub groups: Option<Vec<serde_json::Value>>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focused_group_id: Option<String>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_order: Option<Vec<String>>,
    #[ts(optional, type = "unknown")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub docks: Option<serde_json::Value>,
}

/// A consolidated, typed snapshot of the vault's workspace.
/// Stored in `.basalt/workspace.redb` as an atomic ACID record.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    #[serde(default = "default_version")]
    pub version: u32,
    #[ts(optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tabs: Option<TabsWorkspaceSnapshot>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pinned_commands: Vec<String>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tree_expanded_folders: Vec<String>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub recent_templates: Vec<String>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub recent_files: Vec<String>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub command_recents: Vec<String>,
}

impl Default for WorkspaceSnapshot {
    fn default() -> Self {
        Self {
            version: default_version(),
            tabs: None,
            pinned_commands: Vec::new(),
            tree_expanded_folders: Vec::new(),
            recent_templates: Vec::new(),
            recent_files: Vec::new(),
            command_recents: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_snapshot_has_version_1() {
        let snapshot = WorkspaceSnapshot::default();
        assert_eq!(snapshot.version, 1);
        assert!(snapshot.tabs.is_none());
        assert!(snapshot.pinned_commands.is_empty());
        assert!(snapshot.tree_expanded_folders.is_empty());
        assert!(snapshot.recent_templates.is_empty());
        assert!(snapshot.command_recents.is_empty());
    }

    #[test]
    fn roundtrip_serialization() {
        let snapshot = WorkspaceSnapshot {
            version: 1,
            tabs: Some(
                serde_json::from_value(
                    serde_json::json!({ "version": 2, "tabs": [], "activePaneId": "pane-1" }),
                )
                .expect("tabs"),
            ),
            pinned_commands: vec!["cmd-1".to_string(), "cmd-2".to_string()],
            tree_expanded_folders: vec!["notes".to_string()],
            recent_templates: vec!["meeting.md".to_string()],
            recent_files: vec!["file-1.md".to_string()],
            command_recents: vec![
                "workspace:quick-switcher".to_string(),
                "unknown:command".to_string(),
            ],
        };

        let json = serde_json::to_string(&snapshot).expect("serialize");
        assert!(json.contains("\"pinnedCommands\""));
        assert!(json.contains("\"treeExpandedFolders\""));
        assert!(json.contains("\"recentTemplates\""));
        assert!(json.contains("\"recentFiles\""));
        assert!(json.contains("\"commandRecents\""));

        let deserialized: WorkspaceSnapshot = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(snapshot, deserialized);
    }

    #[test]
    fn v5_snapshot_roundtrip_omits_legacy_outer_duplicates() {
        let snapshot = WorkspaceSnapshot {
            version: 1,
            tabs: Some(
                serde_json::from_value(serde_json::json!({
                    "version": 5,
                    "tabs": [],
                    "root": {
                        "version": 5,
                        "main": { "id": "pane-root", "type": "tabs", "currentTab": 0, "children": [] },
                        "left": { "id": "sidedock-left", "type": "split", "direction": "vertical", "collapsed": false, "width": 300, "children": [] },
                        "right": { "id": "sidedock-right", "type": "split", "direction": "vertical", "collapsed": true, "width": 300, "children": [] },
                        "active": null,
                        "openFolders": ["notes", "projects"]
                    }
                }))
                .expect("v5 tabs"),
            ),
            pinned_commands: vec!["cmd-1".to_string()],
            recent_templates: vec!["meeting.md".to_string()],
            command_recents: vec!["workspace:quick-switcher".to_string()],
            ..Default::default()
        };

        let json = serde_json::to_string(&snapshot).expect("serialize");
        assert!(!json.contains("\"treeExpandedFolders\""));
        assert!(!json.contains("\"recentFiles\""));
        assert!(json.contains("\"openFolders\""));

        let deserialized: WorkspaceSnapshot = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(snapshot, deserialized);
    }

    #[test]
    fn legacy_snapshot_without_command_recents_defaults_empty() {
        let legacy = r#"{"version":1,"pinnedCommands":["editor:save"]}"#;
        let snapshot: WorkspaceSnapshot = serde_json::from_str(legacy).expect("deserialize");
        assert!(snapshot.command_recents.is_empty());
        assert_eq!(snapshot.pinned_commands, vec!["editor:save".to_string()]);

        let json = serde_json::to_string(&snapshot).expect("serialize");
        assert!(!json.contains("commandRecents"));
    }
}
