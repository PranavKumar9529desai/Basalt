//! Native (WebKitGTK / WebView2 / WKWebView) runtime adapter via Wry.

use tauri::utils::config::{Color, WindowConfig};
use tauri::{App, Builder, DynRuntime, WebviewWindow};

pub struct Adapter;

impl Adapter {
    #[allow(dead_code)]
    #[inline]
    pub fn runtime_name() -> &'static str {
        "native"
    }

    /// Configures the Wry native webview runtime and attaches it to the Tauri builder.
    pub fn configure_builder(
        builder: Builder<DynRuntime>,
        _splash_rgb: (u8, u8, u8),
    ) -> Builder<DynRuntime> {
        let runtime = tauri_runtime_wry::Wry::default();
        builder.runtime(runtime)
    }

    /// Creates and configures the main webview window for the native runtime.
    pub fn create_main_window(
        app: &App,
        config: &WindowConfig,
        splash_rgb: (u8, u8, u8),
    ) -> tauri::Result<WebviewWindow> {
        let (r, g, b) = splash_rgb;
        tauri::WebviewWindowBuilder::from_config(app.handle(), config)?
            .background_color(Color(r, g, b, 0xff))
            .build()
    }

    /// Initial navigation kick is a no-op on Wry; the native engine navigates custom protocols automatically.
    #[inline]
    pub fn kick_initial_navigation(_app: &App) {}

    /// Formats a startup error with native-specific diagnostic explanation.
    pub fn format_startup_error(error: &tauri::Error) -> String {
        match error {
            tauri::Error::Runtime(tauri_runtime::Error::WebviewRuntimeNotInstalled) => {
                "the native webview runtime is not installed or available on this system"
                    .to_owned()
            }
            _ => error.to_string(),
        }
    }
}
