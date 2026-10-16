//! Registry adapter: bookkeeping for plugin contributions routed from WIT
//! `ui.*` / `editor.*` calls into the ADR-011 registries via ports.

use crate::types::{PluginId, PluginLeafInfo};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

/// A plugin contribution targeting a registered id — the mapping key, plus the
/// owning plugin so disable can detach everything in one pass.
#[derive(Clone, Debug, PartialEq, Eq)]
struct LeafRegistration {
    owner: PluginId,
    name: String,
    extensions: Vec<String>,
    icon: String,
    /// Plugin directory at registration time — resolves the bundled `ui/`
    /// renderer without a second lookup.
    dir: PathBuf,
}

/// Command id → (owning plugin, title, Tabler icon name) so `execute-command`
/// can route plugin commands back to their owner's `handle-command` export
/// and `PluginInfo` can surface palette icons.
#[derive(Default)]
pub struct ContributionRegistry {
    commands: Mutex<HashMap<String, (PluginId, String, String)>>,
    views: Mutex<HashMap<String, (PluginId, String, String)>>,
    leaves: Mutex<HashMap<String, LeafRegistration>>,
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
        let mut subs = self.subs.lock().expect("registry mutex poisoned");
        let names = subs.entry(plugin.clone()).or_default();
        if !names.iter().any(|n| n == name) {
            names.push(name.to_string());
        }
    }

    /// Drop all subscriptions of a plugin (deinit/disable — T1 cleanup).
    pub fn remove_plugin(&self, plugin: &PluginId) {
        self.subs
            .lock()
            .expect("registry mutex poisoned")
            .remove(plugin);
    }

    /// Plugins currently subscribed to `name`, for the event delivery pass.
    pub fn subscribers_of(&self, name: &str) -> Vec<PluginId> {
        self.subs
            .lock()
            .expect("registry mutex poisoned")
            .iter()
            .filter(|(_, names)| names.iter().any(|n| n == name))
            .map(|(id, _)| id.clone())
            .collect()
    }
}

impl ContributionRegistry {
    pub fn register_command(&self, plugin: &PluginId, command_id: &str, title: &str, icon: &str) {
        self.commands
            .lock()
            .expect("registry mutex poisoned")
            .insert(
                command_id.to_string(),
                (plugin.clone(), title.to_string(), icon.to_string()),
            );
    }

    pub fn register_view(&self, plugin: &PluginId, view_id: &str, title: &str, icon: &str) {
        self.views.lock().expect("registry mutex poisoned").insert(
            view_id.to_string(),
            (plugin.clone(), title.to_string(), icon.to_string()),
        );
    }
    pub fn register_leaf(
        &self,
        plugin: &PluginId,
        dir: &std::path::Path,
        leaf_type: &str,
        name: &str,
        extensions: &[String],
        icon: &str,
    ) {
        let mut leaves = self.leaves.lock().expect("registry mutex poisoned");
        if let Some(existing) = leaves.get(leaf_type) {
            // A leaf type is owned by its first registrant (ADR-049, mirrors
            // the global-unique viewType convention): a second plugin must
            // not hitchhike on or hijack it. Same-owner re-registration
            // (re-init after enable) still refreshes the metadata.
            if &existing.owner != plugin {
                return;
            }
        }
        leaves.insert(
            leaf_type.to_string(),
            LeafRegistration {
                owner: plugin.clone(),
                name: name.to_string(),
                extensions: extensions.to_vec(),
                icon: icon.to_string(),
                dir: dir.to_path_buf(),
            },
        );
    }

    /// Which plugin owns this command, if any.
    pub fn owner_of_command(&self, command_id: &str) -> Option<PluginId> {
        self.commands
            .lock()
            .expect("registry mutex poisoned")
            .get(command_id)
            .map(|(owner, _, _)| owner.clone())
    }

    /// Commands a plugin registered — (command id, title, Tabler icon name).
    /// Surfaces the plugin's palette commands to the app
    /// (`PluginInfo.commands`).
    pub fn commands_of(&self, plugin: &PluginId) -> Vec<(String, String, String)> {
        self.commands
            .lock()
            .expect("registry mutex poisoned")
            .iter()
            .filter(|(_, (owner, _, _))| owner == plugin)
            .map(|(command, (_, title, icon))| (command.clone(), title.clone(), icon.clone()))
            .collect()
    }

    /// Dock views a plugin registered — (view id, title, icon). Surfaces to
    /// the app via `PluginInfo.views` so the frontend can register boot-time
    /// views from the snapshot even when the live registry event raced the
    /// webview mounting (T16 fix).
    pub fn views_of(&self, plugin: &PluginId) -> Vec<(String, String, String)> {
        self.views
            .lock()
            .expect("registry mutex poisoned")
            .iter()
            .filter(|(_, (owner, _, _))| owner == plugin)
            .map(|(view, (_, title, icon))| (view.clone(), title.clone(), icon.clone()))
            .collect()
    }
    /// Custom leaves a plugin registered via `ui::register-leaf` (ADR-049).
    /// `ui_dir` resolves when `<plugin_dir>/ui/index.html` exists — the
    /// bundled self-contained renderer the frontend mounts in an iframe.
    pub fn leaves_of(&self, plugin: &PluginId) -> Vec<PluginLeafInfo> {
        self.leaves
            .lock()
            .expect("registry mutex poisoned")
            .iter()
            .filter(|(_, reg)| &reg.owner == plugin)
            .map(|(leaf_type, reg)| {
                let entry = reg.dir.join("ui").join("index.html");
                PluginLeafInfo {
                    leaf_type: leaf_type.clone(),
                    name: reg.name.clone(),
                    extensions: reg.extensions.clone(),
                    icon: reg.icon.clone(),
                    ui_dir: entry.is_file().then(|| reg.dir.join("ui")),
                }
            })
            .collect()
    }

    /// Which plugin owns this leaf type, if any — `ui::open-leaf` may only
    /// open a leaf the CALLING plugin registered (ADR-049).
    pub fn owner_of_leaf(&self, leaf_type: &str) -> Option<PluginId> {
        self.leaves
            .lock()
            .expect("registry mutex poisoned")
            .get(leaf_type)
            .map(|reg| reg.owner.clone())
    }

    /// Drop all contributions of a plugin (disable / shutdown).
    pub fn remove_plugin(&self, plugin: &PluginId) {
        let mut commands = self.commands.lock().expect("registry mutex poisoned");
        commands.retain(|_, (owner, _, _)| owner != plugin);
        let mut views = self.views.lock().expect("registry mutex poisoned");
        views.retain(|_, (owner, _, _)| owner != plugin);
        let mut leaves = self.leaves.lock().expect("registry mutex poisoned");
        leaves.retain(|_, reg| &reg.owner != plugin);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routes_command_to_owner() {
        let reg = ContributionRegistry::default();
        reg.register_command(
            &"zotero".into(),
            "zotero:insert-citation",
            "Insert citation",
            "IconPlus",
        );
        assert_eq!(
            reg.owner_of_command("zotero:insert-citation"),
            Some(PluginId::from("zotero"))
        );
        assert_eq!(reg.owner_of_command("unknown"), None);
    }

    #[test]
    fn remove_plugin_drops_all() {
        let reg = ContributionRegistry::default();
        reg.register_command(&"a".into(), "a:one", "One", "IconPlus");
        reg.register_command(&"a".into(), "a:two", "Two", "");
        reg.register_command(&"b".into(), "b:one", "B one", "IconX");
        reg.remove_plugin(&"a".into());
        assert_eq!(reg.owner_of_command("a:one"), None);
        assert_eq!(reg.owner_of_command("a:two"), None);
        assert_eq!(reg.owner_of_command("b:one"), Some("b".into()));
    }

    #[test]
    fn commands_of_lists_a_plugins_commands() {
        let reg = ContributionRegistry::default();
        reg.register_command(&"a".into(), "a:one", "One", "IconPlus");
        reg.register_command(&"a".into(), "a:two", "Two", "");
        reg.register_command(&"b".into(), "b:one", "B one", "IconX");
        let mut a = reg.commands_of(&"a".into());
        a.sort();
        assert_eq!(
            a,
            vec![
                (
                    "a:one".to_string(),
                    "One".to_string(),
                    "IconPlus".to_string()
                ),
                ("a:two".to_string(), "Two".to_string(), String::new()),
            ]
        );
        assert_eq!(
            reg.commands_of(&"unknown".into()),
            Vec::<(String, String, String)>::new()
        );
    }

    #[test]
    fn views_of_lists_a_plugins_views() {
        let reg = ContributionRegistry::default();
        reg.register_view(&"a".into(), "a:dock", "A Dock", "layout-sidebar");
        reg.register_view(&"a".into(), "a:other", "A Other", "eye");
        reg.register_view(&"b".into(), "b:dock", "B Dock", "layout-sidebar");
        let mut a = reg.views_of(&"a".into());
        a.sort();
        assert_eq!(
            a,
            vec![
                (
                    "a:dock".to_string(),
                    "A Dock".to_string(),
                    "layout-sidebar".to_string()
                ),
                (
                    "a:other".to_string(),
                    "A Other".to_string(),
                    "eye".to_string()
                ),
            ]
        );
        assert_eq!(
            reg.views_of(&"unknown".into()),
            Vec::<(String, String, String)>::new()
        );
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
