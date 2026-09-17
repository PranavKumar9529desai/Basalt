//! Host function implementations: WIT-call handlers that enforce
//! capabilities (crate::capabilities), then route to the app's ports.
//!
//! The `bindgen!` macro (crate::engine) generates `Host` traits shaped after
//! the WIT interfaces. Each impl reads the per-plugin `PluginData` from the
//! store: plugin id, granted capabilities, and the shared `PluginContext`
//! with its ports.

use std::collections::HashMap;

use crate::capabilities::*;
use crate::engine::basalt::plugin::search::SearchResult;
use crate::engine::basalt::plugin::types::{ExtensionSpec, HttpResponse};
use crate::engine::PluginData;

/// The WIT error type for fallible host calls is `string`, matching the
/// canonical WIT (`result<T, string>`).
pub type WitResult<T> = std::result::Result<T, String>;

impl PluginData {
    /// Capability check that converts the typed error into the WIT `string`
    /// error for a fallible host call (`result<T, string>`).
    fn require_cap(&self, cap: &str) -> WitResult<()> {
        require(&self.id, &self.caps, cap).map_err(|e| e.to_string())
    }

    /// Capability check for infallible WIT calls (no result to carry the
    /// denial back in). Denials are logged, never silently dropped.
    fn granted(&self, cap: &str) -> bool {
        match require(&self.id, &self.caps, cap) {
            Ok(()) => true,
            Err(e) => {
                self.ctx.log.warn(&format!("{e} — call ignored"));
                false
            }
        }
    }
}

// Vault ----------------------------------------------------------------
// Phase 0: read ops are ungated (pomodoro relies on vault:read+write);
// write ops enforce `vault:write`.

impl crate::engine::basalt::plugin::vault::Host for PluginData {
    fn read_note(&mut self, path: String) -> WitResult<String> {
        self.ctx
            .vault
            .read_note(&path)
            .map_err(|e| format!("vault::read_note: {e}"))
    }

    fn list_notes(&mut self, dir: Option<String>) -> Vec<String> {
        self.ctx.vault.list_notes(dir.as_deref())
    }

    fn path_exists(&mut self, path: String) -> bool {
        self.ctx.vault.path_exists(&path)
    }

    fn write_note(&mut self, path: String, content: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        self.ctx
            .vault
            .write_note(&path, &content)
            .map_err(|e| format!("vault::write_note: {e}"))
    }

    fn create_note(&mut self, path: String, content: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        self.ctx
            .vault
            .create_note(&path, &content)
            .map_err(|e| format!("vault::create_note: {e}"))
    }

    fn delete_note(&mut self, path: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        self.ctx
            .vault
            .delete_note(&path)
            .map_err(|e| format!("vault::delete_note: {e}"))
    }

    fn rename_note(&mut self, from_path: String, to_path: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        self.ctx
            .vault
            .rename_note(&from_path, &to_path)
            .map_err(|e| format!("vault::rename_note: {e}"))
    }
}

// Metadata -------------------------------------------------------------

impl crate::engine::basalt::plugin::metadata::Host for PluginData {
    fn frontmatter(&mut self, path: String) -> WitResult<HashMap<String, String>> {
        self.ctx
            .metadata
            .frontmatter(&path)
            .map(|pairs| pairs.into_iter().collect())
            .map_err(|e| format!("metadata::frontmatter: {e}"))
    }

    fn all_tags(&mut self) -> Vec<String> {
        self.ctx.metadata.all_tags()
    }

    fn backlinks(&mut self, path: String) -> Vec<String> {
        self.ctx.metadata.backlinks(&path)
    }

    fn outgoing_links(&mut self, path: String) -> Vec<String> {
        self.ctx.metadata.outgoing_links(&path)
    }
}

// Storage --------------------------------------------------------------
// Namespaced by plugin id inside the port (ADR-054 Tier 3); capability
// `storage:kv` gates every read/write.

impl crate::engine::basalt::plugin::storage::Host for PluginData {
    fn get(&mut self, key: String) -> Option<String> {
        if !self.granted(CAP_STORAGE_KV) {
            return None;
        }
        self.ctx.storage.get(&self.id, &key)
    }

    fn set(&mut self, key: String, value: String) {
        if self.granted(CAP_STORAGE_KV) {
            self.ctx.storage.set(&self.id, &key, &value);
        }
    }

    fn delete(&mut self, key: String) {
        if self.granted(CAP_STORAGE_KV) {
            self.ctx.storage.delete(&self.id, &key);
        }
    }

    fn keys(&mut self) -> Vec<String> {
        if self.granted(CAP_STORAGE_KV) {
            self.ctx.storage.keys(&self.id)
        } else {
            Vec::new()
        }
    }
}

// Logging --------------------------------------------------------------

impl crate::engine::basalt::plugin::logging::Host for PluginData {
    fn log_info(&mut self, message: String) {
        self.ctx.log.info(&message);
    }

    fn log_warn(&mut self, message: String) {
        self.ctx.log.warn(&message);
    }

    fn log_error(&mut self, message: String) {
        self.ctx.log.error(&message);
    }
}

// UI -------------------------------------------------------------------
// `ui:register` gates contribution registration; execute/show pass through
// toward the app's registries (ADI-018) regardless.

impl crate::engine::basalt::plugin::ui::Host for PluginData {
    fn register_view(&mut self, view_id: String, title: String, icon: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.contributions.register_view(&self.id, &view_id);
            self.ctx
                .registry
                .register_view(&self.id, &view_id, &title, &icon);
        }
    }

    fn register_command(&mut self, command_id: String, title: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.contributions.register_command(&self.id, &command_id);
            self.ctx
                .registry
                .register_command(&self.id, &command_id, &title);
        }
    }

    fn execute_command(&mut self, command_id: String) {
        self.ctx.registry.execute_command(&command_id);
    }

    fn add_ribbon_icon(&mut self, icon: String, tooltip: String, command_id: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.ctx
                .registry
                .add_ribbon_icon(&self.id, &icon, &tooltip, &command_id);
        }
    }

    fn add_status_bar(&mut self, text: String, tooltip: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.ctx.registry.add_status_bar(&self.id, &text, &tooltip);
        }
    }

    fn show_notice(&mut self, message: String, timeout_ms: Option<u32>) {
        self.ctx.registry.show_notice(&message, timeout_ms);
    }

    fn show_modal(&mut self, title: String, body: String) {
        self.ctx.registry.show_modal(&title, &body);
    }
}

// Events ---------------------------------------------------------------
// T1 namespacing enforced by the HOST: a plugin may only emit under its own
// id prefix. Subscriptions are recorded in the lifecycle record; the host
// drops them on deinit (WIT docblock).

impl crate::engine::basalt::plugin::events::Host for PluginData {
    fn emit(&mut self, name: String, payload: String) -> WitResult<()> {
        let prefix = format!("{}:", self.id);
        if !name.starts_with(&prefix) {
            return Err(format!(
                "events::emit: event `{name}` must start with this plugin's id prefix `{prefix}`"
            ));
        }
        self.ctx.events.emit(&self.id, &name, &payload);
        Ok(())
    }

    fn on(&mut self, name: String) -> WitResult<()> {
        // T1: hoisted into the host's subscription table, dropped on
        // deinit/disable. The delivery pass (future slice) consults it.
        self.subscriptions.subscribe(&self.id, &name);
        Ok(())
    }
}

// Editor / search / net — Phase 1/3 features; capability-gated and explicit
// not-implemented for net (pomodoro declares none of these).

impl crate::engine::basalt::plugin::editor::Host for PluginData {
    fn register_extension(&mut self, spec: ExtensionSpec) {
        if self.granted(CAP_EDITOR_CM6) {
            self.ctx
                .editor
                .register_extension(&self.id, &spec.kind, &spec.json_payload);
        }
    }
}

impl crate::engine::basalt::plugin::search::Host for PluginData {
    fn query(&mut self, text: String, limit: Option<u32>) -> Vec<SearchResult> {
        if self.granted(CAP_SEARCH_QUERY) {
            self.ctx
                .search
                .query(&self.id, &text, limit)
                .into_iter()
                .map(|path| SearchResult {
                    path,
                    score: 0.0,
                    snippet: None,
                })
                .collect()
        } else {
            Vec::new()
        }
    }
}

impl crate::engine::basalt::plugin::net::Host for PluginData {
    fn http_request(
        &mut self,
        url: String,
        method: String,
        body: Option<String>,
        headers: Option<HashMap<String, String>>,
    ) -> WitResult<HttpResponse> {
        self.require_cap(CAP_NET_HTTP)?;
        let response = self.ctx.net.http_request(&url, &method, body.as_deref())?;
        let _ = headers; // Phase 1: forward request headers when the port grows.
        Ok(HttpResponse {
            status: response.status,
            headers: response.headers.into_iter().collect(),
            body: response.body,
        })
    }
}
