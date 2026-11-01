//! `EditorPort` adapter.

use basalt_plugin_host::{EditorPort, PluginId};
use crate::tauri::Emitter;

use super::PluginPorts;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginEditorExtensionRegistration {
    pub plugin_id: String,
    pub spec_kind: String,
    pub json_payload: String,
}

/// Real `EditorPort`: forwards plugin CM6 extension registrations to the webview.
pub struct AppEditorPort {
    ports: PluginPorts,
}

impl AppEditorPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

impl EditorPort for AppEditorPort {
    fn register_extension(&self, plugin_id: &PluginId, spec_kind: &str, json_payload: &str) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://editor/extension",
                PluginEditorExtensionRegistration {
                    plugin_id: plugin_id.to_string(),
                    spec_kind: spec_kind.to_string(),
                    json_payload: json_payload.to_string(),
                },
            );
        });
    }
}
