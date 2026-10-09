// Tauri's `#[tauri::command]` macro expansion hits `dependency_on_unit_never_type_fallback`
// (a rust_2024_compatibility lint, deny-by-default on current rustc) for commands that
// return a locally-defined struct. The generated wrapper is correct under the current
// edition; this only silences the future-compat lint. Revisit when migrating to edition 2024.
#![allow(dependency_on_unit_never_type_fallback)]
mod commands;
mod core;
mod error;
mod platform;

// Re-export the backend modules at the crate root so the long-established
// `crate::cache` / `crate::config` / `crate::watcher` / `crate::workspace` /
// `crate::app_state` paths keep working unchanged.
pub use core::app_state;
pub use core::cache;
pub use core::config;
pub use core::watcher;
pub use core::workspace;

pub use app_state::AppState;

/// Wall-clock anchor for TTI measurement (ADR-017): set before any Tauri
/// setup so `boot` can report how long after process spawn the webview's
/// first invoke arrives. Read via [`process_uptime_ms`].
pub static PROCESS_START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// TTI decomposition marks — each is an Instant; boot reports them spawn-relative
/// via `duration_since(PROCESS_START)`. Together they split the opaque
/// spawn→invoke gap into: plugins/builder → setup → window ready → page load → focus.
pub static SETUP_ENTER: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// setup() callback returned (preboot thread spawned).
pub static SETUP_EXIT: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// Main webview window handle available inside setup().
pub static WINDOW_READY: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// First webview navigation started (OnLoadStart — fires AFTER the renderer
/// has begun the document fetch, so it lags the real navigation start).
pub static PAGE_LOAD_STARTED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// Earliest app-document navigation signal: CEF admitted the real URL in
/// `on_before_browse` (FrameEventKind::NavigationStarted). The runtime loads an
/// internal `data:` placeholder page first — those events are skipped here.
pub static NAV_STARTED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// First LoadingStateChanged{true} after NAV_STARTED — Chromium actually
/// began loading the app document (NAV_STARTED is admission only).
pub static PAGE_NAV_BEGAN: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// First webview navigation finished (document loaded).
pub static PAGE_LOAD_FINISHED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// First Resized/Moved — compositor mapped the window (often before focus).
pub static WINDOW_MAPPED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// First Focused(true) — the window is on screen (visible=true + compositor ack).
pub static WINDOW_SHOWN: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// Spawn-relative µs for a stamp Instant (boot report rows).
pub fn since_spawn(at: &std::time::Instant) -> Option<u64> {
    let start = PROCESS_START.get()?;
    Some(at.duration_since(*start).as_micros() as u64)
}

/// Spawn-relative CEF frame-event marks (µs since PROCESS_START) for the TTI
/// report. Separate from boot.rs's `collect_ui_marks` because the frame-event
/// handler is registered here (see `run`).
pub fn collect_nav_marks() -> Vec<(String, u64)> {
    let mut out = Vec::new();
    if let Some(t) = NAV_STARTED.get() {
        if let Some(us) = since_spawn(t) {
            out.push(("rust:nav_started".to_string(), us));
        }
    }
    if let Some(t) = PAGE_NAV_BEGAN.get() {
        if let Some(us) = since_spawn(t) {
            out.push(("rust:page_nav_began".to_string(), us));
        }
    }
    out
}

/// Milliseconds since the process started, or `None` if the anchor was not
/// initialized (should never happen — `run()` sets it first).
pub fn process_uptime_ms() -> Option<u64> {
    PROCESS_START.get().map(|t| t.elapsed().as_millis() as u64)
}

use commands::{
    autocomplete_links, autocomplete_tags, boot, calendar_activity, cleanup_assets, create_folder,
    create_new_vault, create_note, create_untitled_calendar, create_untitled_canvas,
    create_untitled_drawing, create_untitled_kanban, create_untitled_note, delete_file,
    delete_paths, dispatch_plugin_event, get_asset_audit, get_assets, get_backlinks,
    get_default_vault_parent, get_graph, get_nav_marks, get_tag_counts, get_task_line,
    get_tasks, get_tti_marks, get_vault_tree, get_workspace, list_plugins, list_templates,
    load_bookmarks, media_server_url, move_paths, open_canvas, open_daily_note, open_note, open_vault_dialog,
    parse_drawing, plugin_ui_prompt_result, read_calendar, read_drawing, read_kanban,
    read_template, reindex_vault, rename_note, rename_path, reorganize_assets, resolve_note_kind,
    resolve_path, run_plugin_command, run_query, save_attachment, save_bookmarks, save_calendar, save_canvas,
    save_drawing, save_kanban, save_note, search_content, search_files, serialize_drawing,
    set_plugin_enabled, set_setting, set_vault, set_workspace_key, toggle_task, update_task,
    write_dev_report, dev_console,
};

use commands::copy_attachment_from_path;
use tauri_runtime_cef::WebviewWindowBuilderCefExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Anchor the spawn clock before any platform init so every `rust:*` mark
    // is measured from true process start — `platform::init()` does hybrid
    // graphics sysfs detection that otherwise lands outside the clock.
    let _ = PROCESS_START.set(std::time::Instant::now());

    // NOTE: do NOT start the flat-tree walk here (before the runtime/CEF
    // construction). Spawning a thread before `CefInitialize` makes the
    // Chromium zygote fork from a multithreaded parent; the zygote child then
    // never answers its ping, every GPU-process launch fails with error 1002,
    // and the process dies with "GPU process isn't usable. Goodbye." — the
    // webview never loads. The walk starts in `setup()` instead, which runs
    // after CEF is initialized.

    platform::init();

    // T3 α does not propagate compositor fractional scale into CEF, so pass it
    // through ourselves (hyprctl/wlr-randr/kscreen-doctor/GDK_SCALE…).
    // TEMP: manual scaling — T3 α CEF on Wayland does not
    // propagate the compositor's fractional scale (hyprctl reports 1.25,
    // devicePixelRatio read 1), and Chromium ignores
    // --force-device-scale-factor on Ozone/Wayland
    // (issues.chromium.org/40604649). We forward the detected scale ourselves
    // until the upstream issue lands, then remove this.
    let scale_arg = platform::scale_factor().map(|f| f.to_string());
    let mut runtime = tauri_runtime_cef::Cef::default()
        // TEMP — see the sandbox-disable note below.
        .command_line_arg("disable-gpu-sandbox", None::<&str>)
        // TEMP diagnosis — whole CEF sandbox disabled because Mesa's
        // driver dlopen fails with EACCES inside the GPU-process sandbox
        // ("dri_gbm.so: Permission denied" → SwiftShader fallback). Remove
        // once the sandbox/driver interaction is resolved upstream.
        .sandbox(tauri_runtime_cef::SandboxPolicy::Disabled)
        // Pre-document Chromium clear color. `BrowserSettings.background_color`
        // (set on the webview builder in setup below) covers the first paint
        // per CEF docs, but `CefSettings.background_color` is the documented
        // "before a document is loaded" fallback — setting both kills the
        // ~1 s white flash on window show.
        .with_settings(|s| {
            s.background_color = 0xFF0D_0E12;
        });
    if let Some(scale) = scale_arg {
        runtime = runtime.command_line_arg("force-device-scale-factor", Some(scale));
    }
    tauri::Builder::default()
        .runtime(runtime)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState::default())
        .on_window_event(|_window, event| {
            match event {
                tauri::WindowEvent::Focused(true) => {
                    let _ = WINDOW_SHOWN.set(std::time::Instant::now());
                }
                // First geometry event ≈ compositor map; focus can lag the WM.
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    let _ = WINDOW_MAPPED.set(std::time::Instant::now());
                }
                _ => {}
            }
        })
        .on_page_load(|_, payload| {
            let now = std::time::Instant::now();
            match payload.event() {
                tauri::webview::PageLoadEvent::Started => {
                    let _ = PAGE_LOAD_STARTED.set(now);
                }
                tauri::webview::PageLoadEvent::Finished => {
                    let _ = PAGE_LOAD_FINISHED.set(now);
                }
            }
        })
        .setup(move |app| {
            let _ = SETUP_ENTER.set(std::time::Instant::now());
            // Start the 25k flat-tree walk here — after CefInitialize (the
            // zygote has forked; a pre-CEF thread kills it, see the note in
            // run()) but before the webview window is built below, so the walk
            // still overlaps browser construction + GPU spin-up + page load
            // while preboot consumes the result. No-op when no vault is
            // configured — preboot then walks inline.
            if let Some(vault) = crate::config::last_vault_path_from_disk() {
                commands::boot::start_tree_walk(vault);
            }
            let handle = app.handle().clone();
            use tauri::Manager;
            if let Ok(mut g) = app.state::<AppState>().app_handle.write() {
                *g = Some(handle.clone());
            }
            // The config window has `create: false` so we can build it ourselves:
            // tauri maps `WindowConfig.background_color` onto the *window* but
            // never into the CEF `WebviewAttributes`, so Chromium's first paint
            // would clear to white (~1 s white flash on boot). Setting it on the
            // WebviewWindowBuilder reaches `BrowserSettings.background_color`
            // at browser creation — the only place it takes effect on Linux
            // (tauri-runtime-cef's SetBackgroundColor is a documented no-op there).
            if app.config().app.windows.iter().any(|w| w.label == "main")
                && app.get_webview_window("main").is_none()
            {
                let config = app
                    .config()
                    .app
                    .windows
                    .iter()
                    .find(|w| w.label == "main")
                    .cloned();
                if let Some(config) = config {
                    tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                        .background_color(tauri::utils::config::Color(0x0d, 0x0e, 0x12, 0xff))
                        // TTI instrumentation (ADR-017): the earliest real
                        // app-navigation signal. `PAGE_LOAD_STARTED` is CEF's
                        // OnLoadStart, which lands after the renderer already
                        // began the document fetch — `NavigationStarted`
                        // (on_before_browse) and LoadingStateChanged{true} pin
                        // the actual navigation start. The runtime loads an
                        // internal `data:` placeholder first, so those events
                        // are skipped to keep the marks on the app document.
                        .on_frame_event(|event| {
                            if !event.is_main {
                                return;
                            }
                            let now = std::time::Instant::now();
                            match event.kind {
                                tauri_runtime_cef::FrameEventKind::NavigationStarted { url }
                                    if url.scheme() != "data" =>
                                {
                                    let _ = NAV_STARTED.set(now);
                                }
                                tauri_runtime_cef::FrameEventKind::LoadingStateChanged {
                                    is_loading: true,
                                } if NAV_STARTED.get().is_some() => {
                                    let _ = PAGE_NAV_BEGAN.set(now);
                                }
                                _ => {}
                            }
                        })
                        .build()?;
                }
            }
            if app.get_webview_window("main").is_some() {
                let _ = WINDOW_READY.set(std::time::Instant::now());
            }
            // Speculative parallel boot (ADR-020 move 1): run the full boot
            // pipeline while the webview loads. The `boot` invoke serves the
            // cached result — see commands::boot::run_preboot.
            {
                std::thread::Builder::new()
                    .name("preboot".into())
                    .spawn(move || commands::boot::run_preboot(handle))?;
            }
            let _ = SETUP_EXIT.set(std::time::Instant::now());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            boot,
            set_vault,
            create_new_vault,
            get_default_vault_parent,
            set_setting,
            get_tti_marks,
            reindex_vault,
            get_vault_tree,
            open_vault_dialog,
            open_note,
            save_attachment,
            copy_attachment_from_path,
            save_note,
            get_backlinks,
            get_assets,
            get_asset_audit,
            cleanup_assets,
            reorganize_assets,
            get_graph, get_nav_marks,
            autocomplete_links,
            autocomplete_tags,
            get_tag_counts,
            get_workspace,
            load_bookmarks,
            save_bookmarks,
            list_plugins,
            set_plugin_enabled,
            run_plugin_command,
            dispatch_plugin_event,
            plugin_ui_prompt_result,
            set_workspace_key,
            create_note,
            create_untitled_note,
            calendar_activity,
            open_daily_note,
            list_templates,
            read_template,
            create_folder,
            delete_file,
            delete_paths,
            move_paths,
            rename_note,
            rename_path,
            search_content,
            search_files,
            write_dev_report, dev_console,
            run_query,
            open_canvas,
            save_canvas,
            create_untitled_canvas,
            resolve_note_kind,
            resolve_path,
            read_kanban,
            save_kanban,
            create_untitled_kanban,
            read_calendar,
            save_calendar,
            create_untitled_calendar,
            read_drawing,
            save_drawing,
            parse_drawing,
            serialize_drawing,
            create_untitled_drawing,
            get_tasks,
            toggle_task,
            update_task,
            get_task_line,
            media_server_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
