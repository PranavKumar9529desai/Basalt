use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, RwLock};

use basalt_search::SearchState;
use basalt_vault::{watcher::VaultWatcher, Vault};

/// Global application state shared across Tauri COMMANDS.
pub struct AppState {
    pub vault: Arc<RwLock<Vault>>,
    pub vault_path: Arc<RwLock<Option<String>>>,
    pub watcher: RwLock<Option<VaultWatcher>>,
    /// `None` until the vault is loaded and the search index is ready.
    pub search: Arc<RwLock<Option<SearchState>>>,
    /// Paths the app itself is about to write (registered by `save_file`
    /// BEFORE the write). The watcher consumes the marker and skips the
    /// event — app-initiated writes must not surface as external changes
    /// or trigger search reindexes. Deterministic consume-on-match, not
    /// time-based. Future listeners (graph, plugins) get the same
    /// guarantee: `vault://file-changed` means "someone else wrote this".
    pub self_writes: Arc<Mutex<HashSet<PathBuf>>>,
    /// Generation counter for background search indexing tasks.
    /// Used to cancel obsolete indexing loops when switching vaults.
    pub indexing_generation: Arc<AtomicU64>,
    /// Booted plugin host + the vault path it was booted for (ADR-054). `None`
    /// until the first `ensure_booted` for the current vault completes. The
    /// host is `Send` (asserted in the crate) so it can sit behind this mutex
    /// across the Tauri command threads.
    pub plugins: Arc<Mutex<Option<(String, basalt_plugin_host::PluginHost)>>>,
    /// Tauri app handle for emitting events from background tasks or ports.
    pub app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
    /// In-flight `ui::prompt` requests: parked by the prompt port when a guest
    /// blocks, completed by the `plugin_ui_prompt_result` command (webview).
    pub plugin_prompts: Arc<crate::core::plugins::PromptBridge>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            vault: Arc::new(RwLock::new(Vault::new())),
            vault_path: Arc::new(RwLock::new(None)),
            watcher: RwLock::new(None),
            search: Arc::new(RwLock::new(None)),
            self_writes: Arc::new(Mutex::new(HashSet::new())),
            indexing_generation: Arc::new(AtomicU64::new(0)),
            plugins: Arc::new(Mutex::new(None)),
            app_handle: Arc::new(RwLock::new(None)),
            plugin_prompts: Arc::new(crate::core::plugins::PromptBridge::default()),
        }
    }
}
