// Tauri's `#[tauri::command]` macro expansion hits `dependency_on_unit_never_type_fallback`
// (a rust_2024_compatibility lint, deny-by-default on current rustc) for commands that
// return a locally-defined struct. The generated wrapper is correct under the current
// edition; this only silences the future-compat lint. Revisit when migrating to edition 2024.
#![allow(dependency_on_unit_never_type_fallback)]
mod commands;
mod core;
mod error;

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
/// First webview navigation started (WebKit beginning to load the document).
pub static PAGE_LOAD_STARTED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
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

/// Milliseconds since the process started, or `None` if the anchor was not
/// initialized (should never happen — `run()` sets it first).
pub fn process_uptime_ms() -> Option<u64> {
    PROCESS_START.get().map(|t| t.elapsed().as_millis() as u64)
}

use commands::{
    autocomplete_links, autocomplete_tags, boot, calendar_activity, cleanup_assets, create_folder,
    create_note, create_untitled_calendar, create_untitled_canvas, create_untitled_drawing,
    create_untitled_kanban, create_untitled_note, delete_file, delete_paths, dispatch_plugin_event,
    get_asset_audit, get_assets, get_backlinks, get_graph, get_tag_counts, get_task_line,
    get_tasks, get_tti_marks, get_vault_tree, get_workspace, list_plugins, list_templates,
    media_server_url, move_paths, open_canvas, open_daily_note, open_note, open_vault_dialog,
    parse_drawing, plugin_ui_prompt_result, read_calendar, read_drawing, read_kanban,
    read_template, reindex_vault, rename_note, rename_path, reorganize_assets, resolve_note_kind,
    resolve_path, run_plugin_command, run_query, save_attachment, save_calendar, save_canvas,
    save_drawing, save_kanban, save_note, search_content, search_files, serialize_drawing,
    set_plugin_enabled, set_setting, set_vault, set_workspace_key, toggle_task, update_task,
    write_dev_report,
};

use commands::copy_attachment_from_path;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // WebKitGTK's DMABUF renderer stalls ~20s at webview init against the
    // NVIDIA proprietary driver on Wayland (measured: spawn→paint 23.3s →
    // 2.8s with WEBKIT_DISABLE_DMABUF_RENDERER=1). Force the non-DMABUF path
    // only when the proprietary driver is loaded — Intel/AMD keep hardware
    // compositing. Must run before any WebKitWebView is created.
    //
    // Additionally, NVIDIA drivers (555+) on Wayland trigger protocol crashes
    // ("Error 71 dispatching to Wayland display") under WebKitGTK explicit
    // sync; __NV_DISABLE_EXPLICIT_SYNC=1 resolves this without disabling
    // compositing (Tauri issue #10702).
    #[cfg(target_os = "linux")]
    {
        // On hybrid GPU systems (Intel/AMD iGPU + NVIDIA dGPU) where the Wayland
        // display is driven by the integrated GPU (Mesa), route libglvnd EGL to Mesa
        // so WebKitGTK gets direct, zero-stall hardware-accelerated DMA-BUF compositing
        // without querying the NVIDIA driver.
        let mesa_egl = std::path::Path::new("/usr/share/glvnd/egl_vendor.d/50_mesa.json");
        let has_nvidia = std::path::Path::new("/proc/driver/nvidia").exists();
        let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();

        if mesa_egl.exists()
            && has_nvidia
            && is_wayland
            && std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_none()
        {
            std::env::set_var(
                "__EGL_VENDOR_LIBRARY_FILENAMES",
                "/usr/share/glvnd/egl_vendor.d/50_mesa.json",
            );
        } else if has_nvidia && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }

        if has_nvidia && std::env::var_os("__NV_DISABLE_EXPLICIT_SYNC").is_none() {
            std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
        }

        // Force hardware compositing from frame 0 (avoids dynamic CPU->GPU switching jank)
        if std::env::var_os("WEBKIT_FORCE_COMPOSITING_MODE").is_none() {
            std::env::set_var("WEBKIT_FORCE_COMPOSITING_MODE", "1");
        }

        // Prioritize native Wayland over XWayland when running inside a Wayland compositor
        if is_wayland && std::env::var_os("GDK_BACKEND").is_none() {
            std::env::set_var("GDK_BACKEND", "wayland,x11");
        }
    }

    let _ = PROCESS_START.set(std::time::Instant::now());
    tauri::Builder::default()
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
            let handle = app.handle().clone();
            use tauri::Manager;
            if let Ok(mut g) = app.state::<AppState>().app_handle.write() {
                *g = Some(handle.clone());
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
            get_graph,
            autocomplete_links,
            autocomplete_tags,
            get_tag_counts,
            get_workspace,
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
            write_dev_report,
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
