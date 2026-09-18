//! Real `VaultPort`, `StoragePort`, and `NetPort` adapters (ADR-054).
//!
//! The vault adapter mirrors the command-layer write choke point
//! (`commands/common.rs`): self-write markers BEFORE touching disk so the
//! watcher stays silent, vault cache + search index updated directly, nothing
//! emitted. The helpers here are small duplicates of those in `commands/`
//! rather than imports — the ports live in `core/` (below `commands`), so an
//! import would invert the layering. Keep them in lockstep with the command
//! order; that order IS the contract.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use basalt_plugin_host::{
    EditorPort, EventsPort, HttpResponseData, MetadataPort, NetPort, PluginId, RegistryAdapter,
    SearchPort, StoragePort, VaultPort,
};
use basalt_search::SearchState;
use basalt_vault::Vault;

/// The app-layer handles the ports drive, cloned cheaply off `AppState`
/// (every field is an `Arc`). Boots run on spawned threads that cannot borrow
/// app state, so the handles are captured up front.
#[derive(Clone)]
pub struct PluginPorts {
    pub vault: Arc<RwLock<Vault>>,
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub search: Arc<RwLock<Option<SearchState>>>,
    pub app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
    pub plugins: super::HostSlot,
}

impl PluginPorts {
    pub fn from_state(state: &crate::app_state::AppState) -> Self {
        Self {
            vault: state.vault.clone(),
            self_writes: state.self_writes.clone(),
            search: state.search.clone(),
            app_handle: state.app_handle.clone(),
            plugins: state.plugins.clone(),
        }
    }
}

/// Mark a path as an app-initiated write so the watcher stays silent.
fn register_self_write(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    if let Ok(mut guard) = self_writes.lock() {
        guard.insert(path.to_path_buf());
    }
}

fn rollback_self_write(self_writes: &Arc<Mutex<HashSet<PathBuf>>>, path: &Path) {
    if let Ok(mut guard) = self_writes.lock() {
        guard.remove(path);
    }
}

/// Inline `#tags` for the search index tag field (mirrors `commands/common.rs`).
fn extract_inline_tags(content: &str) -> String {
    content
        .split_whitespace()
        .filter(|w| w.starts_with('#') && w.len() > 1)
        .map(|w| w.trim_start_matches('#'))
        .collect::<Vec<_>>()
        .join(" ")
}

fn index_upsert(search: &Arc<RwLock<Option<SearchState>>>, path: &str, content: &str) {
    if let Ok(mut guard) = search.write() {
        if let Some(ref mut s) = *guard {
            let tags = extract_inline_tags(content);
            let _ = s.update_document(path, content, &tags);
            let _ = s.flush_if_due();
        }
    }
}

fn index_remove(search: &Arc<RwLock<Option<SearchState>>>, path: &str) {
    if let Ok(mut guard) = search.write() {
        if let Some(ref mut s) = *guard {
            let _ = s.remove_document(path);
            let _ = s.flush_if_due();
        }
    }
}

/// `VaultPort` over the real in-memory vault + on-disk notes. Accepts absolute
/// paths — the host passes through whatever the plugin supplied.
pub struct AppVaultPort {
    ports: PluginPorts,
}

impl AppVaultPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

impl VaultPort for AppVaultPort {
    fn read_note(&self, path: &str) -> std::result::Result<String, String> {
        std::fs::read_to_string(path).map_err(|e| format!("failed to read note: {e}"))
    }

    fn list_notes(&self, dir: Option<&str>) -> Vec<String> {
        let Ok(vault) = self.ports.vault.read() else {
            return Vec::new();
        };
        match dir {
            Some(d) if !d.is_empty() => vault
                .note_paths()
                .into_iter()
                .filter(|p| p == d || p.starts_with(&format!("{d}/")))
                .collect(),
            _ => vault.note_paths(),
        }
    }

    fn path_exists(&self, path: &str) -> bool {
        Path::new(path).exists()
    }

    fn write_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        write_note_inner(&self.ports, path, content)
    }

    fn create_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        let abs = PathBuf::from(path);
        if abs.exists() {
            return Err(format!("note already exists: {path}"));
        }
        if let Some(parent) = abs.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("failed to create parent directory: {e}"))?;
            }
        }
        write_note_inner(&self.ports, path, content)
    }

    fn delete_note(&self, path: &str) -> std::result::Result<(), String> {
        register_self_write(&self.ports.self_writes, Path::new(path));
        std::fs::remove_file(path).map_err(|e| format!("failed to delete note: {e}"))?;
        if let Ok(mut vault) = self.ports.vault.write() {
            vault.remove_note(path);
        }
        index_remove(&self.ports.search, path);
        Ok(())
    }

    fn rename_note(&self, from_path: &str, to_path: &str) -> std::result::Result<(), String> {
        let from = PathBuf::from(from_path);
        let to = PathBuf::from(to_path);
        register_self_write(&self.ports.self_writes, &from);
        register_self_write(&self.ports.self_writes, &to);
        std::fs::rename(&from, &to).map_err(|e| format!("failed to rename note: {e}"))?;
        let content = std::fs::read_to_string(&to)
            .map_err(|e| format!("failed to read renamed note: {e}"))?;
        if let Ok(mut vault) = self.ports.vault.write() {
            vault.remove_note(from_path);
            vault.add_note(to_path, &content);
        }
        index_remove(&self.ports.search, from_path);
        index_upsert(&self.ports.search, to_path, &content);
        Ok(())
    }
}

/// Disk write + vault cache + search index, in the canonical write-choke-point
/// order (self-write marker registered BEFORE the write, rolled back on
/// failure). Shared by `write_note` and `create_note`.
fn write_note_inner(
    ports: &PluginPorts,
    path: &str,
    content: &str,
) -> std::result::Result<(), String> {
    register_self_write(&ports.self_writes, Path::new(path));
    if let Err(e) = std::fs::write(path, content) {
        rollback_self_write(&ports.self_writes, Path::new(path));
        return Err(format!("failed to write note: {e}"));
    }
    if let Ok(mut vault) = ports.vault.write() {
        vault.add_note(path, content);
    }
    index_upsert(&ports.search, path, content);
    Ok(())
}

/// Per-plugin KV store at `<vault>/.basalt/plugins/<plugin_id>/data.json`.
/// Whole file is read and rewritten on every call — the file is tiny and the
/// load-modify-save shape is the simplest correct approach (no cache layer).
pub struct AppStoragePort {
    vault_root: String,
}

impl AppStoragePort {
    pub fn new(vault_root: String) -> Self {
        Self { vault_root }
    }

    fn data_path(&self, plugin_id: &PluginId) -> PathBuf {
        Path::new(&self.vault_root)
            .join(".basalt")
            .join("plugins")
            .join(plugin_id.as_str())
            .join("data.json")
    }

    fn load_map(&self, plugin_id: &PluginId) -> serde_json::Map<String, serde_json::Value> {
        std::fs::read_to_string(self.data_path(plugin_id))
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| match v {
                serde_json::Value::Object(map) => Some(map),
                _ => None,
            })
            .unwrap_or_default()
    }

    fn save_map(&self, plugin_id: &PluginId, map: &serde_json::Map<String, serde_json::Value>) {
        let path = self.data_path(plugin_id);
        let Some(parent) = path.parent() else {
            return;
        };
        let _ = std::fs::create_dir_all(parent);
        if let Ok(json) = serde_json::to_string_pretty(map) {
            let _ = std::fs::write(path, json);
        }
    }
}

impl StoragePort for AppStoragePort {
    fn get(&self, plugin_id: &PluginId, key: &str) -> Option<String> {
        self.load_map(plugin_id)
            .get(key)
            .and_then(|v| v.as_str())
            .map(str::to_string)
    }

    fn set(&self, plugin_id: &PluginId, key: &str, value: &str) {
        let mut map = self.load_map(plugin_id);
        map.insert(
            key.to_string(),
            serde_json::Value::String(value.to_string()),
        );
        self.save_map(plugin_id, &map);
    }

    fn delete(&self, plugin_id: &PluginId, key: &str) {
        let mut map = self.load_map(plugin_id);
        map.remove(key);
        self.save_map(plugin_id, &map);
    }

    fn keys(&self, plugin_id: &PluginId) -> Vec<String> {
        self.load_map(plugin_id).keys().cloned().collect()
    }
}

/// Blocking HTTP client for the `net:http` capability. ureq with its default
/// rustls (ring) TLS; the plugin host runs port calls on a blocking task, so
/// blocking is the right threading model.
pub struct AppNetPort {
    agent: ureq::Agent,
}

impl Default for AppNetPort {
    fn default() -> Self {
        Self {
            agent: ureq::Agent::config_builder()
                .timeout_connect(Some(std::time::Duration::from_secs(10)))
                .timeout_global(Some(std::time::Duration::from_secs(30)))
                .build()
                .into(),
        }
    }
}

impl NetPort for AppNetPort {
    fn http_request(
        &self,
        url: &str,
        method: &str,
        body: Option<&str>,
    ) -> std::result::Result<HttpResponseData, String> {
        let request = ureq::http::Request::builder()
            .method(method)
            .uri(url)
            .body(body.unwrap_or("").to_string())
            .map_err(|e| format!("invalid request: {e}"))?;

        let mut response = self
            .agent
            .run(request)
            .map_err(|e| format!("network error: {e}"))?;

        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .map(|(name, value)| {
                (
                    name.to_string(),
                    value.to_str().unwrap_or_default().to_string(),
                )
            })
            .collect();
        let body = response
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("failed to read response body: {e}"))?;

        Ok(HttpResponseData {
            status,
            headers,
            body,
        })
    }
}

/// Real `MetadataPort` (ADR-056) backed by the in-memory `Vault`.
pub struct AppMetadataPort {
    ports: PluginPorts,
}

impl AppMetadataPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

fn format_typed_value(tv: &basalt_types::TypedValue) -> String {
    match tv {
        basalt_types::TypedValue::Text { value } => value.clone(),
        basalt_types::TypedValue::Number { value } => value.to_string(),
        basalt_types::TypedValue::Date { value } => value.clone(),
        basalt_types::TypedValue::DateTime { value } => value.clone(),
        basalt_types::TypedValue::Checkbox { value } => value.to_string(),
        basalt_types::TypedValue::Link { name, .. } => name.clone(),
        basalt_types::TypedValue::List { items } => items
            .iter()
            .map(format_typed_value)
            .collect::<Vec<_>>()
            .join(", "),
        basalt_types::TypedValue::Null => String::new(),
    }
}

impl MetadataPort for AppMetadataPort {
    fn frontmatter(&self, path: &str) -> std::result::Result<Vec<(String, String)>, String> {
        let Ok(vault) = self.ports.vault.read() else {
            return Err("vault lock poisoned".to_string());
        };
        let Some(meta) = vault.metadata(path) else {
            return Err(format!("note not found: {path}"));
        };
        let mut pairs = Vec::new();
        if let Some(yaml) = &meta.frontmatter {
            for (k, v) in basalt_types::yaml_to_typed_pairs(yaml) {
                pairs.push((k, format_typed_value(&v)));
            }
        }
        Ok(pairs)
    }

    fn all_tags(&self) -> Vec<String> {
        let Ok(vault) = self.ports.vault.read() else {
            return Vec::new();
        };
        vault.all_tags()
    }

    fn backlinks(&self, path: &str) -> Vec<String> {
        let Ok(vault) = self.ports.vault.read() else {
            return Vec::new();
        };
        vault.backlink_sources(path)
    }

    fn outgoing_links(&self, path: &str) -> Vec<String> {
        let Ok(vault) = self.ports.vault.read() else {
            return Vec::new();
        };
        let Some(meta) = vault.metadata(path) else {
            return Vec::new();
        };
        meta.links.clone()
    }
}

/// Real `SearchPort` (ADR-056) backed by `SearchState` (Tantivy).
pub struct AppSearchPort {
    ports: PluginPorts,
}

impl AppSearchPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

impl SearchPort for AppSearchPort {
    fn query(&self, _plugin_id: &PluginId, text: &str, limit: Option<u32>) -> Vec<String> {
        let Ok(mut guard) = self.ports.search.write() else {
            return Vec::new();
        };
        let Some(ref mut search) = *guard else {
            return Vec::new();
        };
        let max_results = limit.unwrap_or(20) as usize;
        let result = search.search_content(text, max_results);
        result.files.into_iter().map(|f| f.path).collect()
    }
}

// ---------------------------------------------------------------------------
// Events & Registry Ports (T9, T10)
// ---------------------------------------------------------------------------

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginEventMessage {
    pub plugin_id: String,
    pub name: String,
    pub payload: String,
}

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
                use tauri::Emitter;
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
                use tauri::Emitter;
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
                use tauri::Emitter;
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
                use tauri::Emitter;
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

    fn add_ribbon_icon(&self, plugin_id: &PluginId, icon: &str, tooltip: &str, command_id: &str) {
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                use tauri::Emitter;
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
                use tauri::Emitter;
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
                use tauri::Emitter;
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
                use tauri::Emitter;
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
        if let Ok(handle_guard) = self.ports.app_handle.read() {
            if let Some(app) = handle_guard.as_ref() {
                use tauri::Emitter;
                let _ = app.emit(
                    "plugin://editor/extension",
                    PluginEditorExtensionRegistration {
                        plugin_id: plugin_id.to_string(),
                        spec_kind: spec_kind.to_string(),
                        json_payload: json_payload.to_string(),
                    },
                );
            }
        }
    }
}


