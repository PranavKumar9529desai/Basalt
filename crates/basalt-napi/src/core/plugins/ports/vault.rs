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

/// Take a recovery version for a plugin write, like an app save does.
fn capture_version(ports: &PluginPorts, path: &str, content: &str) {
    let Some(db) = ports.workspace_db.read().clone() else {
        return;
    };
    if let Err(error) = db.capture_version(
        path,
        content,
        crate::commands::recovery::REASON_EDITED,
        crate::commands::recovery::now_ms(),
        false,
    ) {
        eprintln!("[recovery] failed to capture {path}: {error}");
    }
}

/// Keep the removed note's content so a plugin delete is recoverable.
fn record_deleted(ports: &PluginPorts, path: &str, content: &str) {
    let Some(db) = ports.workspace_db.read().clone() else {
        return;
    };
    if let Err(error) = db.record_deleted_files(&[(path.to_string(), content.to_string())]) {
        eprintln!("[recovery] failed to record delete of {path}: {error}");
    }
}

impl VaultPort for AppVaultPort {
    fn read_note(&self, path: &str) -> std::result::Result<String, String> {
        std::fs::read_to_string(self.abs(path)).map_err(|e| format!("failed to read note: {e}"))
    }

    fn list_notes(&self, dir: Option<&str>) -> Vec<String> {
        let vault = self.ports.vault.read();
        match dir {
            Some(d) if !d.is_empty() => vault.paths_under(d),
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
        let content = std::fs::read_to_string(&abs).ok();
        register_self_write(&self.ports.self_writes, &abs);
        std::fs::remove_file(&abs).map_err(|e| format!("failed to delete note: {e}"))?;
        self.ports.vault.write().remove_note(path);
        index_remove(&self.ports.search, path);
        if let Some(content) = content {
            record_deleted(&self.ports, path, &content);
        }
        Ok(())
    }

    fn rename_note(&self, from_path: &str, to_path: &str) -> std::result::Result<(), String> {
        let from = self.abs(from_path);
        let to = self.abs(to_path);
        register_self_write(&self.ports.self_writes, &from);
        register_self_write(&self.ports.self_writes, &to);
        std::fs::rename(&from, &to).map_err(|e| format!("failed to rename note: {e}"))?;
        let content = std::fs::read_to_string(&to)
            .map_err(|e| format!("failed to read renamed note: {e}"))?;
        let mut vault = self.ports.vault.write();
        vault.remove_note(from_path);
        vault.add_note(to_path, &content);
        drop(vault);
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
    let abs = ports.abs_in_vault(path);
    register_self_write(&ports.self_writes, &abs);
    if let Err(e) = crate::commands::common::atomic_write_file(&abs, content) {
        rollback_self_write(&ports.self_writes, &abs);
        return Err(format!("failed to write note: {e}"));
    }
    let meta = {
        let mut vault = ports.vault.write();
        vault.add_note(path, content);
        vault.metadata(path).cloned()
    };
    match &meta {
        Some(m) => crate::core::write_choke::index_upsert_with_tags_on(
            &ports.search,
            path,
            content,
            &m.tags.join(" "),
        ),
        None => index_upsert(&ports.search, path, content),
    }
    if let Some(m) = meta {
        ports.sync_note_to_db(path, &abs, &m);
    }
    capture_version(ports, path, content);
    Ok(())
}

#[cfg(test)]
mod tests {
    use parking_lot::{Mutex, RwLock};
    use std::collections::HashSet;
    use std::path::Path;
    use std::sync::Arc;

    use super::*;
    use crate::core::plugins::PromptBridge;
    use basalt_vault::Vault;
    fn port(root: &Path) -> AppVaultPort {
        AppVaultPort::new(PluginPorts {
            vault: Arc::new(RwLock::new(Vault::new())),
            self_writes: Arc::new(Mutex::new(HashSet::new())),
            search: Arc::new(RwLock::new(None)),
            vault_path: root.to_path_buf(),
            vault_db: Arc::new(RwLock::new(None)),
            workspace_db: Arc::new(RwLock::new(None)),
            plugins: Arc::new(Mutex::new(None)),
            prompt_bridge: Arc::new(PromptBridge::default()),
        })
    }

    /// Plugin cache, search index, and list output use vault-relative keys.
    #[test]
    fn vault_port_uses_relative_keys_and_list_paths() {
        let dir = tempfile::tempdir().unwrap();
        let port = port(dir.path());

        port.create_note("notes/a.md", "# a\n").unwrap();
        assert_eq!(port.list_notes(None), vec!["notes/a.md"]);
        assert_eq!(port.list_notes(Some("notes")), vec!["notes/a.md"]);
        assert!(port.list_notes(Some("other")).is_empty());

        port.rename_note("notes/a.md", "notes/b.md").unwrap();
        assert_eq!(port.list_notes(None), vec!["notes/b.md"]);
        assert_eq!(port.list_notes(Some("notes")), vec!["notes/b.md"]);

        port.delete_note("notes/b.md").unwrap();
        assert!(port.list_notes(None).is_empty());
    }
}
