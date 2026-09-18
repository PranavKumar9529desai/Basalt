//! Public types: manifest, status, context, error.

use std::collections::HashSet;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// Unique plugin identifier (e.g. `com.example.zotero`). Must match the
/// plugin directory name and the `id` in manifest.json. Newtype (ADR-030
/// §12.3) so ids are never mixed up with free strings; serializes as its
/// inner string, keeping the IPC wire shape a plain JSON string.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct PluginId(String);

impl PluginId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::ops::Deref for PluginId {
    type Target = str;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl AsRef<str> for PluginId {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl From<String> for PluginId {
    fn from(s: String) -> Self {
        Self(s)
    }
}

impl From<&str> for PluginId {
    fn from(s: &str) -> Self {
        Self(s.to_string())
    }
}

impl std::fmt::Display for PluginId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.0.fmt(f)
    }
}

impl PartialEq<String> for PluginId {
    fn eq(&self, other: &String) -> bool {
        self.0 == *other
    }
}

impl PartialEq<&str> for PluginId {
    fn eq(&self, other: &&str) -> bool {
        self.0 == *other
    }
}

/// Capability names from the manifest (`vault:read`, `ui:register`, ...).
pub type CapabilitySet = HashSet<String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: PluginId,
    pub name: String,
    pub version: String,
    /// Minimum Basalt app version required to run this plugin.
    #[serde(rename = "minBasaltVersion")]
    pub min_basalt_version: String,
    /// WIT world version this plugin was built against (defaults `0.1.0`).
    #[serde(rename = "apiVersion", default = "default_api_version")]
    pub api_version: String,
    pub description: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub homepage: String,
    /// Declared capability grants, validated at discovery against the known
    /// set. A WIT call whose capability is not granted is rejected (ADR-054).
    #[serde(default)]
    pub capabilities: Vec<String>,
    /// Plugin ids this plugin depends on; longer-lived deps are unloaded
    /// first on shutdown.
    #[serde(default)]
    pub dependencies: Vec<PluginId>,
}

pub(crate) fn default_api_version() -> String {
    "0.1.0".to_string()
}

/// Component file name inside a plugin directory.
pub const COMPONENT_FILE: &str = "plugin.wasm";
/// Manifest file name inside a plugin directory.
pub const MANIFEST_FILE: &str = "manifest.json";

/// Per-plugin runtime status (ADR-054: a failing plugin is logged and
/// skipped; boot continues with the rest). Tagged serde shape serializes as
/// `{kind}`/`{kind,reason}` on the IPC wire so the frontend gets a clean union.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum PluginStatus {
    /// Installed, discovered, but not yet booted / currently disabled.
    Disabled,
    /// Instantiated and `init` completed; contributions registered.
    Loaded,
    /// Instantiation or `init` failed; boot continued without it.
    Failed { reason: String },
}

/// A dock view a plugin registered via `ui::register-view`, surfaced through
/// `PluginInfo` so the frontend can register it from the boot snapshot even
/// when the live `plugin://registry/view` event raced webview mounting (T16).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginViewInfo {
    pub view_id: String,
    pub title: String,
    pub icon: String,
}

/// A custom main-workspace leaf a plugin registered via `ui::register-leaf` (ADR-057).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PluginLeafInfo {
    pub leaf_type: String,
    pub name: String,
    pub extensions: Vec<String>,
    pub icon: String,
}

/// Snapshot of a plugin's identity + lifecycle status.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginInfo {
    pub id: PluginId,
    pub name: String,
    pub version: String,
    pub capabilities: CapabilitySet,
    pub status: PluginStatus,
    /// Path to the plugin directory (`<plugins_dir>/<id>/`).
    pub dir: PathBuf,
    /// Command ids this plugin registered at `init` (from the contribution
    /// registry) — the frontend routes these back via `execute_command`.
    pub commands: Vec<String>,
    /// Dock views this plugin registered at `init` — the frontend registers
    /// these into `viewRegistry` from the snapshot (T16 fix).
    pub views: Vec<PluginViewInfo>,
    /// Custom leaves this plugin registered at `init` — the frontend registers
    /// these into `leafRegistry` from the snapshot (ADR-057).
    pub leaves: Vec<PluginLeafInfo>,
}

/// Errors surfaced by the host.
#[derive(Debug, thiserror::Error)]
pub enum PluginError {
    #[error("manifest error for {id}: {message}")]
    Manifest { id: PluginId, message: String },
    #[error("discovery error: {0}")]
    Discovery(String),
    #[error("WASM error for {id}: {message}")]
    Wasm { id: PluginId, message: String },
    #[error("capability not granted for {id}: {capability}")]
    Capability { id: PluginId, capability: String },
    #[error("engine error: {0}")]
    Engine(String),
    #[error("unknown plugin: {0}")]
    Unknown(PluginId),
    #[error("host function error: {0}")]
    Host(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T, E = PluginError> = std::result::Result<T, E>;

// Port traits — seams for the app layer (ADR-054 port-based dependency
// inversion). All are `Send + Sync` for the tokio blocking task model.

/// Registry adapter: routes WIT calls to the ADR-018 command / UI registries.
pub trait RegistryAdapter: Send + Sync {
    fn register_command(&self, plugin_id: &PluginId, command_id: &str, title: &str);
    fn execute_command(&self, command_id: &str);
    fn register_view(&self, plugin_id: &PluginId, view_id: &str, title: &str, icon: &str);
    fn register_leaf(
        &self,
        plugin_id: &PluginId,
        leaf_type: &str,
        name: &str,
        extensions: &[String],
        icon: &str,
    );
    /// Open a main-pane leaf by type. Only a leaf THIS plugin registered via
    /// `register_leaf` may be opened (ADR-057). Errors: unknown leaf type.
    fn open_leaf(&self, plugin_id: &PluginId, leaf_type: &str) -> std::result::Result<(), String>;
    fn add_ribbon_icon(&self, plugin_id: &PluginId, icon: &str, tooltip: &str, command_id: &str);
    fn add_status_bar(&self, plugin_id: &PluginId, text: &str, tooltip: &str);
    fn show_notice(&self, message: &str, timeout_ms: Option<u32>);
    fn show_modal(&self, title: &str, body: &str);
}

pub trait VaultPort: Send + Sync {
    fn read_note(&self, path: &str) -> std::result::Result<String, String>;
    fn list_notes(&self, dir: Option<&str>) -> Vec<String>;
    fn path_exists(&self, path: &str) -> bool;
    fn write_note(&self, path: &str, content: &str) -> std::result::Result<(), String>;
    fn create_note(&self, path: &str, content: &str) -> std::result::Result<(), String>;
    fn delete_note(&self, path: &str) -> std::result::Result<(), String>;
    fn rename_note(&self, from_path: &str, to_path: &str) -> std::result::Result<(), String>;
}

pub trait MetadataPort: Send + Sync {
    fn frontmatter(&self, path: &str) -> std::result::Result<Vec<(String, String)>, String>;
    fn all_tags(&self) -> Vec<String>;
    fn backlinks(&self, path: &str) -> Vec<String>;
    fn outgoing_links(&self, path: &str) -> Vec<String>;
}

pub trait StoragePort: Send + Sync {
    fn get(&self, plugin_id: &PluginId, key: &str) -> Option<String>;
    fn set(&self, plugin_id: &PluginId, key: &str, value: &str);
    fn delete(&self, plugin_id: &PluginId, key: &str);
    fn keys(&self, plugin_id: &PluginId) -> Vec<String>;
}

pub trait LogPort: Send + Sync {
    fn info(&self, message: &str);
    fn warn(&self, message: &str);
    fn error(&self, message: &str);
}

pub trait EventsPort: Send + Sync {
    /// Called when a plugin emits an event. The host validates namespacing
    /// (must start with plugin's own id) before calling this port.
    fn emit(&self, plugin_id: &PluginId, name: &str, payload: &str);
}

pub trait EditorPort: Send + Sync {
    /// Register a CM6 declarative extension spec from a plugin.
    fn register_extension(&self, plugin_id: &PluginId, spec_kind: &str, json_payload: &str);
}

pub trait SearchPort: Send + Sync {
    fn query(&self, plugin_id: &PluginId, text: &str, limit: Option<u32>) -> Vec<String>;
}

/// Raw HTTP response returned by the network port; the host maps it onto the
/// WIT `http-response` record (`basalt:plugin/0.2.0`).
pub struct HttpResponseData {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: String,
}

pub trait NetPort: Send + Sync {
    fn http_request(
        &self,
        url: &str,
        method: &str,
        body: Option<&str>,
    ) -> std::result::Result<HttpResponseData, String>;
}

/// Single-line string input port backing `ui::prompt`. Blocks the caller
/// (the plugin's own thread) until the user answers.
pub trait PromptPort: Send + Sync {
    /// Ask for input. `Ok(value)` on confirmation, `Err` when the user
    /// cancels or no prompt UI is available.
    fn request(&self, title: &str, placeholder: Option<&str>) -> std::result::Result<String, String>;
}

/// Ports the host calls into — implemented by the app against the real vault,
/// registries, storage. All are `Send + Sync` so plugin calls can live on
/// tokio blocking tasks (ADR-054 threading model).
#[derive(Clone)]
pub struct PluginContext {
    /// Root directory scanned for plugin dirs (each `<id>/` with
    /// `manifest.json` + `plugin.wasm`).
    pub plugins_dir: PathBuf,
    /// Vault root every plugin vault/metadata path argument is resolved
    /// against and confined to (T18). Empty = no path resolution (legacy
    /// passthrough for non-vault contexts / unit tests).
    pub vault_root: PathBuf,
    /// Registry adapter (commands, settings, status bar, notices).
    pub registry: std::sync::Arc<dyn RegistryAdapter>,
    /// Vault read/write port.
    pub vault: std::sync::Arc<dyn VaultPort>,
    /// Metadata port (frontmatter, tags, links).
    pub metadata: std::sync::Arc<dyn MetadataPort>,
    /// Per-plugin key-value store port.
    pub storage: std::sync::Arc<dyn StoragePort>,
    /// Logging port.
    pub log: std::sync::Arc<dyn LogPort>,
    /// Outbound event bus port (T1: plugin -> host event emission).
    pub events: std::sync::Arc<dyn EventsPort>,
    /// Editor-extension bridge port (`editor:cm6`).
    pub editor: std::sync::Arc<dyn EditorPort>,
    /// Search port (`search:query`).
    pub search: std::sync::Arc<dyn SearchPort>,
    /// HTTP client port (`net:http`).
    pub net: std::sync::Arc<dyn NetPort>,
    /// Single-line input port (`ui::prompt`).
    pub prompt: std::sync::Arc<dyn PromptPort>,
}

/// No-op ports for tests. Every method is a silent no-op / empty vec / Ok(()).
pub mod noop {
    use super::*;

    pub struct NoopRegistry;
    impl RegistryAdapter for NoopRegistry {
        fn register_command(&self, _: &PluginId, _: &str, _: &str) {}
        fn execute_command(&self, _: &str) {}
        fn register_view(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
        fn register_leaf(&self, _: &PluginId, _: &str, _: &str, _: &[String], _: &str) {}
        fn open_leaf(&self, _: &PluginId, _: &str) -> std::result::Result<(), String> {
            Ok(())
        }
        fn add_ribbon_icon(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
        fn add_status_bar(&self, _: &PluginId, _: &str, _: &str) {}
        fn show_notice(&self, _: &str, _: Option<u32>) {}
        fn show_modal(&self, _: &str, _: &str) {}
    }

    pub struct NoopVault;
    impl VaultPort for NoopVault {
        fn read_note(&self, _: &str) -> std::result::Result<String, String> {
            Ok(String::new())
        }
        fn list_notes(&self, _: Option<&str>) -> Vec<String> {
            Vec::new()
        }
        fn path_exists(&self, _: &str) -> bool {
            false
        }
        fn write_note(&self, _: &str, _: &str) -> std::result::Result<(), String> {
            Ok(())
        }
        fn create_note(&self, _: &str, _: &str) -> std::result::Result<(), String> {
            Ok(())
        }
        fn delete_note(&self, _: &str) -> std::result::Result<(), String> {
            Ok(())
        }
        fn rename_note(&self, _: &str, _: &str) -> std::result::Result<(), String> {
            Ok(())
        }
    }

    pub struct NoopMetadata;
    impl MetadataPort for NoopMetadata {
        fn frontmatter(&self, _: &str) -> std::result::Result<Vec<(String, String)>, String> {
            Ok(Vec::new())
        }
        fn all_tags(&self) -> Vec<String> {
            Vec::new()
        }
        fn backlinks(&self, _: &str) -> Vec<String> {
            Vec::new()
        }
        fn outgoing_links(&self, _: &str) -> Vec<String> {
            Vec::new()
        }
    }

    pub struct NoopStorage;
    impl StoragePort for NoopStorage {
        fn get(&self, _: &PluginId, _: &str) -> Option<String> {
            None
        }
        fn set(&self, _: &PluginId, _: &str, _: &str) {}
        fn delete(&self, _: &PluginId, _: &str) {}
        fn keys(&self, _: &PluginId) -> Vec<String> {
            Vec::new()
        }
    }

    pub struct NoopLog;
    impl LogPort for NoopLog {
        fn info(&self, _: &str) {}
        fn warn(&self, _: &str) {}
        fn error(&self, _: &str) {}
    }

    pub struct NoopEvents;
    impl EventsPort for NoopEvents {
        fn emit(&self, _: &PluginId, _: &str, _: &str) {}
    }

    pub struct NoopEditor;
    impl EditorPort for NoopEditor {
        fn register_extension(&self, _: &PluginId, _: &str, _: &str) {}
    }

    pub struct NoopSearch;
    impl SearchPort for NoopSearch {
        fn query(&self, _: &PluginId, _: &str, _: Option<u32>) -> Vec<String> {
            Vec::new()
        }
    }

    pub struct NoopNet;
    impl NetPort for NoopNet {
        fn http_request(
            &self,
            _: &str,
            _: &str,
            _: Option<&str>,
        ) -> std::result::Result<HttpResponseData, String> {
            Err("not implemented".to_string())
        }
    }

    pub struct NoopPrompt;
    impl PromptPort for NoopPrompt {
        fn request(&self, _: &str, _: Option<&str>) -> std::result::Result<String, String> {
            Ok(String::new())
        }
    }
}
pub use noop::*;

/// Default app version when none is configured.
pub const CURRENT_BASALT_VERSION: &str = "0.2.0";
/// Canonical WIT world API version implemented by this host.
pub const CURRENT_API_VERSION: &str = "0.2.0";

/// Engine tuning. Phase 0 defaults match the T5 benchmark's recommended
/// production shape: pooling allocator off (10-plugin warm load is 14 ms on
/// the default allocator), epoch interruption on as the runaway backstop T5
/// measured as free.
#[derive(Debug, Clone)]
pub struct PluginConfig {
    /// Enable wasmtime's epoch-based interruption for runaway plugins.
    /// The host drives `increment_epoch` on a background timer and arms a
    /// fresh deadline before every guest call.
    pub epoch_interruption: bool,
    /// Milliseconds per epoch tick when `epoch_interruption` is on.
    pub epoch_tick_ms: u64,
    /// Ticks of grace a guest call gets before it traps (only meaningful when
    /// `epoch_interruption` is on).
    pub epoch_deadline_ticks: u64,
    /// Current Basalt app version against which `manifest.minBasaltVersion` is validated.
    pub app_version: String,
    /// Supported WIT world API version against which `manifest.apiVersion` is validated.
    pub api_version: String,
    /// Enable on-disk compilation caching in wasmtime.
    pub cache_enabled: bool,
    /// Cap on each plugin's wasm linear memory (bytes). A component whose
    /// allocation exceeds this traps and is marked `Failed` (T18 vector 4).
    /// `0` = wasmtime default (4 GiB), no ceiling from this host.
    pub max_wasm_memory_bytes: u64,
}

impl Default for PluginConfig {
    fn default() -> Self {
        Self {
            epoch_interruption: true,
            epoch_tick_ms: 100,
            epoch_deadline_ticks: 10,
            app_version: CURRENT_BASALT_VERSION.to_string(),
            api_version: CURRENT_API_VERSION.to_string(),
            cache_enabled: true,
            max_wasm_memory_bytes: 64 * 1024 * 1024,
        }
    }
}

impl PluginContext {
    /// A context with no-op ports (for tests that only exercise one port).
    pub fn mock() -> Self {
        Self {
            plugins_dir: PathBuf::new(),
            vault_root: PathBuf::new(),
            registry: std::sync::Arc::new(NoopRegistry),
            vault: std::sync::Arc::new(NoopVault),
            metadata: std::sync::Arc::new(NoopMetadata),
            storage: std::sync::Arc::new(NoopStorage),
            log: std::sync::Arc::new(NoopLog),
            events: std::sync::Arc::new(NoopEvents),
            editor: std::sync::Arc::new(NoopEditor),
            search: std::sync::Arc::new(NoopSearch),
            net: std::sync::Arc::new(NoopNet),
            prompt: std::sync::Arc::new(NoopPrompt),
        }
    }
}

/// No-op registry adapter for tests.
pub struct NoopRegistry;
impl RegistryAdapter for NoopRegistry {
    fn register_command(&self, _: &PluginId, _: &str, _: &str) {}
    fn execute_command(&self, _: &str) {}
    fn register_view(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
    fn register_leaf(&self, _: &PluginId, _: &str, _: &str, _: &[String], _: &str) {}
    fn open_leaf(&self, _: &PluginId, _: &str) -> std::result::Result<(), String> {
        Ok(())
    }
    fn add_ribbon_icon(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
    fn add_status_bar(&self, _: &PluginId, _: &str, _: &str) {}
    fn show_notice(&self, _: &str, _: Option<u32>) {}
    fn show_modal(&self, _: &str, _: &str) {}
}
