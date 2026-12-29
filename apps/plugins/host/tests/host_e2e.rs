//! End-to-end host test: boot against a REAL WASM component (the pomodoro
//! guest from apps/plugins/examples/pomodoro) and assert the ADR-046 loop —
//! discover, instantiate, init, register contributions, route handle-command,
//! disable/enable, shutdown.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use basalt_plugin_host::types::{
    EventsPort, NoopEditor, NoopMetadata, NoopNet, NoopPrompt, NoopSearch, NoopVault, PluginConfig,
    PluginContext, PluginId, PluginStatus, RegistryAdapter, StoragePort,
};
use basalt_plugin_host::PluginHost;
use parking_lot::Mutex;
use tempfile::tempdir;

/// Shared recording harness the test ports write into.
#[derive(Default)]
struct Recorder {
    commands: Mutex<Vec<(String, String)>>,
    status_bars: Mutex<Vec<String>>,
    notices: Mutex<Vec<String>>,
    storage: Mutex<HashMap<String, String>>,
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
    fn register_leaf(&self, _: &PluginId, _: &str, _: &str, _: &[String], _: &str) {}
    fn open_leaf(&self, _: &PluginId, _: &str) -> std::result::Result<(), String> {
        Ok(())
    }
    fn add_ribbon_icon(&self, _: &PluginId, _: &str, _: &str, _: &str) {}
    fn add_status_bar(&self, _: &PluginId, text: &str, _: &str) {
        self.0.status_bars.lock().push(text.to_string());
    }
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

struct RecordingEvents;

impl EventsPort for RecordingEvents {
    fn emit(&self, _: &PluginId, _: &str, _: &str) {}
}

struct StderrLog;
impl basalt_plugin_host::types::LogPort for StderrLog {
    fn info(&self, m: &str) {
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
        log: Arc::new(StderrLog),
        events: Arc::new(RecordingEvents),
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

/// Build the pomodoro guest for wasm32-wasip2 if its component is stale or
/// missing, and return the .wasm path.
fn guest_component() -> PathBuf {
    let root = workspace_root();
    let manifest = root.join("apps/plugins/examples/pomodoro/Cargo.toml");
    let wasm = root
        .join("apps/plugins/examples/pomodoro/target/wasm32-wasip2/release/basalt_plugin_pomodoro.wasm");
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
            .expect("run cargo for the pomodoro guest");
        assert!(status.success(), "pomodoro guest build failed");
    }
    wasm
}

/// Lay out a temp plugins dir: `<dir>/basalt.pomodoro/` with the crate's real
/// manifest.json + the built component as `plugin.wasm`.
fn plugin_dir(wasm: &Path) -> (tempfile::TempDir, PathBuf) {
    let tmp = tempdir().expect("tempdir");
    let plugin = tmp.path().join("basalt.pomodoro");
    fs::create_dir_all(&plugin).expect("plugin dir");
    // Ship the guest's real manifest so the declared capabilities are the
    // ones the test exercises.
    let manifest = workspace_root().join("apps/plugins/examples/pomodoro/manifest.json");
    fs::copy(&manifest, plugin.join("manifest.json")).expect("copy manifest");
    fs::copy(wasm, plugin.join("plugin.wasm")).expect("copy component");
    let dir = tmp.path().to_path_buf();
    (tmp, dir)
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn boot_command_disable_enable_shutdown_round_trip() {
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
    assert_eq!(states.len(), 1, "exactly the pomodoro plugin");
    let info = &states[0];
    assert_eq!(info.id, "basalt.pomodoro");
    assert_eq!(info.status, PluginStatus::Loaded);
    assert!(info.capabilities.contains("storage:kv"));

    // init() registered three commands + one status bar through the ports.
    assert_eq!(
        rec.commands.lock().len(),
        4,
        "init registered pomodoro open/start/stop/reset"
    );
    assert!(rec
        .commands
        .lock()
        .iter()
        .any(|(id, _)| id == "pomodoro:start"));
    assert_eq!(rec.status_bars.lock().as_slice(), &["🍅 idle"]);
    // T1: init subscribed to the host's scheduler tick.
    assert_eq!(
        host.subscribers_of("tick:second"),
        vec!["basalt.pomodoro".to_string()]
    );

    // Route a command: the host resolves the owner from the contributions
    // recorded at init, then calls the guest's handle-command. The guest
    // persists its running state to storage and shows a notice.
    host.execute_command("pomodoro:start")
        .expect("host routes the command to the guest");

    let storage = rec.storage.lock();
    assert_eq!(storage.get("running").map(String::as_str), Some("1"));
    assert_eq!(storage.get("duration").map(String::as_str), Some("1500"));
    drop(storage);
    assert_eq!(rec.notices.lock().len(), 1, "start shows a notice");

    // T1: Event delivery — dispatch tick:second to subscribers. Pomodoro's
    // handle-event export decrements remaining from 1500 to 1499 in storage.
    host.dispatch_event("tick:second", "pomodoro");
    let storage = rec.storage.lock();
    assert_eq!(storage.get("remaining").map(String::as_str), Some("1499"));
    drop(storage);

    // Disable: deinit, detach contributions, drop subscriptions (T1 cleanup).
    let pomodoro = PluginId::from("basalt.pomodoro");
    host.disable(&pomodoro).expect("disable");
    assert_eq!(host.plugins()[0].status, PluginStatus::Disabled);
    assert!(host.subscribers_of("tick:second").is_empty());
    assert!(
        host.execute_command("pomodoro:start").is_err(),
        "contributions detached on disable"
    );

    // Enable: re-init from the cached component; contributions return.
    host.enable(&pomodoro).expect("enable");
    assert_eq!(host.plugins()[0].status, PluginStatus::Loaded);
    assert_eq!(
        host.subscribers_of("tick:second"),
        vec![PluginId::from("basalt.pomodoro")]
    );
    host.execute_command("pomodoro:start")
        .expect("command re-routed after enable");

    // Shutdown calls the guest's deinit export and must not trap.
    host.shutdown();
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn expired_epoch_rejects_boot_and_enable_with_full_cause() {
    let wasm = guest_component();
    let (_tmp, plugins_dir) = plugin_dir(&wasm);
    let rec = Arc::new(Recorder::default());
    let config = PluginConfig {
        epoch_deadline_ticks: 0,
        ..PluginConfig::default()
    };
    let mut host =
        PluginHost::boot(ctx(plugins_dir, &rec), &config).expect("boot isolates failure");
    let states = host.plugins();
    let PluginStatus::Failed { reason } = &states[0].status else {
        panic!("expired epoch must fail the plugin: {:?}", states[0].status);
    };
    assert!(reason.contains("wasm trap: interrupt"), "{reason}");

    let pomodoro = PluginId::from("basalt.pomodoro");
    let error = host
        .enable(&pomodoro)
        .expect_err("expired epoch rejects enable");
    assert!(
        error.to_string().contains("wasm trap: interrupt"),
        "{error}"
    );
    assert!(rec.commands.lock().is_empty());
    assert!(host.subscribers_of("tick:second").is_empty());
}
