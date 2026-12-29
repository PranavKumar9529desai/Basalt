#![deny(clippy::all)]
#![allow(clippy::needless_borrow)]

#[macro_use]
extern crate napi_derive;

/// ADR-091 §3: dedicated allocator for the native engine.
///
/// glibc malloc keeps freed pages in per-arena free lists; after a 25k-note
/// parallel index the RSS plateau is much higher than the live set. mimalloc
/// returns pages on `mi_collect`, which `trim_memory()` exposes to Electron.
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// mimalloc 3.x `mi_option_purge_delay`: 50 ms lets freed pages coalesce
/// briefly instead of purging on every burst, avoiding page-fault churn while
/// still returning memory promptly after indexing.
/// `libmimalloc_sys` does not export this experimental option as a constant.
const MI_OPTION_PURGE_DELAY: libmimalloc_sys::mi_option_t = 15;
/// Delay in milliseconds for [`MI_OPTION_PURGE_DELAY`].
const MI_PURGE_DELAY_MS: libc::c_long = 50;

/// Handle to the bounded process Tokio runtime, kept so `trim_memory()` can
/// collect mimalloc heaps on its worker and blocking threads too.
static TOKIO_RUNTIME_HANDLE: std::sync::OnceLock<tokio::runtime::Handle> = std::sync::OnceLock::new();
/// Worker-thread count chosen for the custom Tokio runtime.
const TOKIO_MAX_WORKER_THREADS: usize = 4;
/// Blocking-pool cap for the custom Tokio runtime.
const TOKIO_MAX_BLOCKING_THREADS: usize = 32;

/// Runs at `dlopen`, before the addon allocates anything long-lived.
#[ctor::ctor(unsafe)]
fn configure_mimalloc() {
    unsafe {
        libmimalloc_sys::mi_option_set(MI_OPTION_PURGE_DELAY, MI_PURGE_DELAY_MS);
    }
}

/// Install the bounded Tokio runtime N-API async functions run on.
///
/// Default Tokio gives a multi-thread runtime one worker per core but leaves
/// the blocking pool unbounded (512 threads). On a laptop the renderer shares
/// those cores, so cap workers at `cores.min(4)` and blocking threads at 32.
/// Must run before `napi` lazily creates its runtime (`#[napi::module_init]`
/// runs before any exported async function is invoked).
#[napi::module_init]
fn configure_tokio_runtime() {
    static INSTALLED: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    INSTALLED.get_or_init(|| {
        let cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2);
        let workers = cores.clamp(1, TOKIO_MAX_WORKER_THREADS);
        match tokio::runtime::Builder::new_multi_thread()
            .worker_threads(workers)
            .max_blocking_threads(TOKIO_MAX_BLOCKING_THREADS)
            .thread_name("basalt-tokio")
            .enable_all()
            .build()
        {
            Ok(runtime) => {
                let _ = TOKIO_RUNTIME_HANDLE.set(runtime.handle().clone());
                napi::bindgen_prelude::create_custom_tokio_runtime(runtime);
            }
            Err(error) => {
                eprintln!("[runtime] failed to build custom tokio runtime: {error}");
            }
        }
    });
}

/// Background compute pool (ADR-091 Invariant 5).
///
/// Rayon's default pool takes every core at normal priority, which starves the
/// renderer and the Node event loop during a 25k-note index. This pool keeps one
/// core free and runs at nice 10, so indexing is invisible to input latency.
fn init_worker_pool() {
    static POOL: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    POOL.get_or_init(|| {
        let cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2);
        let threads = cores.saturating_sub(1).max(1);
        let built = rayon::ThreadPoolBuilder::new()
            .num_threads(threads)
            .thread_name(|i| format!("basalt-rayon-{i}"))
            .spawn_handler(|thread| {
                let mut builder = std::thread::Builder::new();
                if let Some(name) = thread.name() {
                    builder = builder.name(name.to_string());
                }
                if let Some(size) = thread.stack_size() {
                    builder = builder.stack_size(size);
                }
                builder.spawn(move || {
                    #[cfg(unix)]
                    {
                        // who = 0 → the calling thread; ignore failure (EPERM under
                        // restrictive RLIMIT_NICE just leaves default priority).
                        unsafe {
                            libc::setpriority(libc::PRIO_PROCESS, 0, 10);
                        }
                    }
                    thread.run()
                })?;
                Ok(())
            })
            .build_global();
        if let Err(e) = built {
            eprintln!("[pool] rayon global pool already initialised: {e}");
        }
    });
}

pub mod commands;
pub mod core;
pub mod error;
pub mod events;
pub mod ipc;
pub mod ipc_stats;

pub use core::app_state;
pub use core::cache;
pub use core::config;
pub use core::vault_dirs;
pub use core::watcher;
pub use core::workspace;

pub use app_state::AppState;
pub use error::{AppError, AppResult};

static STATE: std::sync::LazyLock<AppState> = std::sync::LazyLock::new(AppState::default);

pub fn get_state() -> &'static AppState {
    &STATE
}

pub static PROCESS_START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
pub static PROCESS_EPOCH_MS: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
pub static EXEC_TO_MAIN_MS: std::sync::OnceLock<u64> = std::sync::OnceLock::new();

pub fn process_uptime_ms() -> Option<u64> {
    PROCESS_START.get().map(|t| t.elapsed().as_millis() as u64)
}

#[napi]
pub fn init_app() -> napi::Result<String> {
    let _ = PROCESS_START.set(std::time::Instant::now());
    if let Ok(epoch) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        let _ = PROCESS_EPOCH_MS.set(epoch.as_millis() as u64);
    }
    let state = get_state();
    // The persisted vault list lives in `config.json` under the app data dir.
    // Without this load `AppState::default()` keeps an empty vault list and
    // `boot` reports `no_vault` even when a vault was opened in a prior run.
    let initial_config = core::config::load_config();
    // Seed the host-readable mirror so a preference set in an earlier session is
    // in place even when nothing writes it this run.
    core::gpu_preference::write_mirror(
        initial_config
            .settings
            .get(core::gpu_preference::SETTING_KEY),
    );
    let should_preboot = initial_config.last_vault.is_some();
    *state.config.write() = initial_config;
    // Pool before any work is dispatched, so the first vault scan already runs
    // off the renderer-facing cores (ADR-091 Invariant 5).
    init_worker_pool();
    core::watcher::start_search_flusher(state);
    if should_preboot {
        // ADR-038: claim the current generation before spawning so an early
        // `boot` invoke waits on this preboot lane instead of duplicating it.
        // Passing `generation` prevents a vault switch/clear/respawn race from
        // running preboot against a newer generation.
        let generation = state.current_generation();
        state.claim_booting(generation);
        if let Err(error) = std::thread::Builder::new()
            .name("preboot".into())
            .spawn(move || {
                commands::boot::run_preboot_for_generation(generation);
            })
        {
            eprintln!("[boot] failed to spawn preboot thread: {error}");
            state.fail_boot_stage(generation);
        }
    }
    Ok(format!(
        "Basalt native engine initialized (rayon threads: {})",
        rayon::current_num_threads()
    ))
}

/// Release allocator-retained pages back to the OS.
///
/// Electron main calls this on window blur, after `vault://indexing-complete`,
/// and on vault switch — never on an interactive path.
#[napi]
pub fn trim_memory() -> napi::Result<()> {
    // mimalloc keeps one heap per thread and `mi_collect` only touches the
    // caller's. After a 25k-note index the pages that matter belong to the
    // Rayon workers, including blocks those workers allocated and other
    // threads freed (cross-thread frees wait on the owner's page lists).
    // Broadcast first so each worker collects its own heap, then collect here.
    rayon::broadcast(|_| unsafe { libmimalloc_sys::mi_collect(true) });
    // Tokio worker and blocking-pool threads own their own mimalloc heaps;
    // spawn one collect task per worker plus a few blocking tasks and wait
    // (bounded) so `trim_memory` returns only after they ran.
    if let Some(handle) = TOKIO_RUNTIME_HANDLE.get() {
        let cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2);
        let workers = cores.clamp(1, TOKIO_MAX_WORKER_THREADS);
        let tasks = workers + 4;
        let (tx, rx) = std::sync::mpsc::sync_channel::<()>(tasks);
        for _ in 0..workers {
            let tx = tx.clone();
            handle.spawn(async move {
                unsafe { libmimalloc_sys::mi_collect(true) };
                let _ = tx.try_send(());
            });
        }
        for _ in 0..4 {
            let tx = tx.clone();
            handle.spawn_blocking(move || {
                unsafe { libmimalloc_sys::mi_collect(true) };
                let _ = tx.try_send(());
            });
        }
        drop(tx);
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(100);
        let mut collected = 0usize;
        while collected < tasks {
            let now = std::time::Instant::now();
            if now >= deadline {
                break;
            }
            match rx.recv_timeout(deadline.saturating_duration_since(now)) {
                Ok(()) => collected += 1,
                Err(_) => break,
            }
        }
    }
    unsafe {
        libmimalloc_sys::mi_collect(true);
        #[cfg(target_os = "linux")]
        libc::malloc_trim(0);
    }
    Ok(())
}

/// Renderer-event transport health as JSON (`installed` / `capacity` /
/// `dropped`). Exists so a behavioral probe can assert the queue is bounded.
#[napi]
pub fn event_queue_stats() -> napi::Result<String> {
    let (buffered, overflowed, buffered_dropped) = events::buffer_stats();
    Ok(serde_json::json!({
        "installed": events::is_installed(),
        "capacity": events::MAX_QUEUE,
        "dropped": events::dropped_count(),
        "frame_sink": events::frame_sink_installed(),
        "buffered": buffered,
        "overflowed": overflowed,
        "buffered_dropped": buffered_dropped,
    })
    .to_string())
}

/// Register the renderer event sink. Electron main calls this once with a
/// callback that forwards each envelope to `webContents.send`, replacing the
/// host emitter that used to deliver `vault://*` events.
#[napi]
pub fn set_event_emitter(
    callback: napi::threadsafe_function::ThreadsafeFunction<serde_json::Value>,
) -> napi::Result<()> {
    crate::events::install(callback);
    Ok(())
}

/// Register the framed direct-port event sink. Core forwards each v5 event
/// frame buffer to the active renderer port without parsing it.
#[napi]
pub fn set_frame_emitter(
    callback: napi::threadsafe_function::ThreadsafeFunction<napi::bindgen_prelude::Buffer>,
) -> napi::Result<()> {
    crate::events::install_frame_sink(callback);
    Ok(())
}

/// Register the lightweight Main lifecycle sink (`active-vault` /
/// `indexing-complete` notices). Separate from the hot event path.
#[napi]
pub fn set_lifecycle_emitter(
    callback: napi::threadsafe_function::ThreadsafeFunction<serde_json::Value>,
) -> napi::Result<()> {
    crate::events::install_lifecycle_sink(callback);
    Ok(())
}

/// Register the legacy plugin-topic relay sink (the unowned plugin bridge
/// still subscribes through preload IPC).
#[napi]
pub fn set_plugin_event_emitter(
    callback: napi::threadsafe_function::ThreadsafeFunction<serde_json::Value>,
) -> napi::Result<()> {
    crate::events::install_plugin_sink(callback);
    Ok(())
}

/// Tell Rust whether a direct renderer port is attached. Attaching flushes the
/// bounded pre-attach replay buffer in order; detaching buffers again.
#[napi]
pub fn set_core_port_attached(attached: bool) {
    crate::events::set_core_port_attached(attached);
}

#[napi]
pub async fn invoke(
    command: String,
    payload: serde_json::Value,
) -> napi::Result<serde_json::Value> {
    let result = commands::route_invoke(&command, payload).await;
    if ipc_stats::enabled() {
        if let Ok(value) = &result {
            if let Ok(encoded) = serde_json::to_vec(value) {
                ipc_stats::record_result(encoded.len());
            }
        }
    }
    result
}

/// v5 framed direct-port RPC (ADR-0153): parses the v5 request frame,
/// dispatches with panic isolation, and returns a framed v5 response or coded
/// error buffer. Core forwards bytes without JSON parsing.
#[napi]
pub async fn invoke_framed(frame: napi::bindgen_prelude::Buffer) -> napi::bindgen_prelude::Buffer {
    let bytes = Vec::from(&*frame);
    let reply = commands::route_framed(&bytes).await;
    napi::bindgen_prelude::Buffer::from(reply)
}

/// Coded-envelope invoke for the direct transport (ADR-0140 decisions 9–10):
/// always resolves to `{ ok: true, value }` or
/// `{ ok: false, error: { code, message } }` — errors never throw.
#[napi]
pub async fn invoke_coded(command: String, payload: serde_json::Value) -> serde_json::Value {
    commands::route_invoke_coded(&command, payload).await
}

/// Coded byte-input invoke: JSON args plus one raw blob (attachments),
/// coded envelope out.
#[napi]
pub async fn invoke_bytes_coded(
    command: String,
    payload: serde_json::Value,
    bytes: napi::bindgen_prelude::Buffer,
) -> serde_json::Value {
    let data: Vec<u8> = Vec::from(&*bytes);
    commands::route_invoke_bytes_coded(&command, payload, data).await
}

/// Miss path for a binary command. Allowed to copy: the cache is cold, so the
/// bytes were just built and the clone is proportional to the build, not to a
/// per-frame refresh. Cache hits go through [`cached_binary`].
#[napi]
pub async fn invoke_binary(
    command: String,
    payload: serde_json::Value,
) -> napi::Result<napi::bindgen_prelude::Buffer> {
    let bytes = commands::route_invoke_binary(&command, payload).await?;
    ipc_stats::record_cache_clone(bytes.len());
    Ok(napi::bindgen_prelude::Buffer::from(bytes.to_vec()))
}

/// Cache-hit fast path.
///
/// Returns `None` on a miss so the caller falls back to `invoke_binary`.
/// Electron's V8 memory cage rejects external buffers, so this pays the one
/// unavoidable Rust→V8 copy; what it avoids is the extra `Arc → Vec` clone the
/// old path paid before napi copied again.
#[napi]
pub fn cached_binary(command: String) -> napi::Result<Option<napi::bindgen_prelude::Buffer>> {
    let Some(bytes) = commands::cached_binary(&command)? else {
        return Ok(None);
    };
    ipc_stats::record_boundary_copy(bytes.len());
    Ok(Some(napi::bindgen_prelude::Buffer::from(bytes.to_vec())))
}

/// Enable byte accounting (off by default: measuring a payload costs a
/// serialization, which must never happen on the success path).
#[napi]
pub fn set_ipc_stats_enabled(enabled: bool) {
    ipc_stats::set_enabled(enabled);
}

/// Transport counters for the behavioral probes.
#[napi]
pub fn ipc_stats() -> String {
    ipc_stats::snapshot_json()
}
