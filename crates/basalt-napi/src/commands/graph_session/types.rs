use serde::Deserialize;

/// Ordered color-group rule: index `i` maps to `u8` index `i` (`0..=254`);
/// unmatched nodes receive `255`.
#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphColorGroupRule {
    pub query: String,
}

/// Adaptive graph layout physics strategy selected by the session caller.
#[derive(Debug, Clone, Copy, Default, Deserialize, ts_rs::TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GraphLayoutMode {
    #[default]
    Auto,
    Classic,
    Map,
}

/// Grouping lens used by the graph map.
#[derive(Debug, Clone, Copy, Default, Deserialize, ts_rs::TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GraphMapLens {
    #[default]
    Folders,
    Tags,
    Communities,
}

/// UI slider force values passed across the graph session wire boundary.
#[derive(Debug, Clone, Copy, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphForcesArgs {
    pub center_strength: f32,
    pub repel_strength: f32,
    pub link_strength: f32,
    pub link_distance: f32,
}

/// Arguments for opening or updating a core-process graph session.
#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphSessionOpenArgs {
    pub session_id: String,
    pub query: String,
    pub show_orphans: bool,
    pub show_tags: bool,
    pub show_folders: bool,
    pub show_attach: bool,
    pub hide_unresolved: bool,
    pub local: bool,
    pub local_root: Option<String>,
    pub local_depth: u32,
    pub local_forelinks: bool,
    pub local_backlinks: bool,
    pub local_interlinks: bool,
    pub color_groups: Vec<GraphColorGroupRule>,
    pub forces: GraphForcesArgs,
    #[serde(default)]
    pub layout_mode: GraphLayoutMode,
    #[serde(default)]
    pub lens: Option<GraphMapLens>,
    pub reheat: Option<bool>,
    pub seed_paths: Option<Vec<String>>,
    pub seed_positions: Option<Vec<f32>>,
}

/// Drag-pin coordinates for a single subset node.
#[derive(Debug, Clone, Copy, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphPinArgs {
    pub index: u32,
    pub x: f32,
    pub y: f32,
}

/// Arguments for stepping an active core-process graph session.
#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphSessionStepArgs {
    pub session_id: String,
    pub pin: Option<GraphPinArgs>,
    pub unpin: Option<bool>,
    pub alpha_target: Option<f32>,
    pub forces: Option<GraphForcesArgs>,
    pub reheat: Option<bool>,
}

/// Arguments for closing an active core-process graph session.
#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct GraphSessionCloseArgs {
    pub session_id: String,
}
