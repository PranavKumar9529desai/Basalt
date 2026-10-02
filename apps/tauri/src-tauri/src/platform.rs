//! Platform-specific graphics and webview environment configuration.
//!
//! Provides an isolated, deep module seam for OS-level pre-boot setup:
//! - On Linux: Kernel DRM active display detection, hybrid GPU Mesa routing,
//!   Wayland explicit-sync crash mitigation, and hardware compositing flags.
//! - On macOS / Windows: Standard platform defaults.

/// Run OS-specific pre-initialization before creating the Tauri application or webview.
/// Must be invoked at the very beginning of `run()` before windows are spawned.
#[cfg(target_os = "linux")]
pub fn init() {
    linux::configure_graphics();
}

#[cfg(not(target_os = "linux"))]
pub fn init() {}

#[cfg(target_os = "linux")]
mod linux {
    use std::fs;
    use std::path::Path;

    pub fn configure_graphics() {
        configure_hybrid_graphics();
        configure_compositing();
        configure_display_backend();
    }

    /// Detects active display controller and configures EGL/DMABUF to avoid
    /// hybrid GPU stalls while keeping full hardware acceleration enabled.
    fn configure_hybrid_graphics() {
        // Honor explicit user/environment overrides unconditionally
        if std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_some()
            || std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_some()
        {
            return;
        }

        let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
        let has_nvidia = Path::new("/proc/driver/nvidia").exists();

        if has_nvidia {
            // Prevent Wayland explicit-sync protocol crash (Error 71) on NVIDIA drivers (Tauri #10702)
            if is_wayland && std::env::var_os("__NV_DISABLE_EXPLICIT_SYNC").is_none() {
                std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
            }

            // Query kernel DRM to see which driver physically owns the connected monitor
            let active_driver = detect_active_display_driver();

            match active_driver.as_deref() {
                Some("i915") | Some("xe") | Some("amdgpu") | Some("radeon") => {
                    // Hybrid laptop: active monitor is connected to Intel or AMD iGPU.
                    // In GLVND, 10_nvidia.json precedes 50_mesa.json alphabetically, which
                    // causes WebKitGTK to hang for ~23s trying to allocate NVIDIA buffers
                    // for an Intel/AMD Wayland display.
                    // Routing EGL to Mesa allows WebKitGTK to use native hardware DMA-BUF
                    // without stalling or falling back to CPU software rendering.
                    if is_wayland {
                        if let Some(mesa_path) = find_mesa_egl_config() {
                            std::env::set_var("__EGL_VENDOR_LIBRARY_FILENAMES", mesa_path);
                        }
                    }
                }
                Some("nvidia") => {
                    // Pure NVIDIA desktop or dedicated dGPU MUX: monitor is on the NVIDIA card.
                    // Do NOT force Mesa. Let WebKitGTK use the NVIDIA driver with explicit sync disabled.
                }
                _ => {
                    // Headless, VM (virtio-gpu), or unreadable DRM: leave system defaults intact.
                }
            }
        }
    }

    /// Inspect `/sys/class/drm` to determine the kernel driver of the active display.
    fn detect_active_display_driver() -> Option<String> {
        let drm_dir = fs::read_dir("/sys/class/drm").ok()?;
        for entry in drm_dir.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();

            // Match display connectors, e.g. "card2-eDP-1", "card0-DP-1", "card1-HDMI-A-1"
            if name_str.contains('-') && name_str.starts_with("card") {
                let status_path = entry.path().join("status");
                if let Ok(status) = fs::read_to_string(status_path) {
                    if status.trim() == "connected" {
                        // Extract base card identifier, e.g. "card2" from "card2-eDP-1"
                        let card_prefix = name_str.split('-').next()?;
                        let driver_path = Path::new("/sys/class/drm")
                            .join(card_prefix)
                            .join("device/driver");
                        if let Ok(target) = fs::read_link(driver_path) {
                            return target.file_name().map(|n| n.to_string_lossy().to_string());
                        }
                    }
                }
            }
        }
        None
    }

    /// Searches standard GLVND vendor configuration paths across distributions
    /// (FHS, /usr/local, and NixOS).
    fn find_mesa_egl_config() -> Option<&'static str> {
        const CANDIDATE_PATHS: &[&str] = &[
            "/usr/share/glvnd/egl_vendor.d/50_mesa.json",
            "/usr/local/share/glvnd/egl_vendor.d/50_mesa.json",
            "/run/current-system/sw/share/glvnd/egl_vendor.d/50_mesa.json",
        ];
        CANDIDATE_PATHS
            .iter()
            .copied()
            .find(|&path| Path::new(path).exists())
    }

    /// Ensures WebKitGTK hardware compositing is active from frame 0
    /// avoiding dynamic CPU->GPU switching jank.
    fn configure_compositing() {
        if std::env::var_os("WEBKIT_FORCE_COMPOSITING_MODE").is_none() {
            std::env::set_var("WEBKIT_FORCE_COMPOSITING_MODE", "1");
        }
    }

    /// Prioritizes native Wayland over XWayland when running under Wayland.
    fn configure_display_backend() {
        if std::env::var_os("WAYLAND_DISPLAY").is_some() && std::env::var_os("GDK_BACKEND").is_none() {
            std::env::set_var("GDK_BACKEND", "wayland,x11");
        }
    }
}
