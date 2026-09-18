//! `EventsPort` adapter (T1): forwards outbound plugin events to the webview
//! and dispatches to other subscribed WASM plugins on a blocking task.

use basalt_plugin_host::{EventsPort, PluginId};
use tauri::Emitter;

use super::PluginPorts;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginEventMessage {
    pub plugin_id: String,
    pub name: String,
    pub payload: String,
}

/// Real `EventsPort` (T10): forwards outbound plugin events to the webview
/// and dispatches to other subscribed WASM plugins on a blocking task.
pub struct AppEventsPort {
    ports: PluginPorts,
}

impl AppEventsPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

impl EventsPort for AppEventsPort {
    fn emit(&self, plugin_id: &PluginId, name: &str, payload: &str) {
        // (a) Forward to webview via Tauri event
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                let _ = app.emit(
                    "plugin://event",
                    PluginEventMessage {
                        plugin_id: plugin_id.to_string(),
                        name: name.to_string(),
                        payload: payload.to_string(),
                    },
                );
            }
        }

        // (b) Deliver to other WASM subscribers via host dispatch_event on a blocking task
        let plugins = self.ports.plugins.clone();
        let event_name = name.to_string();
        let event_payload = payload.to_string();
        tauri::async_runtime::spawn_blocking(move || {
            let Ok(mut guard) = plugins.lock() else { return; };
            if let Some((_, host)) = guard.as_mut() {
                host.dispatch_event(&event_name, &event_payload);
            }
        });
    }
}