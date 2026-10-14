//! `VaultPort` adapter.
//!
//! Implements the plugin host's `VaultPort` trait using the canonical
//! write choke point (`core::write_choke`): self-write markers BEFORE
//! touching disk so the watcher stays silent, vault cache + search index
//! updated directly, nothing emitted.

use std::path::PathBuf;

use basalt_plugin_host::VaultPort;

use crate::core::write_choke::{
    index_remove_on as index_remove, index_upsert_on as index_upsert,
    register_self_write_on as register_self_write, rollback_self_write_on as rollback_self_write,
};

use super::PluginPorts;

/// `VaultPort` over the real in-memory vault + on-disk notes. The host
/// resolves every path to vault-relative form, so join it onto the vault
/// root here — never write relative to the process working directory.
pub struct AppVaultPort {
    ports: PluginPorts,
}

impl AppVaultPort {
    pub fn new(ports: PluginPorts) -> Self {
        Self { ports }
    }

    fn abs(&self, rel: &str) -> PathBuf {
        self.ports.abs_in_vault(rel)
    }
}

impl VaultPort for AppVaultPort {
    fn read_note(&self, path: &str) -> std::result::Result<String, String> {
        std::fs::read_to_string(self.abs(path)).map_err(|e| format!("failed to read note: {e}"))
    }

    fn list_notes(&self, dir: Option<&str>) -> Vec<String> {
        let Ok(vault) = self.ports.vault.read() else {
            return Vec::new();
        };
        match dir {
            Some(d) if !d.is_empty() => vault.paths_under(&self.ports.abs_key(d)),
            _ => vault.note_paths(),
        }
    }

    fn path_exists(&self, path: &str) -> bool {
        self.abs(path).exists()
    }

    fn write_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        write_note_inner(&self.ports, path, content)
    }

    fn create_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        let abs = self.abs(path);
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
        let abs = self.abs(path);
        let key = self.ports.abs_key(path);
        register_self_write(&self.ports.self_writes, &abs);
        std::fs::remove_file(&abs).map_err(|e| format!("failed to delete note: {e}"))?;
        if let Ok(mut vault) = self.ports.vault.write() {
            vault.remove_note(&key);
        }
        index_remove(&self.ports.search, &key);
        Ok(())
    }

    fn rename_note(&self, from_path: &str, to_path: &str) -> std::result::Result<(), String> {
        let from = self.abs(from_path);
        let to = self.abs(to_path);
        let from_key = self.ports.abs_key(from_path);
        let to_key = self.ports.abs_key(to_path);
        register_self_write(&self.ports.self_writes, &from);
        register_self_write(&self.ports.self_writes, &to);
        std::fs::rename(&from, &to).map_err(|e| format!("failed to rename note: {e}"))?;
        let content = std::fs::read_to_string(&to)
            .map_err(|e| format!("failed to read renamed note: {e}"))?;
        if let Ok(mut vault) = self.ports.vault.write() {
            vault.remove_note(&from_key);
            vault.add_note(&to_key, &content);
        }
        index_remove(&self.ports.search, &from_key);
        index_upsert(&self.ports.search, &to_key, &content);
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
    let abs = ports.abs_in_vault(path);
    let key = ports.abs_key(path);
    register_self_write(&ports.self_writes, &abs);
    if let Err(e) = std::fs::write(&abs, content) {
        rollback_self_write(&ports.self_writes, &abs);
        return Err(format!("failed to write note: {e}"));
    }
    let meta = if let Ok(mut vault) = ports.vault.write() {
        vault.add_note(&key, content);
        vault.metadata(&key).cloned()
    } else {
        None
    };
    index_upsert(&ports.search, &key, content);
    if let Some(m) = meta {
        ports.sync_note_to_db(&key, &abs, &m);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::path::Path;
    use std::sync::{Arc, Mutex, RwLock};

    use super::*;
    use crate::core::plugins::PromptBridge;
    use basalt_vault::Vault;
    fn port(root: &Path) -> AppVaultPort {
        AppVaultPort::new(PluginPorts {
            vault: Arc::new(RwLock::new(Vault::new())),
            self_writes: Arc::new(Mutex::new(HashSet::new())),
            search: Arc::new(RwLock::new(None)),
            app_handle: Arc::new(RwLock::new(None)),
            vault_path: Arc::new(RwLock::new(Some(root.to_string_lossy().into_owned()))),
            vault_db: Arc::new(RwLock::new(None)),
            plugins: Arc::new(Mutex::new(None)),
            prompt_bridge: Arc::new(PromptBridge::default()),
        })
    }

    /// The vault cache and the search index are keyed by ABSOLUTE path
    /// (what `core::indexing` and every `commands/` writer intern). The
    /// guest-facing port receives vault-relative paths, so every cache
    /// touchpoint must join through `PluginPorts::abs_key` — a relative
    /// key silently misses every lookup the app performs.
    #[test]
    fn vault_port_interns_absolute_cache_keys() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let port = port(root);
        let abs_a = root.join("notes/a.md").to_string_lossy().into_owned();
        let abs_b = root.join("notes/b.md").to_string_lossy().into_owned();

        port.create_note("notes/a.md", "# a\n").unwrap();
        assert_eq!(port.list_notes(None), vec![abs_a.clone()]);
        assert_eq!(port.list_notes(Some("notes")), vec![abs_a.clone()]);
        // A relative directory filter must not match absolute keys, and
        // must not leak notes from other folders.
        assert!(port.list_notes(Some("other")).is_empty());

        port.rename_note("notes/a.md", "notes/b.md").unwrap();
        assert_eq!(port.list_notes(None), vec![abs_b.clone()]);
        assert_eq!(port.list_notes(Some("notes")), vec![abs_b.clone()]);

        port.delete_note("notes/b.md").unwrap();
        assert!(port.list_notes(None).is_empty());
    }
}
