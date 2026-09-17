//! Registry adapter: bookkeeping for plugin contributions routed from WIT
//! `ui.*` / `editor.*` calls into the ADR-018 registries via ports.

use crate::types::PluginId;
use parking_lot::Mutex;
use std::collections::HashMap;

/// Command id → owning plugin id, so `execute-command` can route plugin
/// commands back to their owner's `handle-command` export.
#[derive(Default)]
pub struct ContributionRegistry {
    commands: Mutex<HashMap<String, PluginId>>,
    views: Mutex<HashMap<String, PluginId>>,
}

impl ContributionRegistry {
    pub fn register_command(&self, plugin: &PluginId, command_id: &str) {
        self.commands
            .lock()
            .insert(command_id.to_string(), plugin.clone());
    }

    pub fn register_view(&self, plugin: &PluginId, view_id: &str) {
        self.views
            .lock()
            .insert(view_id.to_string(), plugin.clone());
    }

    /// Which plugin owns this command, if any.
    pub fn owner_of_command(&self, command_id: &str) -> Option<PluginId> {
        self.commands.lock().get(command_id).cloned()
    }

    /// Which plugin owns this view, if any.
    pub fn owner_of_view(&self, view_id: &str) -> Option<PluginId> {
        self.views.lock().get(view_id).cloned()
    }

    /// Drop all contributions of a plugin (disable / shutdown).
    pub fn remove_plugin(&self, plugin: &PluginId) {
        let mut commands = self.commands.lock();
        commands.retain(|_, owner| owner != plugin);
        let mut views = self.views.lock();
        views.retain(|_, owner| owner != plugin);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes_command_to_owner() {
        let reg = ContributionRegistry::default();
        reg.register_command(&"zotero".into(), "zotero:insert-citation");
        assert_eq!(
            reg.owner_of_command("zotero:insert-citation"),
            Some("zotero".to_string())
        );
        assert_eq!(reg.owner_of_command("unknown"), None);
    }

    #[test]
    fn remove_plugin_drops_all() {
        let reg = ContributionRegistry::default();
        reg.register_command(&"a".into(), "a:one");
        reg.register_command(&"a".into(), "a:two");
        reg.register_command(&"b".into(), "b:one");
        reg.remove_plugin(&"a".into());
        assert_eq!(reg.owner_of_command("a:one"), None);
        assert_eq!(reg.owner_of_command("a:two"), None);
        assert_eq!(reg.owner_of_command("b:one"), Some("b".into()));
    }
}
