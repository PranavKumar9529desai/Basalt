//! `MetadataPort` adapter.

use basalt_plugin_host::MetadataPort;
use basalt_types::TypedValue;

use super::PluginPorts;

/// Real `MetadataPort` (ADR-049) backed by the in-memory `Vault`.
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
        TypedValue::Text { value } => value.to_string(),
        TypedValue::Number { value } => value.to_string(),
        TypedValue::Date { value } => value.to_string(),
        TypedValue::DateTime { value } => value.to_string(),
        TypedValue::Checkbox { value } => value.to_string(),
        TypedValue::Link { name, .. } => name.as_ref().clone(),
        TypedValue::List { items } => items
            .iter()
            .map(format_typed_value)
            .collect::<Vec<_>>()
            .join(", "),
        TypedValue::Duration { value } => value.to_text(),
        TypedValue::Object { value } => {
            let entries: Vec<String> = value
                .iter()
                .map(|(key, value)| format!("{key}: {}", format_typed_value(value)))
                .collect();
            format!("{{ {} }}", entries.join(", "))
        }
        TypedValue::Null => String::new(),
    }
}

impl MetadataPort for AppMetadataPort {
    fn frontmatter(&self, path: &str) -> std::result::Result<Vec<(String, String)>, String> {
        let vault = self.ports.vault.read();
        let Some(meta) = vault.metadata(path) else {
            return Err(format!("note not found: {path}"));
        };
        let pairs = match meta.frontmatter() {
            Some(bytes) => vault
                .frontmatter_pairs(bytes)
                .map_err(|error| error.to_string())?,
            None => Vec::new(),
        }
        .into_iter()
        .map(|(key, value)| (key, format_typed_value(&value)))
        .collect();
        Ok(pairs)
    }

    fn all_tags(&self) -> Vec<String> {
        self.ports.vault.read().all_tags()
    }

    fn backlinks(&self, path: &str) -> Vec<String> {
        self.ports.vault.read().backlink_sources(path)
    }

    fn outgoing_links(&self, path: &str) -> Vec<String> {
        let vault = self.ports.vault.read();
        let Some(meta) = vault.metadata(path) else {
            return Vec::new();
        };
        meta.links().to_string_vec()
    }
}
