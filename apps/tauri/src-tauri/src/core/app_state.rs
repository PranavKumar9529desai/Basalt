use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, RwLock};

use basalt_search::SearchState;
use basalt_vault::{watcher::VaultWatcher, Vault};

#[derive(Default)]
pub struct FolderSuggestionCache {
    root: Option<PathBuf>,
    folders: Vec<(String, String)>,
}

impl FolderSuggestionCache {
    /// Folder suggestions for `root`. The cache is a projection of the vault's
    /// folder set: pre-filled at boot / vault switch from a tree the publish
    /// path already built ([`Self::prewarm_from_tree`]) and refreshed from the
    /// watcher lane when the tree changes ([`Self::refresh`]). A disk walk
    /// remains only as the first-fill fallback if neither has run.
    ///
    /// ponytail: no time-based staleness — the old 2 s re-scan put a 340–450 ms
    /// 25k walk on the autocomplete keystroke path. Ceiling: a folder created
    /// by a process that suppresses inotify stays absent until the next boot.
    pub fn get_or_fill(&mut self, root: &std::path::Path) -> &[(String, String)] {
        if self.root.as_deref() != Some(root) {
            self.folders = basalt_vault::fast_scan_flat_tree(root)
                .into_iter()
                .filter(|node| node.kind == basalt_vault::NodeKind::Folder)
                .map(|node| (node.rel_path, node.path))
                .collect();
            self.root = Some(root.to_path_buf());
        }
        &self.folders
    }

    /// Pre-fill from a flat tree already in hand (boot / vault switch) — the
    /// same on-disk fidelity (empty folders included) with no second walk.
    pub fn prewarm_from_tree(
        &mut self,
        root: &std::path::Path,
        tree: &[basalt_vault::FlatTreeNode],
    ) {
        if self.root.as_deref() != Some(root) {
            self.folders = tree
                .iter()
                .filter(|node| node.kind == basalt_vault::NodeKind::Folder)
                .map(|node| (node.rel_path.clone(), node.path.clone()))
                .collect();
            self.root = Some(root.to_path_buf());
        }
    }

    /// Re-derive from disk. Watcher-lane only — never on a command thread.
    pub fn refresh(&mut self, root: &std::path::Path) {
        self.root = None;
        self.get_or_fill(root);
    }
}

/// Pre-fill the folder-suggestion cache from a tree already in hand (the boot /
/// vault-switch publish paths build one anyway).
pub fn prewarm_folder_suggestions(
    state: &AppState,
    vault_path: &str,
    tree: &[basalt_vault::FlatTreeNode],
) {
    if let Ok(mut cache) = state.folder_suggestions.write() {
        cache.prewarm_from_tree(std::path::Path::new(vault_path), tree);
    }
}

/// Refresh the folder-suggestion cache from disk. Background lanes only.
pub fn refresh_folder_suggestions(state: &AppState, vault_path: &str) {
    if let Ok(mut cache) = state.folder_suggestions.write() {
        cache.refresh(std::path::Path::new(vault_path));
    }
}

/// Pre-encoded binary flat tree published by the preboot/cache-loader for
/// instant post-mount hydration (ADR-038 Tier 1): `(vault_path, bytes)`.
/// One-shot: the first `get_vault_tree` for this vault consumes the bytes.
pub type CachedTree = (String, Vec<u8>);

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
    /// Booted plugin host + the vault path it was booted for (ADR-046). `None`
    /// until the first `ensure_booted` for the current vault completes. The
    /// host is `Send` (asserted in the crate) so it can sit behind this mutex
    /// across the Tauri command threads.
    pub plugins: Arc<Mutex<Option<(String, basalt_plugin_host::PluginHost)>>>,
    /// Tauri app handle for emitting events from background tasks or ports.
    pub app_handle: Arc<RwLock<Option<tauri::AppHandle>>>,
    /// In-flight `ui::prompt` requests: parked by the prompt port when a guest
    /// blocks, completed by the `plugin_ui_prompt_result` command (webview).
    pub plugin_prompts: Arc<crate::core::plugins::PromptBridge>,
    pub folder_suggestions: RwLock<FolderSuggestionCache>,
    /// Pre-encoded binary flat tree from preboot/boot for instant post-mount hydration without redundant disk walks.
    pub cached_tree: Arc<Mutex<Option<CachedTree>>>,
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
            folder_suggestions: RwLock::new(FolderSuggestionCache::default()),
            cached_tree: Arc::new(Mutex::new(None)),
        }
    }
}

