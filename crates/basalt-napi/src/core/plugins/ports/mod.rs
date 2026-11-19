//! Real WASM-plugin port adapters (ADR-046) — one file per port seam.
//!
//! Each submodule adapts one WIT-facing trait (`VaultPort`, `StoragePort`,
//! [`RegistryAdapter`], …) to the real app. [`PluginPorts`] is the shared
//! handle drive they all read from, cloned cheaply off `AppState`.

mod editor;
mod events;
mod metadata;
mod net;
mod prompt;
mod registry;
mod search;
mod storage;
mod vault;

pub use editor::AppEditorPort;
pub use events::AppEventsPort;
pub use metadata::AppMetadataPort;
pub use net::AppNetPort;
pub use prompt::AppPromptPort;
pub use registry::AppRegistryAdapter;
pub use search::AppSearchPort;
pub use storage::AppStoragePort;
pub use vault::AppVaultPort;

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;

use basalt_search::SearchState;
use basalt_vault::Vault;
use parking_lot::{Mutex, RwLock};

/// The app-layer handles the ports drive, cloned cheaply off `AppState`
/// (every field is an `Arc`). Boots run on spawned threads that cannot borrow
/// app state, so the handles are captured up front.
#[derive(Clone)]
pub struct PluginPorts {
    pub vault: Arc<RwLock<Vault>>,
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub search: Arc<RwLock<Option<SearchState>>>,
    pub app_handle: Arc<RwLock<Option<crate::host::AppHandle>>>,
    pub vault_path: PathBuf,
    pub vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    /// Recovery timeline store, so plugin writes take versions like app writes.
    pub workspace_db: Arc<RwLock<Option<crate::workspace::WorkspaceDb>>>,
    pub plugins: super::HostSlot,
    /// In-flight `ui::prompt` requests (shared with the webview reply command).
    pub prompt_bridge: Arc<super::PromptBridge>,
}

impl PluginPorts {
    /// Join a vault-relative plugin path to the vault root for filesystem operations.
    pub(crate) fn abs_in_vault(&self, rel: &str) -> PathBuf {
        self.vault_path.join(rel)
    }

    pub fn from_state(state: &crate::app_state::AppState) -> Self {
        let (vault, self_writes, search, vault_path, vault_db) =
            if let Ok(session) = state.session() {
                (
                    Arc::clone(&session.vault),
                    Arc::clone(&session.self_writes),
                    Arc::clone(&session.search),
                    session.path.clone(),
                    Arc::clone(&session.vault_db),
                )
            } else {
                (
                    Arc::new(RwLock::new(Vault::new())),
                    Arc::new(Mutex::new(HashSet::new())),
                    Arc::new(RwLock::new(None)),
                    PathBuf::new(),
                    Arc::new(RwLock::new(None)),
                )
            };
        Self {
            vault,
            self_writes,
            search,
            app_handle: state.app_handle.clone(),
            vault_path,
            vault_db,
            workspace_db: state
                .session()
                .map(|session| Arc::clone(&session.workspace_db))
                .unwrap_or_else(|_| Arc::new(RwLock::new(None))),
            plugins: state.plugins.clone(),
            prompt_bridge: state.plugin_prompts.clone(),
        }
    }

    pub(crate) fn sync_note_to_db(
        &self,
        path_str: &str,
        abs: &std::path::Path,
        meta: &basalt_types::FileMetadata,
    ) {
        let vault = self.vault.read();
        crate::core::write_choke::sync_note_to_vault_db(
            &self.vault_db,
            &self.app_handle,
            &self.vault_path,
            path_str,
            abs,
            meta,
            vault.frontmatter_pool(),
        );
    }
    /// Run `f` with the app handle if a window is available; `None` otherwise.
    /// Guards are dropped before `f` returns, so no lock is held across work.
    pub fn with_handle<T>(&self, f: impl FnOnce(&crate::host::AppHandle) -> T) -> Option<T> {
        self.app_handle.read().as_ref().map(f)
    }
}
