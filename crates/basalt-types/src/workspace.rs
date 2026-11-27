use serde::{Deserialize, Serialize};
use std::collections::HashMap;

fn default_version() -> u32 {
    1
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct PersistedGraphState {
    pub query: String,
    pub local: bool,
    pub local_depth: u32,
    pub local_root: Option<String>,
    pub show_orphans: bool,
    pub show_folders: bool,
    pub show_attach: bool,
    #[ts(as = "Option<GraphColorMode>", optional)]
    #[serde(default)]
    pub color_mode: GraphColorMode,
    pub controls_open: bool,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_forelinks: Option<bool>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_backlinks: Option<bool>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_interlinks: Option<bool>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_tags: Option<bool>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hide_unresolved: Option<bool>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_arrows: Option<bool>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_groups: Option<Vec<GraphColorGroup>>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_size_mult: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_size_mult: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_fade_mult: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repel_strength: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link_distance: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link_strength: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center_strength: Option<f64>,
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera: Option<GraphCamera>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphColorGroup {
    pub id: String,
    pub query: String,
    pub color: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphCamera {
    pub scale: f64,
    pub ox: f64,
    pub oy: f64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum GraphColorMode {
    #[default]
    Single,
    Tag,
    Folder,
    Cluster,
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
    #[ts(as = "Option<HashMap<String, PersistedGraphState>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    pub graph_states: HashMap<String, PersistedGraphState>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub recent_templates: Vec<String>,
    #[ts(as = "Option<Vec<String>>", optional)]
    #[serde(default)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub recent_files: Vec<String>,
}

impl Default for WorkspaceSnapshot {
    fn default() -> Self {
        Self {
            version: default_version(),
            tabs: None,
            pinned_commands: Vec::new(),
            tree_expanded_folders: Vec::new(),
            graph_states: HashMap::new(),
            recent_templates: Vec::new(),
            recent_files: Vec::new(),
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
        assert!(snapshot.graph_states.is_empty());
        assert!(snapshot.recent_templates.is_empty());
    }

    #[test]
    fn roundtrip_serialization() {
        let mut graph_states = HashMap::new();
        graph_states.insert(
            "view://graph".to_string(),
            serde_json::from_value(serde_json::json!({
                "query": "tag:notes",
                "local": false,
                "localDepth": 2,
                "localRoot": null,
                "showOrphans": true,
                "showFolders": false,
                "showAttach": false,
                "colorMode": "single",
                "controlsOpen": true,
                "camera": { "scale": 1.0, "ox": 0.0, "oy": 0.0 }
            }))
            .expect("graph state"),
        );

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
            graph_states,
            recent_templates: vec!["meeting.md".to_string()],
            recent_files: vec!["file-1.md".to_string()],
        };

        let json = serde_json::to_string(&snapshot).expect("serialize");
        assert!(json.contains("\"pinnedCommands\""));
        assert!(json.contains("\"treeExpandedFolders\""));
        assert!(json.contains("\"graphStates\""));
        assert!(json.contains("\"recentTemplates\""));
        assert!(json.contains("\"recentFiles\""));

        let deserialized: WorkspaceSnapshot = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(snapshot, deserialized);
    }
}
