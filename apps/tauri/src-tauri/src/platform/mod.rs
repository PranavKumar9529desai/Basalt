//! Cross-platform environment, graphics, and webview initialization.
//!
//! Provides clean, isolated platform-specific bootstrapping for Linux, Windows,
//! and macOS to guarantee hardware-accelerated rendering, stable compositor
//! integration, and sensible defaults across all supported operating systems.

#[cfg(target_os = "linux")]
pub mod linux;

#[cfg(target_os = "windows")]
pub mod windows;

#[cfg(target_os = "macos")]
pub mod macos;

/// Run OS-specific pre-initialization before creating the Tauri application or Webview.
///
/// Must be invoked at the very beginning of `run()` before any windows or web processes
/// are spawned.
pub fn init() {
    #[cfg(target_os = "linux")]
    linux::init();

    #[cfg(target_os = "windows")]
    windows::init();

    #[cfg(target_os = "macos")]
    macos::init();
}
