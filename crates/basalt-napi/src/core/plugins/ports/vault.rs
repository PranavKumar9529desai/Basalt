//! `VaultPort` adapter.
//!
//! Implements the plugin host's `VaultPort` trait using the canonical write
//! lane (`core::write_lane`): per-path lock, self-write markers before disk,
//! atomic write, vault cache + search index + VaultDb updates, body-cache
//! refresh and one body-revision bump, plus recovery capture. Nothing emitted.

use std::path::PathBuf;
use std::sync::Arc;

use basalt_plugin_host::VaultPort;
use parking_lot::Mutex;

use crate::core::write_choke::{ExpectedRev, WriteState};
use crate::core::write_lane::{CommitRequest, DeleteRequest, IndexPolicy, RenameRequest};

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
        let (st, locks) = write_lane_for_paths(&self.ports, std::slice::from_ref(&abs));
        st.commit_delete(
            &locks[0],
            DeleteRequest::new(abs).recovery(crate::core::workspace::REASON_DELETED),
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
    }

    fn rename_note(&self, from_path: &str, to_path: &str) -> std::result::Result<(), String> {
        let from = self.abs(from_path);
        let to = self.abs(to_path);
        let (st, locks) = write_lane_for_paths(&self.ports, &[from.clone(), to.clone()]);
        st.commit_rename(
            &locks[0],
            &locks[1],
            RenameRequest::new(from, to).recovery(crate::commands::recovery::REASON_EDITED),
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
    }
}

/// The lane for one plugin write plus the per-path lock(s) it commits under.
///
/// In the app the port's handles belong to the process session, so the
/// canonical lane supplies the per-path locks, body cache and revision. A
/// detached harness port (tests build `PluginPorts` by hand) gets a
/// self-contained lane over the same handles instead, sharing one lock across
/// every path of the call.
fn write_lane_for_paths(
    ports: &PluginPorts,
    paths: &[PathBuf],
) -> (WriteState, Vec<Arc<Mutex<()>>>) {
    if let Ok(session) = crate::get_state().session() {
        if session.path == ports.vault_path {
            let locks = paths
                .iter()
                .map(|path| session.note_write_lock(path))
                .collect();
            return (WriteState::from_session(&session), locks);
        }
    }
    static DETACHED_LOCK: std::sync::LazyLock<Arc<Mutex<()>>> =
        std::sync::LazyLock::new(|| Arc::new(Mutex::new(())));
    let lock = Arc::clone(&DETACHED_LOCK);
    let locks = paths.iter().map(|_| Arc::clone(&lock)).collect();
    let st = WriteState {
        vault: Arc::clone(&ports.vault),
        search: Arc::clone(&ports.search),
        self_writes: Arc::clone(&ports.self_writes),
        vault_db: Arc::clone(&ports.vault_db),
        workspace_db: Arc::clone(&ports.workspace_db),
        body_cache: moka::sync::Cache::new(16), // CachedNote inferred from WriteState
        body_revision: Arc::new(std::sync::atomic::AtomicU64::new(0)),
        vault_path: ports.vault_path.clone(),
        canonical_vault_path: basalt_types::path_utils::canonicalize(&ports.vault_path)
            .unwrap_or_else(|_| ports.vault_path.clone()),
        session_token: basalt_types::GenerationSource::default().token(),
        session: std::sync::Weak::new(),
        notify_base_paths: None,
    };
    (st, locks)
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
    let (st, locks) = write_lane_for_paths(ports, std::slice::from_ref(&abs));
    let mut req = CommitRequest::new(abs, expected, false, IndexPolicy::Note)
        .recovery(crate::commands::recovery::REASON_EDITED)
        .noun("note");
    req.touch_timestamps = true;
    req.cache_body = true;
    st.commit(&locks[0], req, |_existing| Ok(content.to_string()))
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

    fn port_with_stores(root: &Path) -> AppVaultPort {
        let search =
            basalt_search::SearchState::open_fast(&root.join(".search-index"), root, vec![])
                .unwrap();
        let vault_db = basalt_vault::VaultDb::open_or_create(&root.join("vault.redb")).unwrap();
        let workspace_db =
            crate::core::workspace::open_workspace_db(&root.to_string_lossy()).unwrap();
        AppVaultPort::new(PluginPorts {
            vault: Arc::new(RwLock::new(Vault::new())),
            self_writes: Arc::new(Mutex::new(HashSet::new())),
            search: Arc::new(RwLock::new(Some(search))),
            vault_path: root.to_path_buf(),
            vault_db: Arc::new(RwLock::new(Some(vault_db))),
            workspace_db: Arc::new(RwLock::new(Some(workspace_db))),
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

    fn plugin_search_paths(port: &AppVaultPort, token: &str) -> Vec<String> {
        let guard = port.ports.search.read();
        let search = guard.as_ref().expect("search installed");
        search
            .search_content_with_options(token, 10, basalt_types::SearchOptions::default())
            .files
            .into_iter()
            .map(|file| file.path)
            .collect()
    }

    #[test]
    fn plugin_delete_and_rename_run_the_write_lane_tail() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let port = port_with_stores(root);
        let content = "---\ntags: [plugin]\n---\nuniquepluginlanetoken\n";

        port.create_note("notes/a.md", content).unwrap();
        assert!(root.join("notes/a.md").exists());
        assert!(port.ports.vault.read().metadata("notes/a.md").is_some());
        assert_eq!(
            plugin_search_paths(&port, "uniquepluginlanetoken"),
            vec!["notes/a.md".to_string()]
        );
        {
            let db_guard = port.ports.vault_db.read();
            let db = db_guard.as_ref().unwrap();
            assert!(db.get_note_metadata("notes/a.md").unwrap().is_some());
            assert!(db.get_all_stamps().unwrap().contains_key("notes/a.md"));
        }

        port.rename_note("notes/a.md", "notes/b.md").unwrap();
        assert!(!root.join("notes/a.md").exists());
        assert_eq!(
            std::fs::read_to_string(root.join("notes/b.md")).unwrap(),
            content
        );
        {
            let vault = port.ports.vault.read();
            assert!(vault.metadata("notes/a.md").is_none());
            let meta = vault.metadata("notes/b.md").expect("renamed note indexed");
            assert!(meta.tags().iter().any(|tag| tag == "plugin"));
        }
        assert_eq!(
            plugin_search_paths(&port, "uniquepluginlanetoken"),
            vec!["notes/b.md".to_string()]
        );
        {
            let db_guard = port.ports.vault_db.read();
            let db = db_guard.as_ref().unwrap();
            assert!(db.get_note_metadata("notes/a.md").unwrap().is_none());
            assert!(db.get_note_metadata("notes/b.md").unwrap().is_some());
            let stamps = db.get_all_stamps().unwrap();
            assert!(!stamps.contains_key("notes/a.md"));
            assert!(stamps.contains_key("notes/b.md"));
        }
        {
            let workspace = port.ports.workspace_db.read().as_ref().unwrap().clone();
            assert!(workspace
                .list_recovery_versions("notes/a.md")
                .unwrap()
                .is_empty());
            assert!(!workspace
                .list_recovery_versions("notes/b.md")
                .unwrap()
                .is_empty());
        }

        port.delete_note("notes/b.md").unwrap();
        assert!(!root.join("notes/b.md").exists());
        assert!(port.ports.vault.read().metadata("notes/b.md").is_none());
        assert!(plugin_search_paths(&port, "uniquepluginlanetoken").is_empty());
        {
            let db_guard = port.ports.vault_db.read();
            let db = db_guard.as_ref().unwrap();
            assert!(db.get_note_metadata("notes/b.md").unwrap().is_none());
            assert!(!db.get_all_stamps().unwrap().contains_key("notes/b.md"));
        }
        {
            let workspace = port.ports.workspace_db.read().as_ref().unwrap().clone();
            let versions = workspace.list_recovery_versions("notes/b.md").unwrap();
            assert!(versions
                .iter()
                .any(|version| version.reason == crate::core::workspace::REASON_DELETED));
        }
    }

    #[test]
    fn plugin_rename_collision_preserves_both_notes() {
        let dir = tempfile::tempdir().unwrap();
        let port = port(dir.path());
        port.create_note("notes/a.md", "# a\n").unwrap();
        port.create_note("notes/b.md", "# b\n").unwrap();

        let err = port.rename_note("notes/a.md", "notes/b.md").unwrap_err();
        assert!(err.contains("already exists"), "{err}");
        assert_eq!(
            std::fs::read_to_string(dir.path().join("notes/a.md")).unwrap(),
            "# a\n"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("notes/b.md")).unwrap(),
            "# b\n"
        );
        let mut notes = port.list_notes(None);
        notes.sort();
        assert_eq!(notes, vec!["notes/a.md", "notes/b.md"]);
    }

    #[test]
    fn plugin_rename_moves_non_note_asset_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let port = port_with_stores(root);
        let bytes = [0u8, 1, 2, 3, 255, 254];
        std::fs::write(root.join("raw.bin"), bytes).unwrap();

        port.rename_note("raw.bin", "nested/moved.bin").unwrap();
        assert!(!root.join("raw.bin").exists());
        assert_eq!(std::fs::read(root.join("nested/moved.bin")).unwrap(), bytes);
        assert!(port
            .ports
            .vault
            .read()
            .metadata("nested/moved.bin")
            .is_none());
    }
}
