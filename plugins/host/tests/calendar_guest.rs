//! End-to-end calendar guest test (ADR-057): boot the REAL
//! `basalt-plugin-calendar` guest and assert the custom-leaf contract —
//! `ui::register-leaf` lands in `PluginInfo.leaves` with the `calendar`
//! leaf type and `.ics` extension, the `open` command creates the skeleton
//! calendar, and a `create` mutate re-emits a snapshot containing the event.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use basalt_plugin_host::types::{
    EventsPort, NoopEditor, NoopMetadata, NoopNet, NoopSearch, PluginConfig, PluginContext,
    PluginId, PluginLeafInfo, PluginStatus, PromptPort, RegistryAdapter, StoragePort, VaultPort,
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
    events: Mutex<Vec<(String, String, String)>>,
    storage: Mutex<HashMap<String, String>>,
    files: Mutex<HashMap<String, String>>,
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
    fn show_notice(&self, _: &str, _: Option<u32>) {}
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

/// In-memory vault: files live in the recorder so writes are observable.
struct RecordingVault(Arc<Recorder>);

impl VaultPort for RecordingVault {
    fn read_note(&self, path: &str) -> std::result::Result<String, String> {
        self.0
            .files
            .lock()
            .get(path)
            .cloned()
            .ok_or_else(|| format!("missing file: {path}"))
    }
    fn list_notes(&self, dir: Option<&str>) -> Vec<String> {
        self.0
            .files
            .lock()
            .keys()
            .filter(|p| dir.is_none_or(|d| p.starts_with(d)))
            .cloned()
            .collect()
    }
    fn path_exists(&self, path: &str) -> bool {
        self.0.files.lock().contains_key(path)
    }
    fn write_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        self.0
            .files
            .lock()
            .insert(path.to_string(), content.to_string());
        Ok(())
    }
    fn create_note(&self, path: &str, content: &str) -> std::result::Result<(), String> {
        self.write_note(path, content)
    }
    fn delete_note(&self, path: &str) -> std::result::Result<(), String> {
        self.0.files.lock().remove(path);
        Ok(())
    }
    fn rename_note(&self, from_path: &str, to_path: &str) -> std::result::Result<(), String> {
        let content = self.read_note(from_path)?;
        self.0.files.lock().remove(from_path);
        self.write_note(to_path, &content)
    }
}

struct CancelPrompt;
impl PromptPort for CancelPrompt {
    fn request(&self, _: &str, _: Option<&str>) -> std::result::Result<String, String> {
        Err("cancelled".to_string())
    }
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

/// Context wired to the recording ports for one test. `vault_root` is a real
/// temp dir so `resolve_vault_path` succeeds; the recording vault itself
/// stays in-memory keyed by the resolved relative path.
fn ctx(plugins_dir: PathBuf, vault_root: PathBuf, rec: &Arc<Recorder>) -> Arc<PluginContext> {
    Arc::new(PluginContext {
        plugins_dir,
        vault_root,
        registry: Arc::new(RecordingRegistry(rec.clone())),
        vault: Arc::new(RecordingVault(rec.clone())),
        metadata: Arc::new(NoopMetadata),
        storage: Arc::new(RecordingStorage(rec.clone())),
        log: Arc::new(StderrLog),
        events: Arc::new(RecordingEvents(rec.clone())),
        editor: Arc::new(NoopEditor),
        search: Arc::new(NoopSearch),
        net: Arc::new(NoopNet),
        prompt: Arc::new(CancelPrompt),
    })
}

/// Root of the repo, from this crate's manifest dir.
fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("workspace root")
}

/// Build the calendar guest for wasm32-wasip2 if its component is stale or
/// missing, and return the .wasm path. Mirrors leaf_lab_guest.rs.
fn guest_component() -> PathBuf {
    let root = workspace_root();
    let manifest = root.join("plugins/examples/calendar/Cargo.toml");
    let wasm = root
        .join("plugins/examples/calendar/target/wasm32-wasip2/release/basalt_plugin_calendar.wasm");
    // Always rebuild: the guest is under active development and the test
    // asserts current behavior, not a stale artifact.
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
        .expect("run cargo for the calendar guest");
    assert!(status.success(), "calendar guest build failed");
    wasm
}

/// Lay out a temp plugins dir: `<dir>/basalt.calendar/` with the crate's real
/// manifest.json + the built component as `plugin.wasm`.
fn plugin_dir(wasm: &Path) -> (tempfile::TempDir, PathBuf) {
    let tmp = tempdir().expect("tempdir");
    let plugin = tmp.path().join("basalt.calendar");
    fs::create_dir_all(&plugin).expect("plugin dir");
    let manifest = workspace_root().join("plugins/examples/calendar/manifest.json");
    fs::copy(&manifest, plugin.join("manifest.json")).expect("copy manifest");
    fs::copy(wasm, plugin.join("plugin.wasm")).expect("copy component");
    let dir = tmp.path().to_path_buf();
    (tmp, dir)
}

const LEAF_TYPE: &str = "calendar";
const LEAF_CHANNEL: &str = "basalt.calendar:leaf:calendar";

#[test]
fn calendar_registers_leaf_creates_skeleton_and_cruds_events() {
    let wasm = guest_component();
    let (_tmp, plugins_dir) = plugin_dir(&wasm);
    let vault_tmp = tempdir().expect("vault tempdir");

    let rec = Arc::new(Recorder::default());
    let config = PluginConfig {
        epoch_deadline_ticks: 100,
        ..PluginConfig::default()
    };
    let mut host =
        PluginHost::boot(ctx(plugins_dir, vault_tmp.path().to_path_buf(), &rec), &config)
            .expect("boot should succeed");

    // Discovered + Loaded with the manifest's real capabilities.
    let states = host.plugins();
    assert_eq!(states.len(), 1, "exactly the calendar plugin");
    let info = &states[0];
    assert_eq!(info.id, "basalt.calendar");
    assert_eq!(info.status, PluginStatus::Loaded);
    assert!(info.capabilities.contains("vault:write"));

    // `ui::register-leaf` surfaced through the registry adapter AND the host
    // snapshot so the frontend can `leafRegistry.register` it.
    assert_eq!(
        rec.leaves.lock().as_slice(),
        &[LeafReg {
            leaf_type: LEAF_TYPE.to_string(),
            name: "Calendar".to_string(),
            extensions: vec![".ics".to_string()],
            icon: "calendar-month".to_string(),
        }]
    );
    assert_eq!(
        info.leaves,
        vec![PluginLeafInfo {
            leaf_type: LEAF_TYPE.to_string(),
            name: "Calendar".to_string(),
            extensions: vec![".ics".to_string()],
            icon: "calendar-month".to_string(),
            ui_dir: None,
        }]
    );

    // init registered two icon commands + subscribed to the mutate/request channels.
    assert_eq!(rec.commands.lock().len(), 2);
    let cmds = rec.commands.lock();
    assert!(cmds.iter().any(|(id, _)| id == "basalt.calendar:open"));
    assert!(cmds.iter().any(|(id, _)| id == "basalt.calendar:new-calendar"));
    drop(cmds);
    let icon_cmds: Vec<_> = host.plugins()[0]
        .commands
        .iter()
        .map(|c| (c.command_id.clone(), c.icon.clone()))
        .collect();
    assert!(icon_cmds.contains(&(
        "basalt.calendar:open".to_string(),
        "IconCalendarMonth".to_string()
    )));
    assert!(icon_cmds.contains(&(
        "basalt.calendar:new-calendar".to_string(),
        "IconCalendarPlus".to_string()
    )));
    assert_eq!(
        host.subscribers_of("basalt.calendar:ui:mutate"),
        vec![PluginId::from("basalt.calendar")]
    );

    // `open` creates the default calendar skeleton and opens the leaf.
    host.execute_command("basalt.calendar:open")
        .expect("host routes the command to the guest");
    assert!(
        rec.files.lock().contains_key("Calendars/Personal.ics"),
        "open creates the skeleton calendar"
    );
    assert_eq!(
        rec.open_leafs.lock().as_slice(),
        &[("basalt.calendar".to_string(), LEAF_TYPE.to_string())]
    );

    // Mutate through the webview channel: create → re-emit shows the event.
    let create = serde_json::json!({
        "op": "create",
        "title": "Team sync",
        "start": "2026-09-26T10:00:00",
        "end": "2026-09-26T11:00:00",
    });
    host.dispatch_event(
        "basalt.calendar:ui:mutate",
        &serde_json::to_string(&create).unwrap(),
    );
    let events = rec.events.lock();
    let (_, name, payload) = events.last().cloned().expect("mutate re-emits snapshot");
    assert_eq!(name, LEAF_CHANNEL);
    let snap: serde_json::Value = serde_json::from_str(&payload).expect("JSON payload");
    assert_eq!(snap["path"], "Calendars/Personal.ics");
    assert_eq!(snap["events"][0]["title"], "Team sync");
    drop(events);

    // Disable detaches the leaf and subscriptions (ADR-057 lifecycle).
    let calendar = PluginId::from("basalt.calendar");
    host.disable(&calendar).expect("disable");
    assert_eq!(host.plugins()[0].status, PluginStatus::Disabled);
    assert!(host.subscribers_of("basalt.calendar:ui:mutate").is_empty());
    assert!(
        host.plugins()[0].leaves.is_empty(),
        "leaves detached on disable"
    );

    host.shutdown();
}
