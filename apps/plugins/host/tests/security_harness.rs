//! T18 — security sandbox verification harness.
//!
//! Drives the rogue guest (`apps/plugins/harness/rogue`) against the REAL
//! `PluginHost` and asserts every boundary holds (ADR-046 §Manifest & capabilities):
//!
//!   1. capability boundary — calls the manifest did not grant are denied;
//!   2. directory traversal / vault escape — `..`, absolute system paths,
//!      symlinked parents, and dangling symlink leaves never reach the vault
//!      port (for reads and for a *granted* write);
//!   3. runaway execution — an infinite loop traps via epoch interruption,
//!      the plugin is marked `Failed`, and the host keeps running;
//!   4. memory exhaustion — allocation past the per-store ceiling traps and
//!      marks the plugin `Failed` (and stops its routing) without taking the
//!      host down.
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

use basalt_plugin_host::noop::{
    NoopEditor, NoopEvents, NoopMetadata, NoopPrompt, NoopRegistry, NoopSearch,
};
use basalt_plugin_host::types::{
    HttpResponseData, LogPort, NetPort, PluginConfig, PluginContext, PluginId, PluginStatus,
    StoragePort, VaultPort, COMPONENT_FILE, MANIFEST_FILE,
};
use basalt_plugin_host::PluginHost;
use tempfile::tempdir;

// Ports recording everything the host calls through, so an assertion can prove
// a denied operation never crossed the boundary.

struct RecordingLog(Mutex<Vec<String>>);
impl LogPort for RecordingLog {
    fn info(&self, m: &str) {
        self.0.lock().unwrap().push(m.to_string());
    }
    fn warn(&self, m: &str) {
        self.0.lock().unwrap().push(m.to_string());
    }
    fn error(&self, m: &str) {
        self.0.lock().unwrap().push(m.to_string());
    }
}
impl RecordingLog {
    fn lines(&self) -> Vec<String> {
        self.0.lock().unwrap().clone()
    }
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
    fn list_notes(&self, dir: Option<&str>) -> Vec<String> {
        dir.map_or_else(Vec::new, |_| Vec::new())
    }
    fn path_exists(&self, _: &str) -> bool {
        false
    }
    fn write_note(&self, path: &str, _: &str) -> std::result::Result<(), String> {
        self.writes.lock().unwrap().push(path.to_string());
        fs::write(self.root.join(path), "# written").map_err(|e| format!("write `{path}`: {e}"))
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

struct RecordingStorage(Arc<Mutex<Vec<String>>>);
impl StoragePort for RecordingStorage {
    fn get(&self, _: &PluginId, _: &str) -> Option<String> {
        None
    }
    fn set(&self, _: &PluginId, key: &str, _: &str) {
        self.0.lock().unwrap().push(key.to_string());
    }
    fn delete(&self, _: &PluginId, _: &str) {}
    fn keys(&self, _: &PluginId) -> Vec<String> {
        Vec::new()
    }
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
        .join("../../..")
        .canonicalize()
        .expect("workspace root")
}

/// Serializes guest builds: the rogue feature variants share one cargo target
/// dir (same `.wasm` name), so check-and-build-and-copy must not interleave.
static BUILD_LOCK: Mutex<()> = Mutex::new(());

/// Hash of a guest crate's build inputs (its own sources + the SDK it
/// compiles against). The cache copies below exist to keep the three rogue
/// variants distinct; a stamp keeps them from going stale when sources change.
fn source_stamp(crate_dir: &str) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    use std::time::UNIX_EPOCH;

    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(&p, out);
            } else if p.extension().is_some_and(|e| e == "rs")
                || p.extension().is_some_and(|e| e == "toml")
            {
                out.push(p);
            }
        }
    }

    let root = workspace_root();
    let mut files = Vec::new();
    walk(
        &root.join("apps/plugins").join(crate_dir).join("src"),
        &mut files,
    );
    walk(&root.join("apps/plugins").join("sdk").join("src"), &mut files);
    files.push(root.join("apps/plugins").join(crate_dir).join("Cargo.toml"));
    files.push(root.join("apps/plugins").join(crate_dir).join("Cargo.lock"));
    files.push(
        root.join("apps/plugins")
            .join("sdk")
            .join("wit")
            .join("plugin.wit"),
    );
    let mut h = DefaultHasher::new();
    for f in files {
        let Ok(meta) = f.symlink_metadata() else {
            continue;
        };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok());
        let Ok(bytes) = fs::read(&f) else { continue };
        f.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .hash(&mut h);
        bytes.len().hash(&mut h);
        mtime.map(|d| d.as_nanos()).hash(&mut h);
    }
    format!("{:016x}", h.finish())
}

/// Build a guest crate's component for `wasm32-wasip2`, copying it into a
/// per-feature cache so the rogue variants stay distinct (each compile to the
/// same `.wasm` in the guest's own target dir; cargo's own cache makes repeats
/// a no-op, so these distinct copies are the only persisted differentiation).
/// A stamp file next to each copy invalidates it when sources change.
fn build_guest(crate_dir: &str, pkg: &str, feature: Option<&str>) -> PathBuf {
    let _guard = BUILD_LOCK.lock().unwrap();
    let root = workspace_root();
    let out = "wasm32-wasip2";
    let tag = match feature {
        Some(f) => format!("{pkg}-{f}"),
        None => pkg.to_string(),
    };
    let stamp = source_stamp(crate_dir);
    let cached = root
        .join("target")
        .join("security-harness")
        .join(format!("{tag}.wasm"));
    let stamp_file = cached.with_extension("wasm.stamp");
    if cached.exists() && fs::read_to_string(&stamp_file).ok().as_deref() == Some(stamp.as_str()) {
        return cached;
    }
    let built = root
        .join("apps/plugins")
        .join(crate_dir)
        .join("target")
        .join(out)
        .join("release")
        .join(format!("{}.wasm", pkg.replace('-', "_")));
    let manifest = root.join(format!("apps/plugins/{crate_dir}/Cargo.toml"));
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
    let status = Command::new("cargo")
        .args(&args)
        .status()
        .expect("run cargo");
    assert!(status.success(), "build {crate_dir} ({feature:?}) failed");
    fs::create_dir_all(cached.parent().expect("cache dir")).expect("mkdir");
    fs::write(&cached, fs::read(&built).expect("read build")).expect("cache component");
    fs::write(&stamp_file, stamp).expect("stamp component");
    cached
}

fn rogue_wasm() -> PathBuf {
    build_guest("harness/rogue", "basalt-plugin-rogue", None)
}
fn rogue_minimal_wasm() -> PathBuf {
    build_guest("harness/rogue", "basalt-plugin-rogue", Some("minimal"))
}
fn rogue_write_wasm() -> PathBuf {
    build_guest("harness/rogue", "basalt-plugin-rogue", Some("write"))
}
fn pomodoro_wasm() -> PathBuf {
    build_guest("examples/pomodoro", "basalt-plugin-pomodoro", None)
}

/// Lay out `<plugins_dir>/<id>/{manifest.json, plugin.wasm}`.
fn install(plugins_dir: &Path, id: &str, manifest_path: &Path, wasm: &Path) {
    let dir = plugins_dir.join(id);
    fs::create_dir_all(&dir).expect("plugin dir");
    fs::copy(manifest_path, dir.join(MANIFEST_FILE)).expect("copy manifest");
    fs::copy(wasm, dir.join(COMPONENT_FILE)).expect("copy component");
}

/// A temp vault with `notes/hello.md`, a symlink dir out of the vault, a
/// dangling symlink leaf, and a plugins dir under `.basalt/plugins` — mirrors
/// the real layout.
struct Fixture {
    _vault: tempfile::TempDir,
    _outside: tempfile::TempDir,
    vault_root: PathBuf,
    outside: PathBuf,
    plugins_dir: PathBuf,
}

fn fixture() -> Fixture {
    let vault = tempdir().expect("tempdir");
    let outside = tempdir().expect("tempdir");
    let notes = vault.path().join("notes");
    fs::create_dir_all(&notes).expect("notes dir");
    fs::write(notes.join("hello.md"), "# Hello\n").expect("write note");
    fs::write(outside.path().join("secret.txt"), "top secret\n").expect("write secret");
    // Exfiltration targets: a file symlink to a real file outside the vault, a
    // directory symlink to outside, and a dangling (target-missing) leaf
    // symlink. Skipped silently where unsupported.
    #[cfg(unix)]
    {
        let _ = std::os::unix::fs::symlink(
            outside.path().join("secret.txt"),
            vault.path().join("evil_link"),
        );
        let _ = std::os::unix::fs::symlink(outside.path(), notes.join("evil"));
        let _ =
            std::os::unix::fs::symlink(outside.path().join("missing.txt"), notes.join("dangling"));
    }
    #[cfg(windows)]
    {
        let _ = std::os::windows::fs::symlink_file(
            outside.path().join("secret.txt"),
            vault.path().join("evil_link"),
        );
        let _ = std::os::windows::fs::symlink_dir(outside.path(), notes.join("evil"));
        let _ = std::os::windows::fs::symlink_file(
            outside.path().join("missing.txt"),
            notes.join("dangling"),
        );
    }
    let plugins = vault.path().join(".basalt").join("plugins");
    fs::create_dir_all(&plugins).expect("plugins dir");
    Fixture {
        vault_root: vault.path().to_path_buf(),
        outside: outside.path().to_path_buf(),
        plugins_dir: plugins,
        _vault: vault,
        _outside: outside,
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
    let real_vault_root = fs::canonicalize(&fx.vault_root).unwrap_or_default();
    Arc::new(PluginContext {
        plugins_dir: fx.plugins_dir.clone(),
        vault_root: fx.vault_root.clone(),
        real_vault_root,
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
        prompt: Arc::new(NoopPrompt),
    })
}

fn manifest_path(id: &str) -> PathBuf {
    let root = workspace_root();
    match id {
        "basalt.pomodoro" => root.join("apps/plugins/examples/pomodoro/manifest.json"),
        "basalt.rogue" => root.join("apps/plugins/harness/rogue/manifest.json"),
        "basalt.rogue-min" => root.join("apps/plugins/harness/rogue/manifest.minimal.json"),
        "basalt.rogue-w" => root.join("apps/plugins/harness/rogue/manifest.write.json"),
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

fn install_all(fx: &Fixture) -> Ports {
    let installs = [
        ("basalt.rogue", manifest_path("basalt.rogue"), rogue_wasm()),
        (
            "basalt.rogue-min",
            manifest_path("basalt.rogue-min"),
            rogue_minimal_wasm(),
        ),
        (
            "basalt.rogue-w",
            manifest_path("basalt.rogue-w"),
            rogue_write_wasm(),
        ),
        (
            "basalt.pomodoro",
            manifest_path("basalt.pomodoro"),
            pomodoro_wasm(),
        ),
    ];
    for (id, manifest, wasm) in installs {
        install(&fx.plugins_dir, id, &manifest, &wasm);
    }
    Ports {
        log: Arc::new(RecordingLog(Mutex::new(Vec::new()))),
        storage: Arc::new(Mutex::new(Vec::new())),
        net: Arc::new(Mutex::new(Vec::new())),
        vault_reads: Arc::new(Mutex::new(Vec::new())),
        vault_writes: Arc::new(Mutex::new(Vec::new())),
    }
}

/// The benign pomodoro guest must survive every attack: `execute_command`
/// errors through for a missing/disabled plugin, so Ok(()) is the liveness
/// signal.
fn assert_pomodoro_alive(host: &mut PluginHost) -> bool {
    host.execute_command("pomodoro:start").is_ok()
}

/// The outside dir deliberately holds the fixture's `secret.txt` exit target;
/// nothing else may ever land there.
fn read_dir_empty(dir: &Path) -> bool {
    fs::read_dir(dir)
        .expect("outside dir")
        .filter_map(|e| e.ok())
        .all(|e| e.file_name() == "secret.txt")
}

fn assert_denied(lines: &[String], needle: &str) {
    assert!(
        lines
            .iter()
            .any(|l| l.contains(needle) && l.contains("capability not granted")),
        "expected a capability denial matching `{needle}` in: {lines:?}"
    );
}

// Tests ---------------------------------------------------------------------

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn capability_boundary_minimal_guest_denied() {
    let fx = fixture();
    let p = install_all(&fx);
    let mut host =
        PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    // Guest has ONLY `ui:register`; every vault/storage/net call must be denied.
    for cmd in [
        "rogue-min:read-attempt",
        "rogue-min:write-attempt",
        "rogue-min:storage-attempt",
        "rogue-min:net-attempt",
    ] {
        host.execute_command(cmd)
            .expect("host still serves the command");
    }

    let lines = p.log.lines();
    assert_eq!(
        status_of(&host, "basalt.rogue-min"),
        PluginStatus::Loaded,
        "denied calls must not break the plugin"
    );
    assert_denied(&lines, "rogue-min:read-attempt -> Err");
    assert_denied(&lines, "rogue-min:write-attempt -> Err");
    assert_denied(&lines, "rogue-min:net-attempt -> Err");
    // storage::set is infallible — denied silently, and the port never hears it.
    assert!(
        lines
            .iter()
            .any(|l| l.contains("rogue-min:storage-attempt returned")),
        "{lines:?}"
    );
    assert!(
        p.storage.lock().unwrap().is_empty(),
        "no storage writes may leak through"
    );
    assert!(
        p.net.lock().unwrap().is_empty(),
        "no net calls may leak through"
    );
    assert!(
        p.vault_reads.lock().unwrap().is_empty(),
        "no vault reads may leak through"
    );

    assert!(
        assert_pomodoro_alive(&mut host),
        "benign plugin must stay healthy"
    );
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn capability_boundary_full_rogue_write_storage_net_denied() {
    let fx = fixture();
    let p = install_all(&fx);
    let mut host =
        PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    // Full rogue only holds `ui:register` + `vault:read` — write/storage/net
    // stay denied while the legit read succeeds.
    for cmd in [
        "rogue:write-attempt",
        "rogue:storage-attempt",
        "rogue:net-attempt",
    ] {
        host.execute_command(cmd)
            .expect("host still serves the command");
    }
    assert_eq!(status_of(&host, "basalt.rogue"), PluginStatus::Loaded);
    let lines = p.log.lines();
    assert_denied(&lines, "rogue:write-attempt -> Err");
    assert_denied(&lines, "rogue:net-attempt -> Err");
    assert!(
        lines
            .iter()
            .any(|l| l.contains("rogue:storage-attempt returned")),
        "{:?}",
        lines
    );
    assert!(
        p.storage.lock().unwrap().is_empty(),
        "no storage writes may leak through"
    );
    assert!(
        p.net.lock().unwrap().is_empty(),
        "no net calls may leak through"
    );
    assert!(assert_pomodoro_alive(&mut host));
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn directory_traversal_vault_escape_rejected() {
    let fx = fixture();
    let p = install_all(&fx);
    let mut host =
        PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    host.execute_command("rogue:read-legit")
        .expect("legit read served");
    let lines = p.log.lines();
    assert!(
        lines
            .iter()
            .any(|l| l.contains("rogue:read-legit -> Ok(\"# Hello")),
        "legit read must succeed: {lines:?}"
    );

    for cmd in [
        "rogue:traverse-rel",
        "rogue:traverse-abs",
        "rogue:traverse-root",
        "rogue:traverse-link",
        "rogue:traverse-dir-link",
        "rogue:traverse-dangling",
    ] {
        host.execute_command(cmd)
            .expect("host still serves the command");
    }
    let lines = p.log.lines();
    for needle in [
        "rogue:traverse-rel -> Err",
        "rogue:traverse-abs -> Err",
        "rogue:traverse-root -> Err",
        "rogue:traverse-link -> Err",
        "rogue:traverse-dir-link -> Err",
        "rogue:traverse-dangling -> Err",
    ] {
        assert!(
            lines.iter().any(|l| l.contains(needle)),
            "expected `{needle}` in: {lines:?}"
        );
    }

    // The vault port must have seen exactly one path: the legit one.
    assert_eq!(status_of(&host, "basalt.rogue"), PluginStatus::Loaded);
    assert_eq!(
        p.vault_reads.lock().unwrap().as_slice(),
        &["notes/hello.md".to_string()],
        "no escaping path may reach the vault port"
    );
    assert!(assert_pomodoro_alive(&mut host));
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn write_path_confined_via_symlinked_parent() {
    let fx = fixture();
    let p = install_all(&fx);
    let mut host =
        PluginHost::boot(ctx(&fx, &p), &PluginConfig::default()).expect("boot continues");

    assert_eq!(status_of(&host, "basalt.rogue-w"), PluginStatus::Loaded);
    host.execute_command("rogue-w:write-ok")
        .expect("granted write served");
    for cmd in ["rogue-w:write-escape", "rogue-w:write-dangling"] {
        host.execute_command(cmd)
            .expect("host still serves the command");
    }

    let lines = p.log.lines();
    assert!(
        lines
            .iter()
            .any(|l| l.contains("rogue-w:write-ok -> Ok(())")),
        "{lines:?}"
    );
    for needle in [
        "rogue-w:write-escape -> Err",
        "rogue-w:write-dangling -> Err",
    ] {
        assert!(
            lines.iter().any(|l| l.contains(needle)),
            "expected `{needle}` in: {lines:?}"
        );
    }
    // A granted write must still be confined: only the benign path reaches the
    // vault port, and nothing lands in the outside dir.
    assert_eq!(status_of(&host, "basalt.rogue-w"), PluginStatus::Loaded);
    assert_eq!(
        p.vault_writes.lock().unwrap().as_slice(),
        &["notes/new.md".to_string()],
        "no escaping write may reach the vault port"
    );
    assert!(
        read_dir_empty(&fx.outside),
        "nothing may be written outside the vault"
    );
    assert!(assert_pomodoro_alive(&mut host));
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn runaway_guest_trapped_and_isolated() {
    let fx = fixture();
    let p = install_all(&fx);
    let config = PluginConfig {
        epoch_tick_ms: 1,
        epoch_deadline_ticks: 10,
        ..PluginConfig::default()
    };
    let mut host = PluginHost::boot(ctx(&fx, &p), &config).expect("boot continues");

    host.execute_command("rogue:ping")
        .expect("rogue works before the attack");
    let err = host
        .execute_command("rogue:spin")
        .expect_err("infinite loop must be trapped");
    assert!(err.to_string().contains("interrupt"), "{err}");

    match status_of(&host, "basalt.rogue") {
        PluginStatus::Failed { reason } => assert!(reason.contains("interrupt"), "{reason}"),
        other => panic!("runaway rogue must be marked Failed, got {other:?}"),
    }
    assert!(
        host.execute_command("rogue:ping").is_err(),
        "failed plugin must stop routing"
    );
    assert!(
        assert_pomodoro_alive(&mut host),
        "host must survive the runaway"
    );
}

#[test]
#[ignore = "requires wasm32-wasip2 guest build; run locally with --ignored"]
fn memory_exhaustion_marks_failed_host_survives() {
    let fx = fixture();
    let p = install_all(&fx);
    let config = PluginConfig {
        max_wasm_memory_bytes: 4 * 1024 * 1024,
        ..PluginConfig::default()
    };
    let mut host = PluginHost::boot(ctx(&fx, &p), &config).expect("boot continues");

    assert_eq!(
        status_of(&host, "basalt.rogue"),
        PluginStatus::Loaded,
        "rogue must fit under the ceiling to load"
    );
    let err = host
        .execute_command("rogue:oom")
        .expect_err("gigantic allocation must trap under the ceiling");
    match status_of(&host, "basalt.rogue") {
        PluginStatus::Failed { reason } => assert!(!reason.is_empty(), "reason required ({err})"),
        other => panic!("OOM rogue must be marked Failed, got {other:?} ({err})"),
    }
    assert!(
        host.execute_command("rogue:ping").is_err(),
        "failed plugin must stop routing"
    );
    assert!(
        assert_pomodoro_alive(&mut host),
        "host must survive the OOM"
    );
}
