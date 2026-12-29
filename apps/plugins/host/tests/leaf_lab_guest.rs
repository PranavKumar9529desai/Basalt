//! End-to-end leaf-lab showcase test (Track 2 / ADR-049): boot the REAL
//! `basalt-plugin-leaf-lab` guest and assert the custom-leaf contract —
//! `ui::register-leaf` lands in `PluginInfo.leaves` and the live event channel
//! (`<plugin-id>:leaf:<leaf-type>`) carries JSON snapshots to the host
//! `EventsPort`, which the app relays to `shared/PluginLeafHost`.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use basalt_plugin_host::types::{
    EventsPort, NoopEditor, NoopMetadata, NoopNet, NoopPrompt, NoopSearch, NoopVault, PluginConfig,
    PluginContext, PluginId, PluginLeafInfo, PluginStatus, RegistryAdapter, StoragePort,
};
use basalt_plugin_host::PluginHost;
use parking_lot::Mutex;
use tempfile::tempdir;

/// A leaf registration captured by the recording registry adapter.
#[derive(Clone, Debug, PartialEq, Eq)]
struct LeafReg {
    leaf_type: String,
    name: String,
    extensions: Vec<String>,
    icon: String,
}

/// Shared recording harness the test ports write into.
#[derive(Default)]
struct Recorder {
    commands: Mutex<Vec<(String, String)>>,
    leaves: Mutex<Vec<LeafReg>>,
    open_leafs: Mutex<Vec<(String, String)>>,
    notices: Mutex<Vec<String>>,
    events: Mutex<Vec<(String, String, String)>>,
    storage: Mutex<HashMap<String, String>>,
    infos: Mutex<Vec<String>>,
}

struct RecordingRegistry(Arc<Recorder>);

impl RegistryAdapter for RecordingRegistry {
    fn register_command(&self, _: &PluginId, command_id: &str, title: &str, _icon: &str) {
        self.0
            .commands
            .lock()
            .push((command_id.to_string(), title.to_string()));
    }
    fn execute_command(&self, _: &str) {}
    fn register_view(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
    fn register_leaf(
        &self,
        _: &PluginId,
        leaf_type: &str,
        name: &str,
        extensions: &[String],
        icon: &str,
    ) {
        self.0.leaves.lock().push(LeafReg {
            leaf_type: leaf_type.to_string(),
            name: name.to_string(),
            extensions: extensions.to_vec(),
            icon: icon.to_string(),
        });
    }
    fn open_leaf(&self, plugin_id: &PluginId, leaf_type: &str) -> std::result::Result<(), String> {
        self.0
            .open_leafs
            .lock()
            .push((plugin_id.to_string(), leaf_type.to_string()));
        Ok(())
    }
    fn add_ribbon_icon(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
    fn add_status_bar(&self, _: &PluginId, _: &str, _: &str) {}
    fn show_notice(&self, message: &str, _: Option<u32>) {
        self.0.notices.lock().push(message.to_string());
    }
    fn show_modal(&self, _: &str, _: &str) {}
}

struct RecordingStorage(Arc<Recorder>);

impl StoragePort for RecordingStorage {
    fn get(&self, _: &PluginId, key: &str) -> Option<String> {
        self.0.storage.lock().get(key).cloned()
    }
    fn set(&self, _: &PluginId, key: &str, value: &str) {
        self.0
            .storage
            .lock()
            .insert(key.to_string(), value.to_string());
    }
    fn delete(&self, _: &PluginId, key: &str) {
        self.0.storage.lock().remove(key);
    }
    fn keys(&self, _: &PluginId) -> Vec<String> {
        self.0.storage.lock().keys().cloned().collect()
    }
}

struct RecordingEvents(Arc<Recorder>);

impl EventsPort for RecordingEvents {
    fn emit(&self, plugin_id: &PluginId, name: &str, payload: &str) {
        self.0
            .events
            .lock()
            .push((plugin_id.to_string(), name.to_string(), payload.to_string()));
    }
}

struct StderrLog(Arc<Recorder>);
impl basalt_plugin_host::types::LogPort for StderrLog {
    fn info(&self, m: &str) {
        self.0.infos.lock().push(m.to_string());
        eprintln!("[test info] {m}");
    }
    fn warn(&self, m: &str) {
        eprintln!("[test warn] {m}");
    }
    fn error(&self, m: &str) {
        eprintln!("[test error] {m}");
    }
}

/// Context wired to the recording ports for one test.
fn ctx(plugins_dir: PathBuf, rec: &Arc<Recorder>) -> Arc<PluginContext> {
    Arc::new(PluginContext {
        plugins_dir,
        vault_root: PathBuf::new(),
        real_vault_root: PathBuf::new(),
        registry: Arc::new(RecordingRegistry(rec.clone())),
        vault: Arc::new(NoopVault),
        metadata: Arc::new(NoopMetadata),
        storage: Arc::new(RecordingStorage(rec.clone())),
        log: Arc::new(StderrLog(rec.clone())),
        events: Arc::new(RecordingEvents(rec.clone())),
        editor: Arc::new(NoopEditor),
        search: Arc::new(NoopSearch),
        net: Arc::new(NoopNet),
        prompt: Arc::new(NoopPrompt),
    })
}

/// Root of the repo, from this crate's manifest dir.
fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .canonicalize()
        .expect("workspace root")
}

/// Build the leaf-lab guest for wasm32-wasip2 if its component is stale or
/// missing, and return the .wasm path. Mirrors host_e2e.rs's pomodoro step.
fn guest_component() -> PathBuf {
    let root = workspace_root();
    let manifest = root.join("apps/plugins/examples/leaf-lab/Cargo.toml");
    let wasm = root
        .join("apps/plugins/examples/leaf-lab/target/wasm32-wasip2/release/basalt_plugin_leaf_lab.wasm");
    if !wasm.exists() {
        let status = Command::new("cargo")
            .args([
                "build",
                "--manifest-path",
                manifest.to_str().unwrap(),
                "--target",
                "wasm32-wasip2",
                "--release",
            ])
            .status()
            .expect("run cargo for the leaf-lab guest");
        assert!(status.success(), "leaf-lab guest build failed");
    }
    wasm
}

/// Lay out a temp plugins dir: `<dir>/basalt.leaflab/` with the crate's real
/// manifest.json + the built component as `plugin.wasm`.
fn plugin_dir(wasm: &Path) -> (tempfile::TempDir, PathBuf) {
    let tmp = tempdir().expect("tempdir");
    let plugin = tmp.path().join("basalt.leaflab");
    fs::create_dir_all(&plugin).expect("plugin dir");
    let manifest = workspace_root().join("apps/plugins/examples/leaf-lab/manifest.json");
    fs::copy(&manifest, plugin.join("manifest.json")).expect("copy manifest");
    fs::copy(wasm, plugin.join("plugin.wasm")).expect("copy component");
    let dir = tmp.path().to_path_buf();
    (tmp, dir)
}

const LEAF_TYPE: &str = "basalt.leaflab.dashboard";
const LEAF_CHANNEL: &str = "basalt.leaflab:leaf:basalt.leaflab.dashboard";

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn leaf_lab_registers_custom_leaf_and_streams_live_snapshots() {
    let wasm = guest_component();
    let (_tmp, plugins_dir) = plugin_dir(&wasm);

    let rec = Arc::new(Recorder::default());
    let config = PluginConfig {
        epoch_deadline_ticks: 100,
        ..PluginConfig::default()
    };
    let mut host = PluginHost::boot(ctx(plugins_dir, &rec), &config).expect("boot should succeed");

    // Discovered + Loaded with the manifest's real capabilities.
    let states = host.plugins();
    assert_eq!(states.len(), 1, "exactly the leaf-lab plugin");
    let info = &states[0];
    assert_eq!(info.id, "basalt.leaflab");
    assert_eq!(info.status, PluginStatus::Loaded);
    assert!(info.capabilities.contains("ui:register"));

    // ADR-049: `ui::register-leaf` surfaced through the registry adapter AND
    // the host snapshot so the frontend can `leafRegistry.register` it.
    assert_eq!(
        rec.leaves.lock().as_slice(),
        &[LeafReg {
            leaf_type: LEAF_TYPE.to_string(),
            name: "Leaf Lab Dashboard".to_string(),
            extensions: Vec::new(),
            icon: "layout-dashboard".to_string(),
        }]
    );
    assert_eq!(
        info.leaves,
        vec![PluginLeafInfo {
            leaf_type: LEAF_TYPE.to_string(),
            name: "Leaf Lab Dashboard".to_string(),
            extensions: Vec::new(),
            icon: "layout-dashboard".to_string(),
            ui_dir: None,
        }]
    );

    // init registered four commands + subscribed to the scheduler tick.
    assert_eq!(rec.commands.lock().len(), 4);
    assert_eq!(
        host.subscribers_of("tick:second"),
        vec![PluginId::from("basalt.leaflab")]
    );

    // init's own `emit_snapshot("boot")` already reached the events port on
    // the leaf channel (a leaf open from the first second has data).
    let boot_event = rec.events.lock().first().cloned();
    let (boot_plugin, boot_name, boot_payload) =
        boot_event.expect("init emitted a boot snapshot to the leaf channel");
    assert_eq!(boot_plugin, "basalt.leaflab");
    assert_eq!(boot_name, LEAF_CHANNEL);
    let snap: serde_json::Value = serde_json::from_str(&boot_payload).expect("JSON payload");
    assert_eq!(snap["leafType"], LEAF_TYPE);
    assert_eq!(snap["counter"], 0);

    // Mutate through a command: storage persists, and the channel re-emits.
    host.execute_command("basalt.leaflab:increment")
        .expect("host routes the command to the guest");
    assert_eq!(
        rec.storage.lock().get("lab.counter").map(String::as_str),
        Some("1")
    );

    // Live update loop: a host tick reaches the guest's handle-event, which
    // pushes a fresh snapshot onto the leaf channel.
    host.dispatch_event("tick:second", "test");
    let events = rec.events.lock();
    assert_eq!(events.len(), 3, "boot + increment + tick snapshots");
    let (_, name, payload) = &events[2];
    assert_eq!(name, LEAF_CHANNEL);
    let snap: serde_json::Value = serde_json::from_str(payload).expect("JSON payload");
    assert_eq!(snap["counter"], 1);
    assert_eq!(snap["live"], true);
    drop(events);

    // The tick path runs once a second forever: it must stay silent in the
    // log. Only a rejected emit is news (it re-logs on the next tick).
    assert!(
        !rec.infos.lock().iter().any(|m| m.contains("leaf snapshot")),
        "1 Hz tick must not log: {:?}",
        rec.infos.lock()
    );

    // open-dashboard now uses `ui::open-leaf` (0.2.0) instead of the 0.1.0
    // canary notice. The registry adapter records the open-leaf call.
    host.execute_command("basalt.leaflab:open-dashboard")
        .expect("command routes to guest");
    assert_eq!(
        rec.open_leafs.lock().as_slice(),
        &[("basalt.leaflab".to_string(), LEAF_TYPE.to_string())],
        "open-dashboard now opens the leaf via open_leaf"
    );

    // Disable detaches the leaf and subscriptions (ADR-049 lifecycle).
    let leaf_lab = PluginId::from("basalt.leaflab");
    host.disable(&leaf_lab).expect("disable");
    assert_eq!(host.plugins()[0].status, PluginStatus::Disabled);
    assert!(host.subscribers_of("tick:second").is_empty());
    assert!(
        host.plugins()[0].leaves.is_empty(),
        "leaves detached on disable"
    );

    host.shutdown();
}
