//! `MetadataPort` adapter.

use basalt_plugin_host::MetadataPort;
use basalt_types::TypedValue;

use super::PluginPorts;

/// Real `MetadataPort` (ADR-048) backed by the in-memory `Vault`.
pub struct AppMetadataPort {
    ports: PluginPorts,
}

impl AppMetadataPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }
}

fn format_typed_value(tv: &TypedValue) -> String {
    match tv {
        TypedValue::Text { value } => value.clone(),
        TypedValue::Number { value } => value.to_string(),
        TypedValue::Date { value } => value.clone(),
        TypedValue::DateTime { value } => value.clone(),
        TypedValue::Checkbox { value } => value.to_string(),
        TypedValue::Link { name, .. } => name.clone(),
        TypedValue::List { items } => items
            .iter()
            .map(format_typed_value)
            .collect::<Vec<_>>()
            .join(", "),
        TypedValue::Null => String::new(),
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
