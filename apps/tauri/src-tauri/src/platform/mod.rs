//! OS-level pre-boot seam: one file per platform, one job per file.
//!
//! Thin facade over the per-OS adapters. Callers use `platform::init()`,
//! `platform::scale_factor()`, `platform::show_startup_error()` — the
//! `#[cfg]` routing lives here, OS details live in the adapter files so
//! future per-platform work lands in its own file, not a shared one.

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

/// Run OS-specific pre-initialization before creating the Tauri application or webview.
/// Must be invoked at the very beginning of `run()` before windows are spawned.
#[cfg(target_os = "linux")]
pub fn init() {
    linux::configure_graphics();
}

#[cfg(target_os = "windows")]
pub fn init() {
    windows::install_startup_diagnostics();
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
pub fn init() {}

/// Surface a fatal startup failure to the user. Release builds have no console
/// on Windows (`windows_subsystem = "windows"` detaches stdout/stderr), so a
/// CEF init failure before the webview paints would otherwise die silently:
/// persist to the crash log AND pop a native dialog. No-op on other platforms.
#[cfg(target_os = "windows")]
pub fn show_startup_error(reason: &str) {
    windows::show_startup_error(reason);
}

/// Compositor scale factor (e.g. 1.25) to feed CEF via
/// `--force-device-scale-factor`. `None` leaves CEF at its default.
///
/// Applies under Wayland too: this runtime pins Ozone to X11, so a Wayland
/// session still presents an X11/XWayland surface. Rationale and measurement:
/// docs/CURRENT_WORK.md.
#[allow(dead_code)]
#[cfg(target_os = "linux")]
pub fn scale_factor() -> Option<f32> {
    linux::compositor_scale()
}

#[allow(dead_code)]
#[cfg(not(target_os = "linux"))]
pub fn scale_factor() -> Option<f32> {
    None
}
