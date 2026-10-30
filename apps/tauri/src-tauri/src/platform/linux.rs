//! Linux pre-boot: kernel DRM display detection, hybrid GPU Mesa routing,
//! Wayland explicit-sync crash mitigation.
use std::fs;
use std::path::Path;

pub fn configure_graphics() {
    configure_hybrid_graphics();
    configure_display_backend();
}

/// Detects active display controller and configures EGL/DMABUF to avoid
/// hybrid GPU stalls while keeping full hardware acceleration enabled.
fn configure_hybrid_graphics() {
    let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    let has_nvidia = Path::new("/proc/driver/nvidia").exists();

    // Prevent Wayland explicit-sync protocol crash (Error 71) on NVIDIA drivers (Tauri #10702)
    // Must be set even when __NV_PRIME_RENDER_OFFLOAD is set.
    if has_nvidia && is_wayland && std::env::var_os("__NV_DISABLE_EXPLICIT_SYNC").is_none() {
        std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
    }

    // WebKitGTK's DMABUF renderer on Hyprland has a known upstream protocol deadlock / crash (WebKitGTK Bug 280210, Tauri #9394).
    #[cfg(feature = "native")]
    {
        let is_hyprland = std::env::var("XDG_CURRENT_DESKTOP")
            .map(|d| d.to_lowercase().contains("hyprland"))
            .unwrap_or(false);
        if is_wayland && is_hyprland && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }

    // Honor explicit user/environment overrides unconditionally for EGL vendor routing
    if std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_some()
        || std::env::var_os("__NV_PRIME_RENDER_OFFLOAD").is_some()
    {
        return;
    }

    if has_nvidia {
        // Query kernel DRM to see which driver physically owns the connected monitor
        let active_driver = detect_active_display_driver();

        match active_driver.as_deref() {
            Some("i915") | Some("xe") | Some("amdgpu") | Some("radeon") => {
                // Hybrid laptop: active monitor is connected to Intel or AMD iGPU.
                // In GLVND, 10_nvidia.json precedes 50_mesa.json alphabetically, which
                // causes the GL stack to hang for ~23s trying to allocate NVIDIA buffers
                // for an Intel/AMD Wayland display.
                // Routing EGL to Mesa allows Chromium to use native hardware DMA-BUF
                // without stalling or falling back to CPU software rendering.
                if is_wayland {
                    if let Some(mesa_path) = find_mesa_egl_config() {
                        std::env::set_var("__EGL_VENDOR_LIBRARY_FILENAMES", mesa_path);
                    }
                }
            }
            Some("nvidia") => {
                // Pure NVIDIA desktop or dedicated dGPU MUX: monitor is on the NVIDIA card.
                // Do NOT force Mesa. Let Chromium use the NVIDIA driver with explicit sync disabled.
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

/// Compositor-reported scale factor (Hyprland `scale:`, wlroots, KDE), then
/// the usual env overrides. `None` when nothing can be queried.
#[allow(dead_code)]
pub fn compositor_scale() -> Option<f32> {
    // `hyprctl` needs its subcommand — bare `hyprctl` prints usage text with
    for (cmd, args) in [("hyprctl", &["monitors"][..]), ("wlr-randr", &[])] {
        if let Ok(out) = std::process::Command::new(cmd).args(args).output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let t = line.trim();
                if let Some(v) = t.strip_prefix("scale:").map(str::trim) {
                    if let Ok(f) = v.parse::<f32>() {
                        if f > 0.0 {
                            return Some(f);
                        }
                    }
                }
            }
        }
    }
    if let Ok(v) = std::env::var("GDK_SCALE") {
        if let Ok(f) = v.parse::<f32>() {
            if f > 0.0 {
                return Some(f);
            }
        }
    }
    if let Ok(v) = std::env::var("QT_SCALE_FACTOR") {
        if let Ok(f) = v.parse::<f32>() {
            if f > 0.0 {
                return Some(f);
            }
        }
    }
    None
}

/// Prioritizes native Wayland over XWayland when running under Wayland.
fn configure_display_backend() {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() && std::env::var_os("GDK_BACKEND").is_none() {
        std::env::set_var("GDK_BACKEND", "wayland,x11");
    }
}
