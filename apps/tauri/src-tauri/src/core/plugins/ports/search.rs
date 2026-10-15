//! `SearchPort` adapter.

use basalt_plugin_host::{PluginId, SearchPort};

use super::PluginPorts;

/// Real `SearchPort` (ADR-048) backed by `SearchState` (Tantivy).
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
        let result = search.search_content_with_options(
            text,
            max_results,
            basalt_types::SearchOptions::default(),
        );
        result.files.into_iter().map(|f| f.path).collect()
    }
}
