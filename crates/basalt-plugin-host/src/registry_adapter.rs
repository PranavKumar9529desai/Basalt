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

/// Per-plugin event subscriptions (T1): recorded on `events::on`, dropped when
/// the plugin is disabled/unloaded. Host-internal — the event delivery pass
/// (future slice) consults `subscribers_of`.
#[derive(Default)]
pub struct SubscriptionRegistry {
    subs: Mutex<HashMap<PluginId, Vec<String>>>,
}

impl SubscriptionRegistry {
    /// Record a subscription. Deduped per plugin+name (a guest may subscribe
    /// twice; that must not double-deliver).
    pub fn subscribe(&self, plugin: &PluginId, name: &str) {
        let mut subs = self.subs.lock();
        let names = subs.entry(plugin.clone()).or_default();
        if !names.iter().any(|n| n == name) {
            names.push(name.to_string());
        }
    }

    /// Drop all subscriptions of a plugin (deinit/disable — T1 cleanup).
    pub fn remove_plugin(&self, plugin: &PluginId) {
        self.subs.lock().remove(plugin);
    }

    /// Plugins currently subscribed to `name`, for the event delivery pass.
    pub fn subscribers_of(&self, name: &str) -> Vec<PluginId> {
        self.subs
            .lock()
            .iter()
            .filter(|(_, names)| names.iter().any(|n| n == name))
            .map(|(id, _)| id.clone())
            .collect()
    }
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

    /// Command ids a plugin registered — surfaces the plugin's palette
    /// commands to the app (`PluginInfo.commands`).
    pub fn commands_of(&self, plugin: &PluginId) -> Vec<String> {
        self.commands
            .lock()
            .iter()
            .filter(|(_, owner)| **owner == *plugin)
            .map(|(command, _)| command.clone())
            .collect()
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
            Some(PluginId::from("zotero"))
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

    #[test]
    fn commands_of_lists_a_plugins_commands() {
        let reg = ContributionRegistry::default();
        reg.register_command(&"a".into(), "a:one");
        reg.register_command(&"a".into(), "a:two");
        reg.register_command(&"b".into(), "b:one");
        let mut a = reg.commands_of(&"a".into());
        a.sort();
        assert_eq!(a, vec!["a:one", "a:two"]);
        assert_eq!(reg.commands_of(&"unknown".into()), Vec::<String>::new());
    }

    #[test]
    fn subscriptions_dedupe_and_cleanup() {
        let reg = SubscriptionRegistry::default();
        reg.subscribe(&"a".into(), "vault:modify");
        reg.subscribe(&"a".into(), "vault:modify");
        reg.subscribe(&"b".into(), "vault:modify");
        assert_eq!(reg.subscribers_of("vault:modify").len(), 2);
        assert_eq!(reg.subscribers_of("vault:create"), Vec::<PluginId>::new());

        reg.remove_plugin(&"a".into());
        assert_eq!(reg.subscribers_of("vault:modify"), vec!["b".to_string()]);
    }
}
