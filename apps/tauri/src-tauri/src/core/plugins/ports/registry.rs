//! `RegistryAdapter` adapter (T9): routes WIT ui calls to the webview via
//! Tauri events.

use basalt_plugin_host::{PluginId, RegistryAdapter};
use std::path::PathBuf;
use tauri::Emitter;

use super::PluginPorts;
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginCommandRegistration {
    pub plugin_id: String,
    pub command_id: String,
    pub title: String,
    pub icon: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginViewRegistration {
    pub plugin_id: String,
    pub view_id: String,
    pub title: String,
    pub icon: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginLeafRegistration {
    pub plugin_id: String,
    pub leaf_type: String,
    pub name: String,
    pub extensions: Vec<String>,
    pub icon: String,
    pub ui_dir: Option<PathBuf>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginRibbonRegistration {
    pub plugin_id: String,
    pub icon: String,
    pub tooltip: String,
    pub command_id: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginStatusBarRegistration {
    pub plugin_id: String,
    pub text: String,
    pub tooltip: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginNoticePayload {
    pub message: String,
    pub timeout_ms: Option<u32>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginModalPayload {
    pub title: String,
    pub body: String,
}

/// Payload for `plugin://ui/open-leaf`: the frontend resolves the leaf type
/// against `leafRegistry` and opens a main-pane tab (ADR-049).
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginOpenLeafPayload {
    pub leaf_type: String,
}

/// Real `RegistryAdapter` (T9): routes WIT ui calls to the webview via Tauri events.
pub struct AppRegistryAdapter {
    ports: PluginPorts,
}

impl AppRegistryAdapter {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

impl RegistryAdapter for AppRegistryAdapter {
    fn register_command(&self, plugin_id: &PluginId, command_id: &str, title: &str, icon: &str) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://registry/command",
                PluginCommandRegistration {
                    plugin_id: plugin_id.to_string(),
                    command_id: command_id.to_string(),
                    title: title.to_string(),
                    icon: icon.to_string(),
                },
            );
        });
    }

    fn execute_command(&self, command_id: &str) {
        let plugins = self.ports.plugins.clone();
        let cmd = command_id.to_string();
        // Loan the target store so a blocking guest call (e.g. `ui::prompt`)
        // inside it cannot stall the rest of the host (ADR-046 liveness).
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(e) = crate::core::plugins::execute_command_unlocked(&plugins, &cmd) {
                eprintln!("[plugin] execute_command `{cmd}` failed: {e}");
            }
        });
    }

    fn register_view(&self, plugin_id: &PluginId, view_id: &str, title: &str, icon: &str) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://registry/view",
                PluginViewRegistration {
                    plugin_id: plugin_id.to_string(),
                    view_id: view_id.to_string(),
                    title: title.to_string(),
                    icon: icon.to_string(),
                },
            );
        });
    }

    fn register_leaf(
        &self,
        plugin_id: &PluginId,
        leaf_type: &str,
        name: &str,
        extensions: &[String],
        icon: &str,
    ) {
        // Bundled renderer: `<vault>/.basalt/plugins/<id>/ui/index.html`.
        // Resolved from the app's vault path (the host crate only sees the
        // plugins dir); absent = generic JSON host in the webview.
        let ui_dir = self
            .ports
            .vault_path
            .read()
            .ok()
            .and_then(|g| g.clone())
            .map(|root| {
                std::path::Path::new(&root)
                    .join(".basalt")
                    .join("plugins")
                    .join(plugin_id.as_str())
                    .join("ui")
            })
            .filter(|dir| dir.join("index.html").is_file());
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://registry/leaf",
                PluginLeafRegistration {
                    plugin_id: plugin_id.to_string(),
                    leaf_type: leaf_type.to_string(),
                    name: name.to_string(),
                    extensions: extensions.to_vec(),
                    icon: icon.to_string(),
                    ui_dir,
                },
            );
        });
    }
    fn open_leaf(&self, _plugin_id: &PluginId, leaf_type: &str) -> Result<(), String> {
        let sent = self.ports.with_handle(|app| {
            app.emit(
                "plugin://ui/open-leaf",
                PluginOpenLeafPayload {
                    leaf_type: leaf_type.to_string(),
                },
            )
        });
        sent.map(|_| ())
            .ok_or_else(|| "no app window to route the open-leaf request through".to_string())
    }

    fn add_ribbon_icon(&self, plugin_id: &PluginId, icon: &str, tooltip: &str, command_id: &str) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://registry/ribbon",
                PluginRibbonRegistration {
                    plugin_id: plugin_id.to_string(),
                    icon: icon.to_string(),
                    tooltip: tooltip.to_string(),
                    command_id: command_id.to_string(),
                },
            );
        });
    }

    fn add_status_bar(&self, plugin_id: &PluginId, text: &str, tooltip: &str) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://registry/status-bar",
                PluginStatusBarRegistration {
                    plugin_id: plugin_id.to_string(),
                    text: text.to_string(),
                    tooltip: tooltip.to_string(),
                },
            );
        });
    }

    fn show_notice(&self, message: &str, timeout_ms: Option<u32>) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://notice",
                PluginNoticePayload {
                    message: message.to_string(),
                    timeout_ms,
                },
            );
        });
    }

    fn show_modal(&self, title: &str, body: &str) {
        self.ports.with_handle(|app| {
            let _ = app.emit(
                "plugin://modal",
                PluginModalPayload {
                    title: title.to_string(),
                    body: body.to_string(),
                },
            );
        });
    }
}
