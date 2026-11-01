#![deny(clippy::all)]
#![allow(clippy::needless_borrow)]
#![allow(dependency_on_unit_never_type_fallback)]

#[macro_use]
extern crate napi_derive;

pub mod tauri_compat;
pub mod tauri {
    pub use basalt_macros::command;
    pub use crate::tauri_compat::*;
}
pub use tauri_compat::*;

pub mod commands;
pub mod core;
pub mod error;
pub mod events;
pub mod runtime_adapter;

pub use tauri_compat::State;
pub use core::app_state;
pub use core::cache;
pub use core::config;
pub use core::vault_dirs;
pub use core::watcher;
pub use core::workspace;

pub use app_state::AppState;
pub use error::{AppError, AppResult};

static STATE: std::sync::LazyLock<AppState> = std::sync::LazyLock::new(AppState::default);

pub static WINDOW_SHOWN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static WINDOW_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static WINDOW_MAPPED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static SETUP_EXIT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static SETUP_ENTER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static RUNTIME_CONFIGURED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static QUIT_FLUSHED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static PAGE_LOAD_STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static PAGE_LOAD_FINISHED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static BUILDER_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn since_spawn(_t: &std::time::Instant) -> Option<u64> { Some(0) }

pub fn collect_nav_marks() -> std::collections::HashMap<String, u64> {
    std::collections::HashMap::new()
}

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
    let app = tauri_compat::AppHandle::default();
    let initial_config = core::config::load_config(&app);
    *state.config.write() = initial_config;
    core::watcher::start_search_flusher(state);
    Ok("Basalt native engine initialized".to_string())
}

#[napi]
pub fn trim_memory() -> napi::Result<()> {
    #[cfg(target_os = "linux")]
    unsafe {
        libc::malloc_trim(0);
    }
    Ok(())
}

/// Register the renderer event sink. Electron main calls this once with a
/// callback that forwards each envelope to `webContents.send`, replacing the
/// Tauri emitter that used to deliver `vault://*` events.
#[napi]
pub fn set_event_emitter(
    callback: napi::threadsafe_function::ThreadsafeFunction<String>,
) -> napi::Result<()> {
    tauri_compat::set_event_emitter(callback);
    Ok(())
}

#[napi]
pub async fn invoke(command: String, payload: serde_json::Value) -> napi::Result<serde_json::Value> {
    commands::route_invoke(&command, payload).await
}

#[napi]
pub async fn invoke_binary(command: String, payload: serde_json::Value) -> napi::Result<napi::bindgen_prelude::Buffer> {
    commands::route_invoke_binary(&command, payload).await
}
