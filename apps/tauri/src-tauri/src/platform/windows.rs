//! Windows-specific environment and WebView2 configuration.
//!
//! Configures Microsoft Edge WebView2 (Chromium) for optimal GPU rendering,
//! smooth animations, and stability across Windows 10/11 environments.

/// Initialize Windows-specific platform environment settings.
pub fn init() {
    configure_webview2();
}

/// Sets recommended Chromium command-line arguments for WebView2
/// to ensure hardware GPU acceleration, smooth scrolling, and zero-copy rendering.
fn configure_webview2() {
    // If user or environment already set additional arguments, don't override
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_some() {
        return;
    }

    // Recommended performance flags for desktop WebView2:
    // - enable-gpu-rasterization: GPU rasterization for smooth transforms & filters
    // - enable-zero-copy: Direct GPU buffer mapping without CPU memory copies
    // - disable-features=RendererCodeIntegrity: Prevents hooks from conflicting with third-party software
    let args = [
        "--enable-gpu-rasterization",
        "--enable-zero-copy",
        "--disable-features=RendererCodeIntegrity",
    ]
    .join(" ");

    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
}
