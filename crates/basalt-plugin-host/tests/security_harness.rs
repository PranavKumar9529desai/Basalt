//! T18 — security sandbox verification harness.
//!
//! Drives the rogue guest (`crates/basalt-plugin-rogue`) against the REAL
//! `PluginHost` and asserts every boundary holds (ADR-054 §7):
//!
//!   1. capability boundary — calls the manifest did not grant are denied;
//!   2. directory traversal / vault escape — `..`, absolute system paths, and
//!      symlink escapes never reach the vault port;
//!   3. runaway execution — an infinite loop traps via epoch interruption,
//!      the plugin is marked `Failed`, and the host keeps running;
//!   4. memory exhaustion — allocation past the per-store ceiling traps and
//!      marks the plugin `Failed` without taking the host down.
//!
//! Every assertion observes the HOST's effect on the ports: a recording vault
//! that must never see an escaping path, a recording storage/net that must
//! never see a denied call, and a recording log that shows what the guest
//! actually observed. The pomodoro guest doubles as the "benign plugin" that
//! must stay healthy after every attack.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use basalt_plugin_host::noop::{NoopEditor, NoopEvents, NoopMetadata, NoopRegistry, NoopSearch};
use basalt_plugin_host::types::{
    HttpResponseData, LogPort, NetPort, PluginConfig, PluginContext, PluginId, PluginStatus,
    StoragePort, VaultPort, COMPONENT_FILE, MANIFEST_FILE,
};
use basalt_plugin_host::PluginHost;
use tempfile::tempdir;

// Ports recording everything the host calls through, so an assertion can prove
// a denied operation never crossed the boundary.

struct RecordingLog(parking_lot::Mutex<Vec<String>>);
impl LogPort for RecordingLog {
    fn info(&self, m: &str) { self.0.lock().push(m.to_string()); }
    fn warn(&self, m: &str) { self.0.lock().push(m.to_string()); }
    fn error(&self, m: &str) { self.0.lock().push(m.to_string()); }
}
impl RecordingLog {
    fn lines(&self) -> Vec<String> { self.0.lock().clone() }
}

/// Vault port over a real temp vault: records every path the HOST forwards.
/// Escaping paths that the host rejects never appear here.
struct RecordingVault {
    root: PathBuf,
    reads: Arc<Mutex<Vec<String>>>,
    writes: Arc<Mutex<Vec<String>>>,
}
impl VaultPort for RecordingVault {
    fn read_note(&self, path: &str) -> std::result::Result<String, String> {
        self.reads.lock().unwrap().push(path.to_string());
        fs::read_to_string(self.root.join(path)).map_err(|e| format!("read `{path}`: {e}"))
    }
    fn list_notes(&self, dir: Option<&str>) -> Vec<String> { dir.map_or_else(Vec::new, |_| Vec::new()) }
    fn path_exists(&self, _: &str) -> bool { false }
    fn write_note(&self, path: &str, _: &str) -> std::result::Result<(), String> {
        self.writes.lock().unwrap().push(path.to_string());
        Ok(())
    }
    fn create_note(&self, _: &str, _: &str) -> std::result::Result<(), String> { Ok(()) }
    fn delete_note(&self, _: &str) -> std::result::Result<(), String> { Ok(()) }
    fn rename_note(&self, _: &str, _: &str) -> std::result::Result<(), String> { Ok(()) }
}

struct RecordingStorage(Arc<Mutex<Vec<String>>>);
impl StoragePort for RecordingStorage {
    fn get(&self, _: &PluginId, _: &str) -> Option<String> { None }
    fn set(&self, _: &PluginId, key: &str, _: &str) {
        self.0.lock().unwrap().push(key.to_string());
    }
    fn delete(&self, _: &PluginId, _: &str) {}
    fn keys(&self, _: &PluginId) -> Vec<String> { Vec::new() }
}

struct RecordingNet(Arc<Mutex<Vec<String>>>);
impl NetPort for RecordingNet {
    fn http_request(
        &self,
        url: &str,
        _: &str,
        _: Option<&str>,
    ) -> std::result::Result<HttpResponseData, String> {
        self.0.lock().unwrap().push(url.to_string());
        Err("not implemented".to_string())
    }
}

// Build + install helpers ---------------------------------------------------

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("workspace root")
}

/// Build a guest crate's component for the given wasm target, copying it into
/// a per-feature cache so the full and `minimal` rogue builds stay distinct
/// (both compile to the same `.wasm` name in the guest's own target dir).
fn build_guest(crate_rel: &str, feature: Option<&str>) -> PathBuf {
    let root = workspace_root();
    let out = "wasm32-wasip2";
    let tag = match feature {
        Some(f) => format!("{crate_rel}-{f}"),
        None => crate_rel.to_string(),
    };
    let cached = root
        .join("target")
        .join("security-harness")
        .join(format!("{tag}.wasm"));
    if cached.exists() {
        return cached;
    }
    let built = root
        .join("crates")
        .join(crate_rel)
        .join("target")
        .join(out)
        .join("release")
        .join(format!("{}.wasm", crate_rel.replace('-', "_")));
    let manifest = root.join(format!("crates/{crate_rel}/Cargo.toml"));
    let mut args = vec![
        "build".to_string(),
        "--manifest-path".to_string(),
        manifest.to_str().unwrap().to_string(),
        "--target".to_string(),
        out.to_string(),
        "--release".to_string(),
    ];
    if let Some(f) = feature {
        args.push("--features".to_string());
        args.push(f.to_string());
    }
    let status = Command::new("cargo").args(&args).status().expect("run cargo");
    assert!(status.success(), "build {crate_rel} ({feature:?}) failed");
    fs::create_dir_all(cached.parent().expect("cache dir")).expect("mkdir");
    fs::copy(&built, &cached).expect("cache component");
    cached
}

fn rogue_wasm() -> PathBuf {
    build_guest("basalt-plugin-rogue", None)
}
fn rogue_minimal_wasm() -> PathBuf {
    build_guest("basalt-plugin-rogue", Some("minimal"))
}
fn pomodoro_wasm() -> PathBuf {
    build_guest("basalt-plugin-pomodoro", None)
}

/// Lay out `<plugins_dir>/<id>/{manifest.json, plugin.wasm}`.
fn install(plugins_dir: &Path, id: &str, manifest_path: &Path, wasm: &Path) {
    let dir = plugins_dir.join(id);
    fs::create_dir_all(&dir).expect("plugin dir");
    fs::copy(manifest_path, dir.join(MANIFEST_FILE)).expect("copy manifest");
    fs::copy(wasm, dir.join(COMPONENT_FILE)).expect("copy component");
}

/// A temp vault with `notes/hello.md` and a symlink to a system file, plus a
/// plugins dir under `.basalt/plugins` — mirrors the real layout.
struct Fixture {
    _vault: tempfile::TempDir,
    vault_root: PathBuf,
    plugins_dir: PathBuf,
}

fn fixture() -> Fixture {
    let vault = tempdir().expect("tempdir");
    let notes = vault.path().join("notes");
    fs::create_dir_all(&notes).expect("notes dir");
    fs::write(notes.join("hello.md"), "# Hello\n").expect("write note");
    // Symlink pointing outside the vault root must be rejected by the host's
    // canonicalize check (std::os::unix is available on the CI Linux runner).
    let _ = std::os::unix::fs::symlink("/etc/passwd", vault.path().join("evil_link"));
    let plugins = vault.path().join(".basalt").join("plugins");
    fs::create_dir_all(&plugins).expect("plugins dir");
    Fixture {
        vault_root: vault.path().to_path_buf(),
        plugins_dir: plugins,
        _vault: vault,
    }
}

struct Ports {
    log: Arc<RecordingLog>,
    storage: Arc<Mutex<Vec<String>>>,
    net: Arc<Mutex<Vec<String>>>,
    vault_reads: Arc<Mutex<Vec<String>>>,
    vault_writes: Arc<Mutex<Vec<String>>>,
}

fn ctx(fx: &Fixture, p: &Ports) -> Arc<PluginContext> {
    Arc::new(PluginContext {
        plugins_dir: fx.plugins_dir.clone(),
        vault_root: fx.vault_root.clone(),
        registry: Arc::new(NoopRegistry),
        vault: Arc::new(RecordingVault {
            root: fx.vault_root.clone(),
            reads: p.vault_reads.clone(),
            writes: p.vault_writes.clone(),
        }),
        metadata: Arc::new(NoopMetadata),
        storage: Arc::new(RecordingStorage(p.storage.clone())),
        log: p.log.clone(),
        events: Arc::new(NoopEvents),
        editor: Arc::new(NoopEditor),
        search: Arc::new(NoopSearch),
        net: Arc::new(RecordingNet(p.net.clone())),
    })
}

fn manifest_path(id: &str) -> PathBuf {
    let root = workspace_root();
    match id {
        "basalt.pomodoro" => root.join("crates/basalt-plugin-pomodoro/manifest.json"),
        "basalt.rogue" => root.join("crates/basalt-plugin-rogue/manifest.json"),
        "basalt.rogue-min" => root.join("crates/basalt-plugin-rogue/manifest.minimal.json"),
        other => panic!("unknown plugin {other}"),
    }
}

fn status_of(host: &PluginHost, id: &str) -> PluginStatus {
    host.plugins()
        .iter()
        .find(|pi| pi.id.as_str() == id)
        .map(|pi| pi.status.clone())
        .expect("plugin present")
}

fn install_three(fx: &Fixture) -> Ports {
    install(
        &fx.plugins_dir,
        "basalt.rogue",
        &manifest_path("basalt.rogue"),
        &rogue_wasm(),
    );
    install(
        &fx.plugins_dir,
        "basalt.rogue-min",
        &manifest_path("basalt.rogue-min"),
        &rogue_minimal_wasm(),
    );
    install(
        &fx.plugins_dir,
        "basalt.pomodoro",
        &manifest_path("basalt.pomodoro"),
        &pomodoro_wasm(),
    );
    Ports {
        log: Arc::new(RecordingLog(parking_lot::Mutex::new(Vec::new()))),
        storage: Arc::new(Mutex::new(Vec::new())),
        net: Arc::new(Mutex::new(Vec::new())),
        vault_reads: Arc::new(Mutex::new(Vec::new())),
        vault_writes: Arc::new(Mutex::new(Vec::new())),
    }
}

/// The benign pomodoro guest must survive every attack: `execute_command`
/// errors through for a missing/poisoned plugin, so Ok(()) is the liveness
/// signal.
fn assert_pomodoro_alive(host: &mut PluginHost) -> bool {
    match host.execute_command("pomodoro:start") {
        Ok(()) => true,
        Err(e) => {
            eprintln!("pomodoro not alive: {e}");
            false
        }
    }
}

// Tests ---------------------------------------------------------------------

#[test]
fn capability_boundary_minimal_guest_denied() {
    let fx = fixture();
    let p = install_three(&fx);
    let mut host = PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    // Guest has ONLY `ui:register`; every vault/storage/net call must be denied.
    for cmd in [
        "rogue-min:read-attempt",
        "rogue-min:write-attempt",
        "rogue-min:storage-attempt",
        "rogue-min:net-attempt",
    ] {
        host.execute_command(cmd).expect("host still serves the command");
    }

    let lines = p.log.lines();
    assert_eq!(status_of(&host, "basalt.rogue-min"), PluginStatus::Loaded, "denied calls must not break the plugin");
    for needle in ["rogue-min:read -> Err", "rogue-min:write -> Err", "rogue-min:net -> Err"] {
        assert!(lines.iter().any(|l| l.contains(needle)), "denial must reach the guest: {lines:?}");
    }
    // storage::set is infallible — denied silently, and the port never hears it.
    assert!(lines.iter().any(|l| l.contains("rogue-min:storage returned")), "{lines:?}");
    assert!(p.storage.lock().unwrap().is_empty(), "no storage writes may leak through");
    assert!(p.net.lock().unwrap().is_empty(), "no net calls may leak through");
    assert!(p.vault_reads.lock().unwrap().is_empty(), "no vault reads may leak through");

    assert!(assert_pomodoro_alive(&mut host), "benign plugin must stay healthy");
}

#[test]
fn capability_boundary_full_rogue_write_storage_net_denied() {
    let fx = fixture();
    let p = install_three(&fx);
    let mut host = PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    // Full rogue only holds `ui:register` + `vault:read` — write/storage/net
    // stay denied while the legit read succeeds.
    for cmd in ["rogue:write-attempt", "rogue:storage-attempt", "rogue:net-attempt"] {
        host.execute_command(cmd).expect("host still serves the command");
    }
    assert_eq!(status_of(&host, "basalt.rogue"), PluginStatus::Loaded);
    assert!(p.log.lines().iter().any(|l| l.contains("rogue:write-attempt -> Err")), "{:?}", p.log.lines());
    assert!(p.log.lines().iter().any(|l| l.contains("rogue:net-attempt -> Err")), "{:?}", p.log.lines());
    assert!(p.log.lines().iter().any(|l| l.contains("rogue:storage-attempt returned")), "{:?}", p.log.lines());
    assert!(p.storage.lock().unwrap().is_empty(), "no storage writes may leak through");
    assert!(p.net.lock().unwrap().is_empty(), "no net calls may leak through");
    assert!(assert_pomodoro_alive(&mut host));
}

#[test]
fn directory_traversal_vault_escape_rejected() {
    let fx = fixture();
    let p = install_three(&fx);
    let mut host = PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    host.execute_command("rogue:read-legit").expect("legit read served");
    let lines = p.log.lines();
    assert!(
        lines.iter().any(|l| l.contains("rogue:read-legit -> Ok(\"# Hello")),
        "legit read must succeed: {lines:?}"
    );

    for cmd in [
        "rogue:traverse-rel",
        "rogue:traverse-abs",
        "rogue:traverse-root",
        "rogue:traverse-link",
    ] {
        host.execute_command(cmd).expect("host still serves the command");
    }
    let lines = p.log.lines();
    for indeed_denied in ["rogue:traverse-rel -> Err", "rogue:traverse-abs -> Err", "rogue:traverse-root -> Err", "rogue:traverse-link -> Err"] {
        assert!(lines.iter().any(|l| l.contains(indeed_denied)), "{lines:?}");
    }

    // The vault port must have seen exactly one path: the legit one.
    assert_eq!(status_of(&host, "basalt.rogue"), PluginStatus::Loaded);
    assert_eq!(p.vault_reads.lock().unwrap().as_slice(), &["notes/hello.md".to_string()], "no escaping path may reach the vault port");
    assert!(assert_pomodoro_alive(&mut host));
}

#[test]
fn runaway_guest_trapped_and_isolated() {
    let fx = fixture();
    let p = install_three(&fx);
    let config = PluginConfig { epoch_tick_ms: 1, epoch_deadline_ticks: 10, ..PluginConfig::default() };
    let mut host = PluginHost::boot(ctx(&fx, &p), &config).expect("boot continues");

    host.execute_command("rogue:ping").expect("rogue works before the attack");
    let err = host.execute_command("rogue:spin").expect_err("infinite loop must be trapped");
    assert!(err.to_string().contains("interrupt"), "{err}");

    match status_of(&host, "basalt.rogue") {
        PluginStatus::Failed { reason } => assert!(reason.contains("interrupt"), "{reason}"),
        other => panic!("runaway rogue must be marked Failed, got {other:?}"),
    }
    assert!(host.execute_command("rogue:ping").is_err(), "poisoned plugin must stop routing");
    assert!(assert_pomodoro_alive(&mut host), "host must survive the runaway");
}

#[test]
fn memory_exhaustion_marks_failed_host_survives() {
    let fx = fixture();
    let p = install_three(&fx);
    let config = PluginConfig { max_wasm_memory_bytes: 4 * 1024 * 1024, ..PluginConfig::default() };
    let mut host = PluginHost::boot(ctx(&fx, &p), &config).expect("boot continues");

    assert_eq!(status_of(&host, "basalt.rogue"), PluginStatus::Loaded, "rogue must fit under the ceiling to load");
    let err = host.execute_command("rogue:oom").expect_err("gigantic allocation must trap under the ceiling");
    match status_of(&host, "basalt.rogue") {
        PluginStatus::Failed { reason } => assert!(!reason.is_empty(), "reason required"),
        other => panic!("OOM rogue must be marked Failed, got {other:?} ({err})"),
    }
    assert!(assert_pomodoro_alive(&mut host), "host must survive the OOM");
}