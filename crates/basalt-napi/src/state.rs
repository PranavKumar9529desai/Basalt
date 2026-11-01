use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use parking_lot::RwLock;

#[derive(serde::Serialize, serde::Deserialize, Default, Clone)]
pub struct AppConfig {
    pub last_vault: Option<String>,
    #[serde(default)]
    pub vaults: Vec<serde_json::Value>,
    #[serde(default)]
    pub cached_splash_rgb: Option<[u8; 3]>,
    #[serde(default)]
    pub settings: HashMap<String, serde_json::Value>,
}

pub struct NapiState {
    pub vault_root: RwLock<Option<PathBuf>>,
    pub vault: RwLock<Option<Arc<RwLock<basalt_vault::Vault>>>>,
    pub search: RwLock<Option<Arc<RwLock<basalt_search::SearchState>>>>,
    pub tree_bytes: RwLock<Option<Vec<u8>>>,
    pub graph_bytes: RwLock<Option<Vec<u8>>>,
    pub config: RwLock<AppConfig>,
}

static STATE: LazyLock<NapiState> = LazyLock::new(|| {
    let cfg = load_disk_config();
    NapiState {
        vault_root: RwLock::new(None),
        vault: RwLock::new(None),
        search: RwLock::new(None),
        tree_bytes: RwLock::new(None),
        graph_bytes: RwLock::new(None),
        config: RwLock::new(cfg),
    }
});

pub fn get_state() -> &'static NapiState {
    &STATE
}

pub fn config_path() -> Option<PathBuf> {
    let base = if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| Path::new(&h).join("Library/Application Support"))
    } else if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else {
        match std::env::var_os("XDG_DATA_HOME") {
            Some(xdg) if !xdg.is_empty() => Some(PathBuf::from(xdg)),
            _ => std::env::var_os("HOME").map(|h| Path::new(&h).join(".local/share")),
        }
    }?;
    Some(base.join("com.basalt.desktop").join("config.json"))
}

pub fn load_disk_config() -> AppConfig {
    if let Some(p) = config_path() {
        if p.exists() {
            if let Ok(content) = std::fs::read_to_string(&p) {
                if let Ok(cfg) = serde_json::from_str::<AppConfig>(&content) {
                    return cfg;
                }
            }
        }
    }
    AppConfig::default()
}

pub fn save_disk_config(cfg: &AppConfig) {
    if let Some(p) = config_path() {
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(cfg) {
            let _ = std::fs::write(&p, json);
        }
    }
}

pub fn resolve_in_vault(path_str: &str, root: &Path) -> PathBuf {
    if Path::new(path_str).is_absolute() {
        PathBuf::from(path_str)
    } else {
        root.join(path_str)
    }
}

pub fn update_tree_cache() {
    let state = get_state();
    if let (Some(vault_arc), Some(root)) = (state.vault.read().clone(), state.vault_root.read().clone()) {
        let vault = vault_arc.read();
        let tree = basalt_vault::build_flat_tree_warm(&vault, &root);
        let bytes = basalt_vault::encode_flat_tree_binary(&tree);
        *state.tree_bytes.write() = Some(bytes);
    }
}
pub fn trim_memory() -> napi::Result<()> {
    let state = get_state();
    // 1. Invalidate transient cached snapshot bytes
    *state.tree_bytes.write() = None;
    *state.graph_bytes.write() = None;

    // 2. Flush pending search commits
    if let Some(search_arc) = state.search.read().clone() {
        let mut search = search_arc.write();
        let _ = search.flush_pending();
    }

    // 3. Collect and release allocator pages to OS
    unsafe {
        libmimalloc_sys::mi_collect(true);
    }
    Ok(())
}
