//! Manual smoke harness for `basalt-plugin-host` (ADR-046).
//!
//! Boots a real plugins directory through the full host lifecycle and prints
//! what the app would see, so the plumbing can be exercised without the desktop host.
//!
//! ```text
//! cargo run -p basalt-plugin-host --example smoke
//! cargo run -p basalt-plugin-host --example smoke -- .basalt/plugins
//! cargo run -p basalt-plugin-host --example smoke -- .basalt/plugins --cmd pomodoro:start
//! ```
//!
//! Default plugins dir is `.basalt/plugins`. If it is empty this builds the
//! pomodoro showcase guest for `wasm32-wasip2` and installs it (skip with
//! `--no-build`). Repeat `--cmd <id>` to dispatch commands after boot.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use basalt_plugin_host::types::{
    EventsPort, LogPort, NoopEditor, NoopMetadata, NoopNet, NoopPrompt, NoopSearch, NoopVault,
    PluginConfig, PluginContext, PluginId, PluginStatus, RegistryAdapter, StoragePort,
};
use basalt_plugin_host::PluginHost;

struct ConsoleLog;

impl LogPort for ConsoleLog {
    fn info(&self, message: &str) {
        println!("[plugin] INFO  {message}");
    }
    fn warn(&self, message: &str) {
        println!("[plugin] WARN  {message}");
    }
    fn error(&self, message: &str) {
        println!("[plugin] ERROR {message}");
    }
}

struct ConsoleRegistry;

impl RegistryAdapter for ConsoleRegistry {
    fn register_command(&self, plugin_id: &PluginId, command_id: &str, title: &str, _icon: &str) {
        println!("[registry] command `{command_id}` \"{title}\" from `{plugin_id}`");
    }
    fn execute_command(&self, command_id: &str) {
        println!("[registry] core command `{command_id}` executed");
    }
    fn register_view(&self, plugin_id: &PluginId, view_id: &str, title: &str, icon: &str) {
        println!("[registry] view `{view_id}` \"{title}\" icon `{icon}` from `{plugin_id}`");
    }
    fn register_leaf(
        &self,
        plugin_id: &PluginId,
        leaf_type: &str,
        name: &str,
        extensions: &[String],
        icon: &str,
    ) {
        println!(
            "[registry] leaf `{leaf_type}` \"{name}\" exts {extensions:?} icon `{icon}` from `{plugin_id}`"
        );
    }
    fn open_leaf(&self, plugin_id: &PluginId, leaf_type: &str) -> std::result::Result<(), String> {
        println!("[registry] open leaf `{leaf_type}` from `{plugin_id}`");
        Ok(())
    }
    fn add_ribbon_icon(&self, plugin_id: &PluginId, icon: &str, tooltip: &str, command_id: &str) {
        println!("[registry] ribbon `{icon}` (\"{tooltip}\" -> `{command_id}`) from `{plugin_id}`");
    }
    fn add_status_bar(&self, plugin_id: &PluginId, text: &str, tooltip: &str) {
        println!("[registry] status-bar \"{text}\" (\"{tooltip}\") from `{plugin_id}`");
    }
    fn show_notice(&self, message: &str, timeout_ms: Option<u32>) {
        println!("[registry] notice \"{message}\" (timeout {timeout_ms:?})");
    }
    fn show_modal(&self, title: &str, body: &str) {
        println!("[registry] modal \"{title}\": {body}");
    }
}

#[derive(Default)]
struct MemoryStorage(parking_lot::Mutex<HashMap<(PluginId, String), String>>);

impl StoragePort for MemoryStorage {
    fn get(&self, plugin_id: &PluginId, key: &str) -> Option<String> {
        self.0
            .lock()
            .get(&(plugin_id.clone(), key.to_string()))
            .cloned()
    }
    fn set(&self, plugin_id: &PluginId, key: &str, value: &str) {
        self.0
            .lock()
            .insert((plugin_id.clone(), key.to_string()), value.to_string());
    }
    fn delete(&self, plugin_id: &PluginId, key: &str) {
        self.0.lock().remove(&(plugin_id.clone(), key.to_string()));
    }
    fn keys(&self, plugin_id: &PluginId) -> Vec<String> {
        self.0
            .lock()
            .iter()
            .filter(|((owner, _), _)| owner == plugin_id)
            .map(|((_, key), _)| key.clone())
            .collect()
    }
}

struct ConsoleEvents;

impl EventsPort for ConsoleEvents {
    fn emit(&self, plugin_id: &PluginId, name: &str, payload: &str) {
        println!("[events] `{plugin_id}` emitted `{name}` payload={payload}");
    }
}

struct Args {
    plugins_dir: PathBuf,
    build: bool,
    commands: Vec<String>,
}

fn parse_args() -> Args {
    let mut plugins_dir = PathBuf::from(".basalt/plugins");
    let mut build = true;
    let mut commands = Vec::new();
    let mut dir_taken = false;
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--no-build" => build = false,
            "--cmd" => {
                if let Some(cmd) = it.next() {
                    commands.push(cmd);
                }
            }
            other if !dir_taken && !other.starts_with("--") => {
                plugins_dir = PathBuf::from(other);
                dir_taken = true;
            }
            other => eprintln!("[smoke] ignoring unknown argument: {other}"),
        }
    }
    Args {
        plugins_dir,
        build,
        commands,
    }
}

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn has_plugin(plugins_dir: &Path) -> bool {
    fs::read_dir(plugins_dir)
        .map(|entries| {
            entries.flatten().any(|e| {
                e.file_type().is_ok_and(|t| t.is_dir()) && e.path().join("manifest.json").exists()
            })
        })
        .unwrap_or(false)
}

fn package_pomodoro(plugins_dir: &Path) -> Result<(), String> {
    let root = workspace_root();
    let guest_manifest = root.join("apps/plugins/examples/pomodoro/Cargo.toml");
    let wasm = root
        .join("apps/plugins/examples/pomodoro/target/wasm32-wasip2/release/basalt_plugin_pomodoro.wasm");
    if !wasm.exists() {
        println!("[smoke] building pomodoro guest (wasm32-wasip2, release)...");
        let status = Command::new("cargo")
            .args([
                "build",
                "--manifest-path",
                guest_manifest.to_str().unwrap(),
                "--target",
                "wasm32-wasip2",
                "--release",
            ])
            .status()
            .map_err(|e| format!("failed to run cargo: {e}"))?;
        if !status.success() {
            return Err("pomodoro guest build failed".into());
        }
    }
    let dest = plugins_dir.join("basalt.pomodoro");
    fs::create_dir_all(&dest).map_err(|e| format!("create {}: {e}", dest.display()))?;
    fs::copy(
        root.join("apps/plugins/examples/pomodoro/manifest.json"),
        dest.join("manifest.json"),
    )
    .map_err(|e| format!("copy manifest: {e}"))?;
    fs::copy(&wasm, dest.join("plugin.wasm")).map_err(|e| format!("copy component: {e}"))?;
    println!("[smoke] installed pomodoro -> {}", dest.display());
    Ok(())
}

fn status_str(status: &PluginStatus) -> String {
    match status {
        PluginStatus::Loaded => "Loaded".to_string(),
        PluginStatus::Disabled => "Disabled".to_string(),
        PluginStatus::Failed { reason } => format!("Failed({reason})"),
    }
}

fn plugin_states(host: &PluginHost) -> Vec<(String, String)> {
    host.plugins()
        .iter()
        .map(|info| (info.id.to_string(), status_str(&info.status)))
        .collect()
}

fn main() {
    let args = parse_args();

    if let Err(e) = fs::create_dir_all(&args.plugins_dir) {
        eprintln!("[smoke] cannot create {}: {e}", args.plugins_dir.display());
        std::process::exit(1);
    }
    if args.build && !has_plugin(&args.plugins_dir) {
        if let Err(e) = package_pomodoro(&args.plugins_dir) {
            eprintln!("[smoke] {e}");
            std::process::exit(1);
        }
    }

    println!("[smoke] plugins dir: {}", args.plugins_dir.display());
    let ctx = Arc::new(PluginContext {
        plugins_dir: args.plugins_dir.clone(),
        vault_root: PathBuf::new(),
        real_vault_root: PathBuf::new(),
        registry: Arc::new(ConsoleRegistry),
        vault: Arc::new(NoopVault),
        metadata: Arc::new(NoopMetadata),
        storage: Arc::new(MemoryStorage::default()),
        log: Arc::new(ConsoleLog),
        events: Arc::new(ConsoleEvents),
        editor: Arc::new(NoopEditor),
        search: Arc::new(NoopSearch),
        net: Arc::new(NoopNet),
        prompt: Arc::new(NoopPrompt),
    });

    let mut host = match PluginHost::boot(ctx, &PluginConfig::default()) {
        Ok(host) => host,
        Err(e) => {
            eprintln!("[smoke] boot failed: {e}");
            std::process::exit(1);
        }
    };

    let states = host.plugins();
    println!("\n[smoke] plugins ({}):", states.len());
    for info in &states {
        let caps: Vec<&str> = info.capabilities.iter().map(String::as_str).collect();
        println!(
            "  - {} v{} [{}] caps={caps:?}",
            info.id,
            info.version,
            status_str(&info.status),
        );
    }
    println!(
        "\n[smoke] subscribers of `tick:second`: {:?}",
        host.subscribers_of("tick:second")
    );

    if args.commands.is_empty() {
        println!("[smoke] no --cmd given; pass e.g. --cmd pomodoro:start");
    }
    for cmd in &args.commands {
        println!("\n[smoke] execute `{cmd}`");
        match host.execute_command(cmd) {
            Ok(()) => println!("[smoke]   ok"),
            Err(e) => println!("[smoke]   error: {e}"),
        }
    }

    if let Some(id) = states.first().map(|info| info.id.clone()) {
        println!("\n[smoke] disable `{id}`");
        if let Err(e) = host.disable(&id) {
            println!("[smoke]   error: {e}");
        }
        println!("[smoke]   state: {:?}", plugin_states(&host));
        println!("[smoke] enable `{id}`");
        if let Err(e) = host.enable(&id) {
            println!("[smoke]   error: {e}");
        }
        println!("[smoke]   state: {:?}", plugin_states(&host));
    }

    println!("\n[smoke] shutdown");
    host.shutdown();
    println!("[smoke] done");
}
