//! CEF (Chromium Embedded Framework) runtime adapter.

use tauri::utils::config::{Color, WindowConfig};
use tauri::{App, Builder, DynRuntime, Manager, WebviewWindow};
use tauri_runtime_cef::WebviewWindowBuilderCefExt;

pub struct Adapter;

impl Adapter {
    #[allow(dead_code)]
    #[inline]
    pub fn runtime_name() -> &'static str {
        "cef"
    }

    /// Configures the CEF runtime and attaches it to the Tauri builder.
    pub fn configure_builder(
        builder: Builder<DynRuntime>,
        splash_rgb: (u8, u8, u8),
    ) -> Builder<DynRuntime> {
        let (splash_r, splash_g, splash_b) = splash_rgb;
        let scale_arg = crate::platform::scale_factor().map(|f| f.to_string());
        let mut runtime = tauri_runtime_cef::Cef::default();

        // Single-origin SPA: Chromium's spare renderer is pure idle overhead here.
        runtime = runtime.disable_features(["SpareRendererForSitePerProcess"]);

        // Pre-document Chromium clear colour: the active theme's `--sat-surface-1`.
        runtime = runtime.with_settings(move |s| {
            s.background_color = 0xFF00_0000
                | (u32::from(splash_r) << 16)
                | (u32::from(splash_g) << 8)
                | u32::from(splash_b);
        });

        if let Some(scale) = scale_arg {
            runtime = runtime.command_line_arg("force-device-scale-factor", Some(scale));
        }

        // CDP for chrome://inspect and scripted profiling. Loopback-only and unauthenticated.
        if cfg!(debug_assertions) || std::env::var_os("BASALT_CDP").is_some() {
            runtime = runtime.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port {
                port: 9222,
                allowed_origins: Vec::new(),
            });
        }

        builder.runtime(runtime)
    }

    /// Creates and configures the main webview window with CEF-specific extensions.
    pub fn create_main_window(
        app: &App,
        config: &WindowConfig,
        splash_rgb: (u8, u8, u8),
    ) -> tauri::Result<WebviewWindow> {
        let (r, g, b) = splash_rgb;
        let key_app_handle = app.handle().clone();

        tauri::WebviewWindowBuilder::from_config(app.handle(), config)?
            .background_color(Color(r, g, b, 0xff))
            .on_pre_key_event(move |event| {
                crate::core::keyboard::handle_pre_key(event, &key_app_handle)
            })
            .on_frame_event(|event| {
                if !event.is_main {
                    return;
                }
                let now = std::time::Instant::now();
                match event.kind {
                    tauri_runtime_cef::FrameEventKind::NavigationStarted { url }
                        if url.scheme() != "data" =>
                    {
                        let _ = crate::NAV_STARTED.set(now);
                    }
                    tauri_runtime_cef::FrameEventKind::LoadingStateChanged { is_loading: true }
                        if crate::NAV_STARTED.get().is_some() =>
                    {
                        let _ = crate::PAGE_NAV_BEGAN.set(now);
                    }
                    _ => {}
                }
            })
            .build()
    }

    /// CEF deferred navigation workaround: kicks load on standalone builds.
    pub fn kick_initial_navigation(app: &App) {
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
    }

    /// Formats a startup error with CEF-specific diagnostic explanation.
    pub fn format_startup_error(error: &tauri::Error) -> String {
        match error {
            tauri::Error::Runtime(tauri_runtime::Error::WebviewRuntimeNotInstalled) => {
                "the CEF runtime could not start (another Basalt instance is running, \
                 or the Chromium profile is stale)"
                    .to_owned()
            }
            _ => error.to_string(),
        }
    }
}
