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
use std::sync::{Arc, Mutex, RwLock};

use basalt_search::SearchState;
use basalt_vault::Vault;

/// The app-layer handles the ports drive, cloned cheaply off `AppState`
/// (every field is an `Arc`). Boots run on spawned threads that cannot borrow
/// app state, so the handles are captured up front.
#[derive(Clone)]
pub struct PluginPorts {
    pub vault: Arc<RwLock<Vault>>,
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    pub search: Arc<RwLock<Option<SearchState>>>,
    pub app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
    pub vault_path: Arc<RwLock<Option<String>>>,
    pub vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    pub plugins: super::HostSlot,
    /// In-flight `ui::prompt` requests (shared with the webview reply command).
    pub prompt_bridge: Arc<super::PromptBridge>,
}

impl PluginPorts {
    /// Absolute path for a vault-relative guest path.
    ///
    /// The host resolves every guest path to vault-relative form
    /// (`host_functions.rs::resolve_vault_path`), but the vault cache and the
    /// search index are both keyed by ABSOLUTE path — that is what
    /// `core::indexing` and every `commands/` writer intern. Any port that
    /// touches the vault cache or the index must join through here; using the
    /// raw relative string silently misses every lookup.
    pub(crate) fn abs_in_vault(&self, rel: &str) -> PathBuf {
        let root = self
            .vault_path
            .read()
            .ok()
            .and_then(|g| g.clone())
            .unwrap_or_default();
        PathBuf::from(&root).join(rel)
    }

    /// [`Self::abs_in_vault`] as a `String` — the key form the vault cache and
    /// the search index actually store.
    pub(crate) fn abs_key(&self, rel: &str) -> String {
        self.abs_in_vault(rel).to_string_lossy().into_owned()
    }

    pub fn from_state(state: &crate::app_state::AppState) -> Self {
        Self {
            vault: state.vault.clone(),
            self_writes: state.self_writes.clone(),
            search: state.search.clone(),
            app_handle: state.app_handle.clone(),
            vault_path: state.vault_path.clone(),
            vault_db: state.vault_db.clone(),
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
        crate::core::write_choke::sync_note_to_vault_db(
            &self.vault_db,
            &self.app_handle,
            &self.vault_path,
            path_str,
            abs,
            meta,
        );
    }

    /// Run `f` with the app handle if a window is available; `None` otherwise.
    /// Guards are dropped before `f` returns, so no lock is held across work.
    pub fn with_handle<T>(&self, f: impl FnOnce(&tauri::AppHandle) -> T) -> Option<T> {
        self.app_handle.read().ok()?.as_ref().map(f)
    }
}
