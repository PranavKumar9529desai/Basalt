//! `VaultPort` adapter.
//!
//! Implements the plugin host's `VaultPort` trait using the canonical write
//! lane (`core::write_lane`): per-path lock, self-write markers before disk,
//! atomic write, vault cache + search index + VaultDb updates, body-cache
//! refresh and one body-revision bump, plus recovery capture. Nothing emitted.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use basalt_plugin_host::VaultPort;
use parking_lot::Mutex;

use crate::core::write_choke::{
    index_remove_on as index_remove, index_upsert_on as index_upsert,
    register_self_write_on as register_self_write, ExpectedRev, WriteState,
};
use crate::core::write_lane::{CommitRequest, IndexPolicy};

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
        write_note_inner(&self.ports, path, content, ExpectedRev::Blind)
    }

    fn create_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        let abs = self.abs(path);
        if abs.exists() {
            return Err(format!("note already exists: {path}"));
        }
        write_note_inner(&self.ports, path, content, ExpectedRev::Absent)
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

/// The lane for one plugin write plus the per-path lock it commits under.
///
/// In the app the port's handles belong to the process session, so the
/// canonical lane supplies the per-path lock, body cache and revision. A
/// detached harness port (tests build `PluginPorts` by hand) gets a
/// self-contained lane over the same handles instead.
fn write_lane_for(ports: &PluginPorts, abs: &Path) -> (WriteState, Arc<Mutex<()>>) {
    if let Ok(session) = crate::get_state().session() {
        if session.path == ports.vault_path {
            let lock = session.note_write_lock(abs);
            return (WriteState::from_session(&session), lock);
        }
    }
    static DETACHED_LOCK: std::sync::LazyLock<Arc<Mutex<()>>> =
        std::sync::LazyLock::new(|| Arc::new(Mutex::new(())));
    let st = WriteState {
        vault: Arc::clone(&ports.vault),
        search: Arc::clone(&ports.search),
        self_writes: Arc::clone(&ports.self_writes),
        vault_db: Arc::clone(&ports.vault_db),
        workspace_db: Arc::clone(&ports.workspace_db),
        body_cache: moka::sync::Cache::new(16),
        body_revision: Arc::new(std::sync::atomic::AtomicU64::new(0)),
        vault_path: ports.vault_path.clone(),
        session_token: basalt_types::GenerationSource::default().token(),
        session: std::sync::Weak::new(),
        notify_base_paths: Arc::new(|_: &[String]| {}),
    };
    (st, Arc::clone(&DETACHED_LOCK))
}

/// Commit a plugin note write through the write lane, capturing a recovery
/// version in the same commit like an app save.
fn write_note_inner(
    ports: &PluginPorts,
    path: &str,
    content: &str,
    expected: ExpectedRev,
) -> std::result::Result<(), String> {
    let abs = ports.abs_in_vault(path);
    let (st, lock) = write_lane_for(ports, &abs);
    let mut req = CommitRequest::new(abs, expected, false, IndexPolicy::Note)
        .recovery(crate::commands::recovery::REASON_EDITED)
        .noun("note");
    req.touch_timestamps = true;
    req.cache_body = true;
    st.commit(&lock, req, |_existing| Ok(content.to_string()))
        .map(|_| ())
        .map_err(|error| error.to_string())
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
