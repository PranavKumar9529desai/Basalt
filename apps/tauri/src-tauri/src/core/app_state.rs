use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use basalt_search::SearchState;
use basalt_vault::{watcher::VaultWatcher, Vault};
use serde::Serialize;
use tauri::Emitter;

use crate::commands::boot::BootResult;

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

    /// Force-refresh from a tree already in hand (watcher lane): overwrites
    /// even when the root is unchanged, unlike `prewarm_from_tree`.
    pub fn refresh_from_tree(
        &mut self,
        root: &std::path::Path,
        tree: &[basalt_vault::FlatTreeNode],
    ) {
        self.folders = tree
            .iter()
            .filter(|node| node.kind == basalt_vault::NodeKind::Folder)
            .map(|node| (node.rel_path.clone(), node.path.clone()))
            .collect();
        self.root = Some(root.to_path_buf());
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

/// Republish the tree cache and folder suggestions from the in-memory index
/// after a tree-changing watcher batch (ADR-054 invariant 5). The tree bytes
/// are a cache, not a one-shot handoff — a republished cache means every
/// post-hydrate `get_vault_tree` serves bytes instead of re-deriving ~25k rows.
/// Watcher lane only — never on a command thread.
pub fn republish_tree_cache(state: &AppState, vault_path: &str) {
    let generation = state.indexing_generation.load(Ordering::SeqCst);
    // Build under the read guard, drop it before any lock or walk below: a
    // 25k walk while holding `vault.read()` would block every vault writer
    // (fused-index batches, saves) for its whole duration.
    let tree = {
        let guard = state.vault.read().ok();
        match guard {
            Some(vault) if vault.note_count() > 0 => Some(basalt_vault::build_flat_tree(
                &vault,
                std::path::Path::new(vault_path),
            )),
            _ => None,
        }
    };
    let Some(tree) = tree else {
        // Index still empty (cold indexing in flight): the disk walk stays
        // the only folder-suggestion source; the bytes arrive when the loader
        // lane publishes.
        refresh_folder_suggestions(state, vault_path);
        return;
    };
    state.publish_tree_bytes(
        generation,
        vault_path,
        basalt_vault::encode_flat_tree_binary(vault_path, &tree),
    );
    if let Ok(mut cache) = state.folder_suggestions.write() {
        cache.refresh_from_tree(std::path::Path::new(vault_path), &tree);
    }
}

/// Generation-keyed pre-encoded binary flat tree published by the boot / cache-loader / watcher lanes
/// for instant sidebar hydration (ADR-038 Tier 1, ADR-054): `(generation, vault_path, bytes)`.
/// A cache, not a one-shot handoff: served for as long as its generation is current.
pub type CachedTree = (u64, String, Vec<u8>);

/// Boot readiness (ADR-054): one generation-stamped state replacing the
/// `PREBOOT` slot, the one-shot `cached_tree`, the `vault://cache-ready`
/// event, the `tree_published` flag and the 2 s fallback timer. Commands
/// READ it; only the lane that owns the boot writes it, so a missed event is
/// not a reachable condition — the state is re-readable whenever a reader
/// arrives.
pub enum BootStage {
    /// A pipeline is running for this generation.
    Booting { generation: u64 },
    /// The `BootResult` is served and the tree bytes for this generation are
    /// published (or the tree for this generation is current).
    Ready {
        generation: u64,
        boot: Arc<BootResult>,
    },
    /// No vault, or the last pipeline was superseded/failed. Never carries
    /// another generation's data.
    Empty,
}

/// Payload of the single readiness event (`vault::stage`, ADR-054 invariant
/// 3): the stage and its generation. A wake-up, not a source of truth — a
/// listener that mounts after the transition re-reads the state instead.
#[derive(Serialize, Clone)]
pub struct BootStageEvent {
    pub generation: u64,
    pub stage: &'static str,
}

/// The one stage value that wakes the UI: the tree bytes for `generation` are
/// published, so `get_vault_tree` serves them.
pub const STAGE_READY: &str = "ready";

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
    /// Pre-encoded binary flat tree from the boot/cache-loader/watcher lanes,
    /// keyed by generation (ADR-054).
    pub cached_tree: Arc<Mutex<Option<CachedTree>>>,
    /// Boot readiness (ADR-054). Transitioned only by the lane that owns the
    /// boot; read by every command. `Empty` is also the initial state.
    pub boot_stage: Arc<RwLock<BootStage>>,
    /// Persistent, connection-cached VaultDb handle (ADR-038). Avoids re-opening
    /// redb from disk on every autosave.
    pub vault_db: Arc<RwLock<Option<basalt_vault::VaultDb>>>,
    /// Persistent workspace database handle for the active vault (ADR-056).
    /// This is deliberately separate from the disposable VaultDb index cache.
    pub workspace_db: Arc<RwLock<Option<crate::workspace::WorkspaceDb>>>,
}

impl AppState {
    /// Open and retain the workspace database for `vault_path`. The caller
    /// owns the vault switch ordering and should clear this handle first when
    /// switching away from a vault.
    pub fn install_workspace_db(&self, vault_path: &str) -> Result<(), String> {
        let db =
            crate::workspace::open_workspace_db(vault_path).map_err(|error| error.to_string())?;
        let mut guard = self
            .workspace_db
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = Some(db);
        Ok(())
    }

    pub fn current_workspace_db(&self) -> Option<crate::workspace::WorkspaceDb> {
        self.workspace_db
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn clear_workspace_db(&self) {
        let mut guard = self
            .workspace_db
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = None;
    }
    pub fn sync_note_to_db(
        &self,
        path_str: &str,
        abs: &std::path::Path,
        meta: &basalt_types::FileMetadata,
    ) {
        crate::core::write_choke::WriteState::from_state(self).sync_note_to_db(path_str, abs, meta);
    }

    pub fn remove_note_from_db(&self, path_str: &str) {
        crate::core::write_choke::WriteState::from_state(self).remove_note_from_db(path_str);
    }
}

impl AppState {
    /// Claim the boot stage for `generation` (ADR-054): a `set_vault` /
    /// `reindex_vault` bump while the lane runs supersedes it. Returns false
    /// when a newer lane already claimed the stage — the loser's
    /// `perform_boot` generation guards make it bail without touching state.
    pub fn claim_booting(&self, generation: u64) -> bool {
        let mut stage = self
            .boot_stage
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let superseded = matches!(
            &*stage,
            BootStage::Booting { generation: g } | BootStage::Ready { generation: g, .. } if *g > generation
        );
        if superseded {
            return false;
        }
        *stage = BootStage::Booting { generation };
        true
    }

    /// Publish `Ready { generation, boot }`. Guarded on the live generation —
    /// a lane superseded mid-pipeline never writes, and a repeat publication
    /// for the same generation is a no-op (first writer wins). Emits
    /// `vault::stage` exactly once per transition through the recorded app
    /// handle, so the event can never precede the state it announces.
    pub fn publish_ready(&self, generation: u64, boot: Arc<BootResult>) -> bool {
        if self.indexing_generation.load(Ordering::SeqCst) != generation {
            return false;
        }
        let mut stage = self
            .boot_stage
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let superseded = matches!(
            &*stage,
            BootStage::Booting { generation: g } | BootStage::Ready { generation: g, .. } if *g > generation
        );
        if superseded {
            return false;
        }
        if matches!(&*stage, BootStage::Ready { generation: g, .. } if *g == generation) {
            return false;
        }
        *stage = BootStage::Ready {
            generation,
            boot: Arc::clone(&boot),
        };
        drop(stage);
        if let Ok(guard) = self.app_handle.read() {
            if let Some(app) = guard.as_ref() {
                let _ = app.emit(
                    "vault::stage",
                    BootStageEvent {
                        generation,
                        stage: STAGE_READY,
                    },
                );
            }
        }
        true
    }

    /// The lane failed: drop its claim back to `Empty` so a waiting `boot`
    /// invoke falls through to inline compute instead of waiting out the cap.
    pub fn fail_boot_stage(&self, generation: u64) {
        let mut stage = self
            .boot_stage
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if matches!(&*stage, BootStage::Booting { generation: g } if *g == generation) {
            *stage = BootStage::Empty;
        }
    }

    /// The `BootResult` carried by `Ready` for a generation at least
    /// `min_generation` — a stale generation is structurally not served.
    pub fn ready_boot(&self, min_generation: u64) -> Option<Arc<BootResult>> {
        let stage = self
            .boot_stage
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match &*stage {
            BootStage::Ready { generation, boot } if *generation >= min_generation => {
                Some(Arc::clone(boot))
            }
            _ => None,
        }
    }

    /// The generation a boot pipeline is currently running for, if any.
    pub fn booting_generation(&self) -> Option<u64> {
        let stage = self
            .boot_stage
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match &*stage {
            BootStage::Booting { generation } => Some(*generation),
            _ => None,
        }
    }

    /// Publish generation-keyed tree bytes (ADR-054 invariant 5). Skipped
    /// when the generation moved — a superseded vault's bytes must never be
    /// served as the current generation's cache.
    pub fn publish_tree_bytes(&self, generation: u64, vault_path: &str, bytes: Vec<u8>) {
        if self.indexing_generation.load(Ordering::SeqCst) != generation {
            return;
        }
        if let Ok(mut guard) = self.cached_tree.lock() {
            *guard = Some((generation, vault_path.to_string(), bytes));
        }
    }

    /// Clone of the cached tree bytes for `vault_path` when they belong to
    /// the current generation. Served repeatedly — the bytes are a cache,
    /// not a one-shot handoff.
    pub fn cached_tree_bytes(&self, vault_path: &str) -> Option<Vec<u8>> {
        let current = self.indexing_generation.load(Ordering::SeqCst);
        let guard = self.cached_tree.lock().ok()?;
        match &*guard {
            Some((generation, path, bytes)) if *generation == current && path == vault_path => {
                Some(bytes.clone())
            }
            _ => None,
        }
    }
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
            boot_stage: Arc::new(RwLock::new(BootStage::Empty)),
            vault_db: Arc::new(RwLock::new(None)),
            workspace_db: Arc::new(RwLock::new(None)),
        }
    }
}
