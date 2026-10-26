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
pub use core::vault_dirs;
pub use core::watcher;
pub use core::workspace;

pub use app_state::AppState;

/// Wall-clock anchor for TTI measurement (ADR-017): set before any Tauri
/// setup so `boot` can report how long after process spawn the webview's
/// first invoke arrives. Read via [`process_uptime_ms`].
pub static PROCESS_START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// Set once the webview has flushed unsaved documents for a quit. The window
/// close is prevented the first time so the UI can write, then re-issued by
/// `flush_and_close`; without the flag that second close would be prevented
/// again and the app could never exit.
pub static QUIT_FLUSHED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// Whether the first close request has already been intercepted (see above).
pub static CLOSE_INTERCEPTED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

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
/// CEF settings + command-line args configured — splits spawn→setup into
/// pre-runtime work vs `Builder::build` (CEF initialize).
pub static RUNTIME_CONFIGURED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// Plugins and the invoke handler registered, immediately before
/// `Builder::run` — the last mark the app controls before CEF initialize.
pub static BUILDER_READY: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// Wall-clock epoch (ms since UNIX) captured with PROCESS_START, so the
/// webview can map its `performance.now()` marks onto the spawn timeline
/// instead of guessing with an IPC duration.
pub static PROCESS_EPOCH_MS: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
/// exec → `run()` in ms (Linux procfs, ±10 ms). PROCESS_START is set inside
/// `run`, so loader/libc time before `main` was previously unmeasurable.
pub static EXEC_TO_MAIN_MS: std::sync::OnceLock<u64> = std::sync::OnceLock::new();

/// Time between exec and now, from procfs. USER_HZ is fixed at 100 on Linux
/// regardless of CONFIG_HZ; `/proc/uptime` carries 10 ms resolution, which is
/// the stated precision of the resulting gap.
#[cfg(target_os = "linux")]
fn process_age_ms() -> Option<u64> {
    let stat = std::fs::read_to_string("/proc/self/stat").ok()?;
    // Fields after the comm terminator start at field 3; starttime is field 22.
    let fields = stat.rsplit_once(')')?.1;
    let start_ticks: u64 = fields.split_whitespace().nth(19)?.parse().ok()?;
    let uptime_s: f64 = std::fs::read_to_string("/proc/uptime")
        .ok()?
        .split_whitespace()
        .next()?
        .parse()
        .ok()?;
    let uptime_ms = (uptime_s * 1000.0) as u64;
    Some(uptime_ms.saturating_sub(start_ticks * 10))
}

#[cfg(not(target_os = "linux"))]
fn process_age_ms() -> Option<u64> {
    None
}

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
    delete_named_workspace, delete_paths, dev_console, dispatch_plugin_event, get_asset_audit,
    get_assets, get_backlinks, get_default_vault_parent, get_deleted_file, get_graph,
    get_nav_marks, get_system_fonts, get_tag_counts, get_task_line, get_tasks, get_tti_marks,
    flush_and_close, get_unlinked_mentions, get_unresolved_links, get_vault_tree,
    get_workspace_snapshot,
    classify_entry, open_in_system,
    list_all_deleted_file_paths, list_deleted_files, list_named_workspaces, list_plugins,
    list_templates, list_vaults, load_bookmarks, load_named_workspace,
    canvas_anchor, move_paths, open_canvas, open_daily_note, open_note, open_vault_dialog,
    parse_calendar_content, parse_drawing, parse_kanban_content,
    plugin_ui_prompt_result, purge_expired_deleted_files, read_calendar, read_drawing, read_kanban,
    read_template, reindex_vault, remove_vault, rename_note, rename_path, reorganize_assets,
    apply_obsidian_import, dismiss_obsidian_import, plan_obsidian_import, revert_obsidian_import,
    restore_deleted_file, run_plugin_command, run_query, save_attachment,
    save_bookmarks, save_calendar, save_canvas, save_drawing, save_kanban, save_named_workspace,
    save_note, save_workspace_snapshot, search_content, search_files, serialize_drawing,
    set_plugin_enabled, set_setting, set_vault, tag_delete, tag_rename, toggle_task, update_task,
    write_dev_report, get_clock_anchor,
};

use commands::copy_attachment_from_path;
use tauri_runtime_cef::WebviewWindowBuilderCefExt;


#[cfg(debug_assertions)]
fn start_deadlock_detector() -> std::io::Result<()> {
    std::thread::Builder::new()
        .name("deadlock-detector".into())
        .spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_secs(3));
            let deadlocks = parking_lot::deadlock::check_deadlock();
            if !deadlocks.is_empty() {
                eprintln!("!!! DEADLOCK DETECTED ({} thread cycles) !!!", deadlocks.len());
                for (i, threads) in deadlocks.iter().enumerate() {
                    eprintln!("Deadlock #{i}:");
                    for t in threads {
                        eprintln!("  Thread ID: {:?}", t.thread_id());
                        eprintln!("{:#?}", t.backtrace());
                    }
                }
                panic!("Application aborted due to deadlock detection");
            }
        })?;
    Ok(())
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Anchor the spawn clock before any platform init so every `rust:*` mark
    // is measured from true process start — `platform::init()` does hybrid
    // graphics sysfs detection that otherwise lands outside the clock.
    let _ = PROCESS_START.set(std::time::Instant::now());
    // Wall-clock pair for the webview's clock conversion, plus the exec→run
    // gap that PROCESS_START itself cannot see.
    if let Ok(epoch) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        let _ = PROCESS_EPOCH_MS.set(epoch.as_millis() as u64);
    }
    if let Some(age) = process_age_ms() {
        let _ = EXEC_TO_MAIN_MS.set(age);
    }

    // Claim the single-instance slot before anything else starts a thread or
    // touches a global allocator: Tauri constructs the CEF runtime (and its
    // process singleton) inside `Builder::build`, so a relaunch recognised later
    // arrives as a dead CEF init rather than a window. Exits this process on a
    // relaunch after asking the running one to focus.
    let instance_relay = match core::single_instance::acquire() {
        core::single_instance::Acquired::Owned(primary) => Some(primary),
        core::single_instance::Acquired::Unclaimed => None,
        core::single_instance::Acquired::FocusedRunning => std::process::exit(0),
    };

    // NOTE: do NOT start the flat-tree walk here (before the runtime/CEF
    // construction). Spawning a thread before `CefInitialize` makes the
    // Chromium zygote fork from a multithreaded parent; the zygote child then
    // never answers its ping, every GPU-process launch fails with error 1002,
    // and the process dies with "GPU process isn't usable. Goodbye." — the
    // webview never loads. The walk starts in `setup()` instead, which runs
    // after CEF is initialized.

    platform::init();

    // Pre-paint window colour, resolved before the runtime, CefSettings and the
    // window all exist: there is no `AppHandle` this early, so the theme id is
    // read straight off config.json (see `config::theme_from_disk`). Missing or
    // unknown ids fall back to the dark baseline, matching the frontend's
    // `DEFAULTS.theme`. Both consumers below take the same resolved value, so
    // the native window and Chromium's pre-document clear can never disagree.
    let theme_id = config::theme_from_disk();
    let (splash_r, splash_g, splash_b) = core::theme_surface::surface_rgb(&theme_id);

    // X11 backend never reads the compositor's fractional scale; forward it so
    // 1 CSS px == 1 logical px. Rationale + measurement: docs/CURRENT_WORK.md.
    let scale_arg = platform::scale_factor().map(|f| f.to_string());
    let mut runtime = tauri_runtime_cef::Cef::default();
    // Single-origin SPA: Chromium's spare renderer is pure idle overhead here.
    // Obsidian disables the same feature on its desktop client.
    runtime = runtime.disable_features(["SpareRendererForSitePerProcess"]);
    // Wayland sessions otherwise fall back to Chromium's X11 Ozone backend,
    // which costs ~55 MB in the GPU process on this machine. Prefer Wayland
    // when the session advertises it; X11 remains the fallback.
    #[cfg(target_os = "linux")]
    if std::env::var("XDG_SESSION_TYPE")
        .map(|value| value.eq_ignore_ascii_case("wayland"))
        .unwrap_or(false)
    {
        runtime = runtime.command_line_arg("ozone-platform", Some("wayland"));
    }
    // Pre-document Chromium clear colour: the active theme's
    // `--sat-surface-1`. `CefSettings.background_color` is the process-wide
    // value CEF clears to "before a document is loaded";
    // `BrowserSettings.background_color` (set on the webview builder in
    // setup below) is the per-browser half. Tauri maps
    // `WindowConfig.background_color` onto the window only, never into CEF,
    // so both halves have to be set by hand.
    runtime = runtime.with_settings(move |s| {
        s.background_color = 0xFF00_0000
            | (u32::from(splash_r) << 16)
            | (u32::from(splash_g) << 8)
            | u32::from(splash_b);
    });
    if let Some(scale) = scale_arg {
        runtime = runtime.command_line_arg("force-device-scale-factor", Some(scale));
    }
    // CDP for chrome://inspect and scripted profiling. Loopback-only and
    // unauthenticated: any local process can read and rewrite every page this app
    // shows. Debug builds expose it unconditionally; a release build exposes it only
    // when `BASALT_CDP=1` is set, so a shipped binary never opens the port by default.
    if cfg!(debug_assertions) || std::env::var_os("BASALT_CDP").is_some() {
        runtime = runtime.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port {
            port: 9222,
            allowed_origins: Vec::new(),
        });
    }
    let _ = RUNTIME_CONFIGURED.set(std::time::Instant::now());
    let app = tauri::Builder::default()
        .runtime(runtime)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState::default())
        .on_window_event(|window, event| {
            match event {
                // Quit handshake: the webview holds the only copy of unsaved
                // edits (up to the autosave debounce). Ask it to flush and
                // close again from `flush_and_close`.
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    // Intercept only the FIRST attempt: if the webview never
                    // booted, or its flush hangs past the UI's ceiling, the user
                    // must still be able to quit by asking again.
                    if QUIT_FLUSHED.load(std::sync::atomic::Ordering::SeqCst)
                        || CLOSE_INTERCEPTED.swap(true, std::sync::atomic::Ordering::SeqCst)
                    {
                        return;
                    }
                    api.prevent_close();
                    let _ = tauri::Emitter::emit(window, "app://request-close", ());
                }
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
            let handle = app.handle().clone();
            use tauri::Manager;
            // A relaunch that found us first is relayed here as a focus request;
            // the thread turns it into an event the frontend answers by raising
            // the window. Spawned before the webview paints so the second
            // launch cannot outrun it.
            if let Some(primary) = instance_relay {
                primary.forward_focus(app.handle().clone());
            }
            let initial_config = crate::config::load_config(&handle);
            *app.state::<AppState>().config.write() = initial_config;
            *app.state::<AppState>().app_handle.write() = Some(handle.clone());
            // The config window has `create: false` so we can build it ourselves:
            // tauri maps `WindowConfig.background_color` onto the *window* but
            // never into the CEF `WebviewAttributes`, so Chromium's first paint
            // Setting it on the WebviewWindowBuilder reaches
            // `BrowserSettings.background_color` at browser creation — the only
            // place it takes effect on Linux (tauri-runtime-cef's
            // SetBackgroundColor is a documented no-op there). The value is the
            // active theme's surface, resolved in `run()` before any window
            // existed, so creation and first paint agree.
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
                    let key_app_handle = app.handle().clone();
                    tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                        .background_color(tauri::utils::config::Color(
                            splash_r, splash_g, splash_b, 0xff,
                        ))
                        .on_pre_key_event(move |event| {
                            core::keyboard::handle_pre_key(event, &key_app_handle)
                        })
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
            } else {
                // setup() never gets another chance to create the window: a
                // missing "main" entry (or an already-taken label) means the
                // app runs with no window, WINDOW_READY is never set, and the
                // reveal/navigate failsafes below silently skip. Say so.
                eprintln!(
                    "[boot] no webview window created: config has no \"main\" window \
                     or one already exists"
                );
            }
            // TEMP EXPERIMENT: tauri-runtime-cef defers the real initial
            // navigation until CEF acknowledges the CDP document-start message
            // it sends for the IPC initialization script. That acknowledgment
            // never arrives for custom-protocol documents, so the browser sits
            // on its inert placeholder forever (blank window, no page_load or
            // nav marks). Kick the load ourselves on standalone builds; dev
            // (devUrl present) loads fine and is left alone.
            if app.config().build.dev_url.is_none() {
                if let Some(webview) = app.get_webview_window("main") {
                    match "http://tauri.localhost/index.html".parse::<tauri::Url>() {
                        Ok(url) => match webview.navigate(url) {
                            Ok(()) => eprintln!("[temp] manual navigate issued"),
                            Err(error) => eprintln!("[temp] navigate failed: {error}"),
                        },
                        Err(error) => eprintln!("[temp] url parse failed: {error}"),
                    }
                }
            }
            // The window starts hidden (`visible: false` in tauri.conf.json)
            // and the frontend reveals it once the themed splash has painted
            // (main.tsx: first rAF → `getCurrentWindow().show()`).
            // Failsafe: if the document never loads (CEF's deferred
            // custom-protocol navigation, a module-eval crash), that show()
            // never runs and the app would be invisible — strictly worse than
            // a white frame. Reveal on a timer regardless.
            if let Some(window) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    let _ = window.show();
                });
            }
            if app.get_webview_window("main").is_some() {
                let _ = WINDOW_READY.set(std::time::Instant::now());
            }
            // Speculative parallel boot (ADR-020 move 1): run the full boot
            // pipeline while the webview loads. The `boot` invoke waits on the
            // boot stage — see commands::boot::run_preboot.
            {
                // Claim the stage BEFORE the lane exists (ADR-054): a `boot`
                // invoke cannot arrive before setup() returns, so no path can
                // observe an unclaimed stage and double-compute.
                let state = app.state::<AppState>();
                let generation = state.current_generation();
                state.claim_booting(generation);
                std::thread::Builder::new()
                    .name("preboot".into())
                    .spawn(move || commands::boot::run_preboot(handle))?;
            }
            #[cfg(debug_assertions)]
            start_deadlock_detector()?;
            let _ = SETUP_EXIT.set(std::time::Instant::now());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            boot,
            set_vault,
            create_new_vault,
            get_default_vault_parent,
            plan_obsidian_import,
            apply_obsidian_import,
            revert_obsidian_import,
            dismiss_obsidian_import,
            set_setting,
            get_system_fonts,
            get_tti_marks,
            get_clock_anchor,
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
            get_graph,
            get_nav_marks,
            autocomplete_links,
            autocomplete_tags,
            get_tag_counts,
            get_workspace_snapshot,
            load_bookmarks,
            save_bookmarks,
            list_plugins,
            set_plugin_enabled,
            run_plugin_command,
            dispatch_plugin_event,
            plugin_ui_prompt_result,
            save_workspace_snapshot,
            flush_and_close,
            list_deleted_files,
            get_deleted_file,
            restore_deleted_file,
            list_all_deleted_file_paths,
            purge_expired_deleted_files,
            save_named_workspace,
            load_named_workspace,
            list_named_workspaces,
            delete_named_workspace,
            list_vaults,
            remove_vault,
            get_unresolved_links,
            get_unlinked_mentions,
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
            tag_rename,
            tag_delete,
            search_content,
            search_files,
            write_dev_report,
            dev_console,
            run_query,
            open_canvas,
            canvas_anchor,
            save_canvas,
            create_untitled_canvas,
            classify_entry,
            open_in_system,
            read_kanban,
            parse_kanban_content,
            save_kanban,
            create_untitled_kanban,
            read_calendar,
            parse_calendar_content,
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
        ]);
    // Last mark under app control: the next call performs CEF initialize.
    let _ = BUILDER_READY.set(std::time::Instant::now());
    app
        // A failed runtime init is a reportable failure, never an abort: with
        // `panic = "abort"` an `.expect()` here turns it into SIGABRT with a
        // coredump and, launched from a desktop entry, no message at all. CEF
        // reports a lost process-singleton race this way too, and its own
        // contract says that process should exit — not die.
        .run(tauri::generate_context!())
        .unwrap_or_else(|error| {
            let reason = match &error {
                tauri::Error::Runtime(tauri_runtime::Error::WebviewRuntimeNotInstalled) => {
                    "the CEF runtime could not start (another Basalt instance is running, \
                     or the Chromium profile is stale)"
                        .to_owned()
                }
                _ => error.to_string(),
            };
            #[cfg(target_os = "windows")]
            platform::show_startup_error(&reason);
            eprintln!("Basalt failed to start: {reason}");
            std::process::exit(1);
        });
}
