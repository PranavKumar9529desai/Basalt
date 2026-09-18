//! `RegistryAdapter` adapter (T9): routes WIT ui calls to the webview via
//! Tauri events.

use basalt_plugin_host::{PluginId, RegistryAdapter};
use tauri::Emitter;

use super::PluginPorts;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginCommandRegistration {
    pub plugin_id: String,
    pub command_id: String,
    pub title: String,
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
/// against `leafRegistry` and opens a main-pane tab (ADR-057).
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
    fn register_command(&self, plugin_id: &PluginId, command_id: &str, title: &str) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://registry/command",
                    PluginCommandRegistration {
                        plugin_id: plugin_id.to_string(),
                        command_id: command_id.to_string(),
                        title: title.to_string(),
                    },
                );
            }
        }
    }

    fn execute_command(&self, command_id: &str) {
        let plugins = self.ports.plugins.clone();
        let cmd = command_id.to_string();
        tauri::async_runtime::spawn_blocking(move || {
            let Ok(mut guard) = plugins.lock() else { return; };
            if let Some((_, host)) = guard.as_mut() {
                if let Err(e) = host.execute_command(&cmd) {
                    eprintln!("[plugin] execute_command `{cmd}` failed: {e}");
                }
            }
        });
    }

    fn register_view(&self, plugin_id: &PluginId, view_id: &str, title: &str, icon: &str) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://registry/view",
                    PluginViewRegistration {
                        plugin_id: plugin_id.to_string(),
                        view_id: view_id.to_string(),
                        title: title.to_string(),
                        icon: icon.to_string(),
                    },
                );
            }
        }
    }

    fn register_leaf(
        &self,
        plugin_id: &PluginId,
        leaf_type: &str,
        name: &str,
        extensions: &[String],
        icon: &str,
    ) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://registry/leaf",
                    PluginLeafRegistration {
                        plugin_id: plugin_id.to_string(),
                        leaf_type: leaf_type.to_string(),
                        name: name.to_string(),
                        extensions: extensions.to_vec(),
                        icon: icon.to_string(),
                    },
                );
            }
        }
    }

    fn open_leaf(&self, _plugin_id: &PluginId, leaf_type: &str) -> Result<(), String> {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://ui/open-leaf",
                    PluginOpenLeafPayload {
                        leaf_type: leaf_type.to_string(),
                    },
                );
                return Ok(());
            }
        }
        Err("no app window to route the open-leaf request through".to_string())
    }

    fn add_ribbon_icon(&self, plugin_id: &PluginId, icon: &str, tooltip: &str, command_id: &str) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://registry/ribbon",
                    PluginRibbonRegistration {
                        plugin_id: plugin_id.to_string(),
                        icon: icon.to_string(),
                        tooltip: tooltip.to_string(),
                        command_id: command_id.to_string(),
                    },
                );
            }
        }
    }

    fn add_status_bar(&self, plugin_id: &PluginId, text: &str, tooltip: &str) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://registry/status-bar",
                    PluginStatusBarRegistration {
                        plugin_id: plugin_id.to_string(),
                        text: text.to_string(),
                        tooltip: tooltip.to_string(),
                    },
                );
            }
        }
    }

    fn show_notice(&self, message: &str, timeout_ms: Option<u32>) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://notice",
                    PluginNoticePayload {
                        message: message.to_string(),
                        timeout_ms,
                    },
                );
            }
        }
    }

    fn show_modal(&self, title: &str, body: &str) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://modal",
                    PluginModalPayload {
                        title: title.to_string(),
                        body: body.to_string(),
                    },
                );
            }
        }
    }
}