//! `StoragePort` adapter.

use std::path::{Path, PathBuf};

use basalt_plugin_host::{PluginId, StoragePort};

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
