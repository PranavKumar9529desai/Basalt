//! `PromptPort` adapter — forwards the guest's `ui::prompt` to a webview
//! modal and resolves the WIT call when the frontend replies.

use basalt_plugin_host::PromptPort;
use tauri::Emitter;

use super::PluginPorts;

/// Payload for `plugin://ui/prompt`: the frontend shows a single-line input
/// modal and completes the request via the `plugin_ui_prompt_result` command.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginPromptPayload {
    pub id: u64,
    pub title: String,
    pub placeholder: Option<String>,
}

/// ponytail: `request` blocks the prompting plugin's own store for up to 120 s
/// while the guest WIT call runs — inherent to synchronous wasmtime calls — but
/// the store is loaned out of the global host lock for the call
/// (`execute_command_unlocked`), so no other plugin or admin command stalls.
/// A guest looping `prompt()` DoSes only itself, and the epoch kill-switch
/// cannot interrupt a host `recv` until the call returns. Upgrade path if
/// concurrent or long-running host calls ever matter: wasmtime
/// `component-model-async` (`call_async`/`call_concurrent`) so the prompt
/// suspends instead of holding the store.
/// How long a guest `ui::prompt` blocks before giving up when the webview
/// never answers (modal closed by other means / disconnected).
const PROMPT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

/// Real `PromptPort`: forwards the request to the webview modal and resolves
/// the WIT call when the frontend replies. Blocks the plugin's own thread.
pub struct AppPromptPort {
    ports: PluginPorts,
}

impl AppPromptPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

impl PromptPort for AppPromptPort {
    fn request(&self, title: &str, placeholder: Option<&str>) -> Result<String, String> {
        let (tx, rx) = std::sync::mpsc::channel::<Option<String>>();
        let id = self.ports.prompt_bridge.register(tx);

        let result = (|| {
            let handle_guard = self
                .ports
                .app_handle
                .read()
                .map_err(|_| "prompt UI unavailable".to_string())?;
            let app = handle_guard
                .as_ref()
                .ok_or_else(|| "no app window for prompt".to_string())?;
            // Forward to the webview. If the emit fails (webview not listening
            // yet, no listener) fail fast instead of burning the full 120 s;
            // the trailing remove() drops the parked entry either way.
            app.emit(
                "plugin://ui/prompt",
                PluginPromptPayload {
                    id,
                    title: title.to_string(),
                    placeholder: placeholder.map(str::to_string),
                },
            )
            .map_err(|e| format!("prompt UI unavailable: {e}"))?;
            // Guard dropped above; the WIT call blocks on the plugin's own thread.
            match rx.recv_timeout(PROMPT_TIMEOUT) {
                Ok(Some(value)) => Ok(value),
                Ok(None) => Err("cancelled by user".to_string()),
                Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                | Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                    Err("timed out waiting for the user".to_string())
                }
            }
        })();

        // Every path (answer, cancel, timeout, emit failure) drops the parked
        // entry so a guest looping prompts cannot grow the bridge unboundedly.
        self.ports.prompt_bridge.remove(id);
        result
    }
}
