use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use parking_lot::{Condvar, Mutex, RwLock};
use serde::Serialize;

use crate::commands::boot::BootResult;
use crate::core::session::{CancelSeq, VaultSession};
use crate::error::AppError;

/// Pre-fill the folder-suggestion cache from a tree already in hand (the boot /
/// vault-switch publish paths build one anyway).
/// Refresh the folder-suggestion cache from disk. Background lanes only.
/// Republish the tree cache and folder suggestions from the in-memory index
/// after a tree-changing watcher batch (ADR-038 invariant 5). The tree bytes
/// are a cache, not a one-shot handoff — a republished cache means every
/// post-hydrate `get_vault_tree` serves bytes instead of re-deriving ~25k rows.
/// Watcher lane only — never on a command thread.
pub fn republish_tree_cache(state: &AppState, vault_path: &str) {
    let session = match state.session() {
        Ok(s) => s,
        Err(_) => return,
    };
    let sort_order = state.effective_file_sort_order();
    let tree = {
        let vault = session.vault.read();
        if vault.note_count() > 0 {
            Some((
                basalt_vault::build_flat_tree_warm_sorted(
                    &vault,
                    std::path::Path::new(vault_path),
                    sort_order,
                ),
                vault.graph_revision(),
            ))
        } else {
            None
        }
    };
    let Some((tree, graph_revision)) = tree else {
        return;
    };
    state.publish_tree_bytes(
        &session.token,
        vault_path,
        basalt_vault::encode_flat_tree_binary(&tree),
        graph_revision,
        sort_order,
        true,
    );
}

/// Generation-keyed pre-encoded binary flat tree and the vault graph revision
/// and sort order from which its file/folder inventory was derived.
pub type CachedTree = basalt_types::GenerationKeyed<(
    String,
    std::sync::Arc<[u8]>,
    basalt_vault::VaultGraphRevision,
    basalt_types::FileSortOrder,
)>;

/// Boot readiness (ADR-038): one generation-stamped state replacing the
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

/// Payload of the single readiness event (`vault::stage`, ADR-038 invariant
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

/// Rust-owned session identity: one core instance id per Core process and a
/// vault epoch that increments on every session install/clear (ADR-0153).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEpoch {
    pub core_instance_id: u32,
    pub vault_epoch: u32,
}

/// Process-wide nonzero core instance id, minted once per Core process.
fn process_core_instance_id() -> u32 {
    static CORE_INSTANCE_ID: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    *CORE_INSTANCE_ID.get_or_init(|| {
        let pid = u64::from(std::process::id());
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        let mixed = (pid.wrapping_mul(0x9E37_79B9_7F4A_7C15)) ^ nanos;
        let id = (mixed ^ (mixed >> 32)) as u32;
        if id == 0 {
            1
        } else {
            id
        }
    })
}

/// Runtime plugin leaf extensions synced from the renderer (ADR-0129)
/// via the `set_plugin_leaf_extensions` endpoint. Empty until a plugin
/// leaf view registers.
/// Replacing the set bumps `revision` only when the set actually changes,
/// so a re-sync of the same extensions does not invalidate caches.
#[derive(Debug, Default)]
pub struct PluginExtensionState {
    extensions: Vec<String>,
    revision: u64,
}

impl PluginExtensionState {
    #[must_use]
    pub fn extensions(&self) -> &[String] {
        &self.extensions
    }

    #[must_use]
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Normalize (trim, drop a leading dot, lowercase, dedup, sort) and
    /// replace the set; returns the revision to key caches on.
    pub fn replace(&mut self, extensions: Vec<String>) -> u64 {
        let mut normalized: Vec<String> = extensions
            .into_iter()
            .map(|ext| ext.trim().trim_start_matches('.').to_lowercase())
            .filter(|ext| !ext.is_empty())
            .collect();
        normalized.sort();
        normalized.dedup();
        if normalized != self.extensions {
            self.extensions = normalized;
            self.revision = self.revision.wrapping_add(1);
        }
        self.revision
    }
}

/// Cache key for the unified suggester (ADR-0129): the vault, its composite
/// note+asset content revision, and the plugin-extension revision.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SuggestCacheKey {
    pub vault_root: PathBuf,
    pub content_revision: basalt_vault::VaultContentRevision,
    pub plugin_revision: u64,
}

/// Global application state shared across host COMMANDS.
pub struct AppState {
    /// Active vault session managed via Atomic Pointer Swap (RCU / ADR-038).
    pub session: RwLock<Option<Arc<VaultSession>>>,
    /// Authority owning the atomic generation counter (ADR-038).
    pub generation_source: basalt_types::GenerationSource,
    /// Rust-owned `(coreInstanceId, vaultEpoch)` pair stamped on framed
    /// responses/events and enforced at request ingress (ADR-0153).
    session_epoch: RwLock<SessionEpoch>,
    /// Booted plugin host + the vault path it was booted for (ADR-046).
    pub plugins: Arc<Mutex<Option<(String, basalt_plugin_host::PluginHost)>>>,
    /// Lock-free gate for watcher/plugin event dispatch: false on zero-plugin
    /// vaults so batches never spawn blocking-dispatch threads.
    pub plugins_active: Arc<AtomicBool>,
    /// In-flight `ui::prompt` requests.
    pub plugin_prompts: Arc<crate::core::plugins::PromptBridge>,
    /// Vault-scoped settings cache (Tier 2 per ADR-030 §6, added by ADR-083).
    /// Filled at vault open, cleared on root switch, written by `set_setting`
    /// for vault-scoped keys — the vault-tier mirror of the `config` cache.
    /// Read through [`AppState::effective_setting`]; never a snapshot field.
    pub vault_settings: RwLock<std::collections::HashMap<String, serde_json::Value>>,
    /// Revision-keyed cache of the unified suggester. Rebuilt only when the
    /// [`SuggestCacheKey`] changes (vault root, composite content revision,
    /// plugin-extension revision), so typing never scans under the vault lock.
    pub link_suggest:
        RwLock<Option<(SuggestCacheKey, std::sync::Arc<basalt_search::SuggestIndex>)>>,
    /// Single-flight build lock: concurrent suggest misses coalesce into one
    /// `SuggestIndex` rebuild.
    pub link_suggest_build: Mutex<()>,
    /// Cancellation tickets for suggest queries/builds; a newer request
    /// supersedes an in-flight one.
    pub suggest_cancel: CancelSeq,
    /// Synced plugin leaf extensions + revision folded into the suggest
    /// cache key. Written by the `set_plugin_leaf_extensions` endpoint.
    pub plugin_extensions: RwLock<PluginExtensionState>,
    /// Pre-encoded binary flat tree keyed by generation (ADR-038).
    pub cached_tree: Arc<Mutex<Option<CachedTree>>>,
    /// Boot readiness (ADR-038).
    pub boot_stage: Arc<RwLock<BootStage>>,
    /// Condition variable pair waking `wait_for_ready` readers when the boot
    /// stage changes, instead of 1 ms busy polling.
    pub(crate) boot_wait_lock: Mutex<()>,
    pub(crate) boot_wait_cv: Condvar,
    /// In-memory configuration cache eliminating autosave disk reads (ADR-056).
    pub config: RwLock<crate::config::AppConfig>,
    /// Pre-write contents of the last tag operation, for undo. Bounded; a
    /// larger operation clears it rather than half-restoring.
    pub tag_undo: RwLock<Option<TagUndoSnapshot>>,
}

/// One restorable tag operation: the vault it belongs to and the previous
/// bytes of every rewritten note.
pub struct TagUndoSnapshot {
    pub vault_root: std::path::PathBuf,
    pub entries: Vec<(String, String)>,
}

impl AppState {
    pub fn new(config: crate::config::AppConfig) -> Self {
        Self {
            config: RwLock::new(config),
            ..Default::default()
        }
    }

    /// Snapshot of the synced plugin leaf extensions and their revision.
    #[must_use]
    pub fn plugin_leaf_extensions(&self) -> (Vec<String>, u64) {
        let state = self.plugin_extensions.read();
        (state.extensions().to_vec(), state.revision())
    }

    /// Plugin-extension revision only (cache key without cloning extensions).
    #[must_use]
    pub fn plugin_leaf_revision(&self) -> u64 {
        self.plugin_extensions.read().revision()
    }

    /// Replace the synced plugin leaf extensions (the sync endpoint calls
    /// this on view-registry register/unregister). Returns the revision;
    /// unchanged sets keep the current revision so caches stay warm.
    pub fn set_plugin_leaf_extensions(&self, extensions: Vec<String>) -> u64 {
        self.plugin_extensions.write().replace(extensions)
    }

    /// Return the active `VaultSession` pointer in ~15ns, or `AppError::NoVault`.
    pub fn session(&self) -> Result<Arc<VaultSession>, AppError> {
        self.session
            .read()
            .as_ref()
            .cloned()
            .ok_or(AppError::NoVault)
    }

    /// Return the per-canonical-path write lock for serializing note writes.
    pub(crate) fn note_write_lock(
        &self,
        canonical_path: &Path,
    ) -> Result<Arc<Mutex<()>>, AppError> {
        Ok(self.session()?.note_write_lock(canonical_path))
    }

    /// Replace the vault-tier cache wholesale (vault open / root switch).
    pub fn load_vault_settings_cache(
        &self,
        map: std::collections::HashMap<String, serde_json::Value>,
    ) {
        *self.vault_settings.write() = map;
    }

    /// Drop the vault-tier cache (root switch / no vault).
    pub fn clear_vault_settings_cache(&self) {
        self.vault_settings.write().clear();
    }

    /// Cache a single vault-tier write from `set_setting`.
    pub fn sync_vault_settings_cache(&self, key: String, value: serde_json::Value) {
        self.vault_settings.write().insert(key, value);
    }

    /// Effective value for `key`: vault tier first, then app tier.
    ///
    /// One seam for every Rust settings reader (`assets/save/pipeline.rs`,
    /// `templates/mod.rs`, `files.rs` autosave, `rename_attachments.rs`) so a
    /// vault-scoped key can never be silently taken from the app tier.
    #[must_use]
    pub fn effective_setting(&self, key: &str) -> Option<serde_json::Value> {
        if let Some(value) = self.vault_settings.read().get(key) {
            return Some(value.clone());
        }
        self.config.read().settings.get(key).cloned()
    }

    #[must_use]
    pub fn effective_file_sort_order(&self) -> basalt_types::FileSortOrder {
        self.effective_setting("fileSortOrder")
            .and_then(|v| {
                v.as_str()
                    .map(basalt_types::FileSortOrder::from_setting_str)
            })
            .unwrap_or_default()
    }

    /// Effective settings map: app values over defaults, then vault overrides.
    #[must_use]
    pub fn effective_settings(&self) -> std::collections::HashMap<String, serde_json::Value> {
        let mut settings = self.config.read().settings.clone();
        settings.extend(self.vault_settings.read().clone());
        settings
    }

    /// Return the active vault root path, if a vault is open.
    pub fn vault_path(&self) -> Option<PathBuf> {
        self.session.read().as_ref().map(|s| s.path.clone())
    }

    /// Return the active vault root path string, if a vault is open.
    pub fn vault_path_str(&self) -> Option<String> {
        self.session
            .read()
            .as_ref()
            .map(|s| s.path.to_string_lossy().to_string())
    }

    pub fn current_generation(&self) -> u64 {
        self.generation_source.raw()
    }

    pub fn generation_token(&self) -> basalt_types::GenerationToken {
        self.generation_source.token()
    }

    /// Current session identity pair (ADR-0153).
    #[must_use]
    pub fn session_epoch(&self) -> SessionEpoch {
        *self.session_epoch.read()
    }

    /// Increment the vault epoch once per session install/clear and return the
    /// new pair. The core instance id never changes within a Core process.
    pub fn bump_vault_epoch(&self) -> SessionEpoch {
        let mut epoch = self.session_epoch.write();
        epoch.vault_epoch = epoch.vault_epoch.wrapping_add(1);
        *epoch
    }

    #[cfg(test)]
    pub(crate) fn restore_session_epoch(&self, epoch: SessionEpoch) {
        *self.session_epoch.write() = epoch;
    }

    pub fn install_workspace_db(&self, _vault_path: &str) -> Result<(), AppError> {
        if let Some(session) = self.session.read().as_ref() {
            session.install_workspace_db()?;
            if let Some(db) = session.current_workspace_db() {
                match db.load_vault_settings() {
                    Ok(map) => self.load_vault_settings_cache(map),
                    Err(error) => {
                        eprintln!("[vault_settings] load failed: {error}");
                        self.clear_vault_settings_cache();
                    }
                }
            }
            Ok(())
        } else {
            Err(AppError::NoVault)
        }
    }

    pub fn current_workspace_db(&self) -> Option<crate::workspace::WorkspaceDb> {
        self.session
            .read()
            .as_ref()
            .and_then(|s| s.current_workspace_db())
    }

    pub fn clear_workspace_db(&self) {
        if let Some(session) = self.session.read().as_ref() {
            session.clear_workspace_db();
        }
    }

    pub fn sync_note_to_db(
        &self,
        path_str: &str,
        abs: &std::path::Path,
        meta: &basalt_types::FileMetadata,
    ) {
        if let Ok(st) = crate::core::write_choke::WriteState::from_state(self) {
            st.sync_note_to_db(path_str, abs, meta);
        }
    }

    pub fn remove_note_from_db(&self, path_str: &str) {
        if let Ok(st) = crate::core::write_choke::WriteState::from_state(self) {
            st.remove_note_from_db(path_str);
        }
    }
}

impl AppState {
    /// Claim the boot stage for `generation` (ADR-038): a `set_vault` /
    /// `reindex_vault` bump while the lane runs supersedes it. Returns false
    /// when a newer lane already claimed the stage — the loser's
    /// `perform_boot` generation guards make it bail without touching state.
    pub(crate) fn notify_boot_waiters(&self) {
        let _guard = self.boot_wait_lock.lock();
        self.boot_wait_cv.notify_all();
    }

    pub fn claim_booting(&self, generation: u64) -> bool {
        let mut stage = self.boot_stage.write();
        let superseded = matches!(
            &*stage,
            BootStage::Booting { generation: g } | BootStage::Ready { generation: g, .. } if *g > generation
        );
        if superseded {
            return false;
        }
        *stage = BootStage::Booting { generation };
        drop(stage);
        self.notify_boot_waiters();
        true
    }

    /// Publish `Ready { generation, boot }`. Guarded on the live generation —
    /// a lane superseded mid-pipeline never writes, and a repeat publication
    /// for the same generation is a no-op (first writer wins). Emits
    /// `vault::stage` exactly once per transition through the recorded app
    /// handle, so the event can never precede the state it announces.
    pub fn publish_ready(&self, generation: u64, boot: Arc<BootResult>) -> bool {
        if self.current_generation() != generation {
            return false;
        }
        let mut stage = self.boot_stage.write();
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
        crate::events::emit(
            "vault::stage",
            BootStageEvent {
                generation,
                stage: STAGE_READY,
            },
        );
        self.notify_boot_waiters();
        true
    }

    /// The lane failed: drop its claim back to `Empty` so a waiting `boot`
    /// invoke falls through to inline compute instead of waiting out the cap.
    pub fn fail_boot_stage(&self, generation: u64) {
        let mut stage = self.boot_stage.write();
        if matches!(&*stage, BootStage::Booting { generation: g } if *g == generation) {
            *stage = BootStage::Empty;
            drop(stage);
            self.notify_boot_waiters();
        }
    }

    /// The `BootResult` carried by `Ready` for a generation at least
    /// `min_generation` — a stale generation is structurally not served.
    pub fn ready_boot(&self, min_generation: u64) -> Option<Arc<BootResult>> {
        let stage = self.boot_stage.read();
        match &*stage {
            BootStage::Ready { generation, boot } if *generation >= min_generation => {
                Some(Arc::clone(boot))
            }
            _ => None,
        }
    }

    /// Drop the pre-encoded vault tree so the next read rebuilds it.
    ///
    /// App-initiated writes emit no watcher event and the tree cache only
    /// compares graph revisions at read time; an attachment write therefore
    /// needs to invalidate explicitly, or `findLinkTarget` keeps serving the
    /// tree from before the file existed.
    pub fn invalidate_tree_cache(&self) {
        *self.cached_tree.lock() = None;
    }

    /// The generation a boot pipeline is currently running for, if any.
    pub fn booting_generation(&self) -> Option<u64> {
        let stage = self.boot_stage.read();
        match &*stage {
            BootStage::Booting { generation } | BootStage::Ready { generation, .. } => {
                Some(*generation)
            }
            BootStage::Empty => None,
        }
    }

    /// Pre-encoded flat tree and its source revision, published by boot/cache/watcher lanes.
    pub fn publish_tree_bytes(
        &self,
        token: &basalt_types::GenerationToken,
        vault_path: &str,
        bytes: impl Into<std::sync::Arc<[u8]>>,
        source_graph_revision: impl Into<basalt_vault::VaultGraphRevision>,
        sort_order: basalt_types::FileSortOrder,
        bump_graph_tree_revision: bool,
    ) {
        if token.is_stale() {
            return;
        }
        let mut guard = self.cached_tree.lock();
        if bump_graph_tree_revision {
            if let Some(session) = self
                .session
                .read()
                .as_ref()
                .filter(|session| session.path == Path::new(vault_path))
            {
                session.bump_graph_tree_revision();
            }
        }
        *guard = Some(basalt_types::GenerationKeyed::new(
            token,
            (
                vault_path.to_string(),
                bytes.into(),
                source_graph_revision.into(),
                sort_order,
            ),
        ));
    }

    /// Retrieve the pre-encoded flat tree published for the CURRENT generation.
    pub fn cached_tree_bytes(&self, vault_path: &str) -> Option<std::sync::Arc<[u8]>> {
        let current_token = self.generation_token();
        let expected_sort = self.effective_file_sort_order();
        let guard = self.cached_tree.lock();
        let (cached_path, bytes, _, cached_sort) = guard.as_ref()?.get(&current_token)?;
        if cached_path == vault_path && *cached_sort == expected_sort {
            Some(std::sync::Arc::clone(bytes))
        } else {
            None
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        let generation_source = basalt_types::GenerationSource::new(0);
        Self {
            session: RwLock::new(None),
            generation_source,
            session_epoch: RwLock::new(SessionEpoch {
                core_instance_id: process_core_instance_id(),
                vault_epoch: 0,
            }),
            plugins: Arc::new(Mutex::new(None)),
            plugins_active: Arc::new(AtomicBool::new(false)),
            plugin_prompts: Arc::new(crate::core::plugins::PromptBridge::default()),
            link_suggest: RwLock::new(None),
            link_suggest_build: Mutex::new(()),
            suggest_cancel: CancelSeq::default(),
            plugin_extensions: RwLock::new(PluginExtensionState::default()),
            cached_tree: Arc::new(Mutex::new(None)),
            boot_stage: Arc::new(RwLock::new(BootStage::Empty)),
            boot_wait_lock: Mutex::new(()),
            boot_wait_cv: Condvar::new(),
            vault_settings: RwLock::new(std::collections::HashMap::new()),
            config: RwLock::new(crate::config::AppConfig::default()),
            tag_undo: RwLock::new(None),
        }
    }
}
