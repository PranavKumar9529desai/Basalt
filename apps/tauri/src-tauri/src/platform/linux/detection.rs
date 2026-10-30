//! Linux graphics and display topology detection.
//! Inspects kernel DRM, PCI descriptors, session type, and compositor info.
//! Pure data structures with no side effects.

use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionType {
    Wayland,
    X11,
    Headless,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Compositor {
    Hyprland,
    KdePlasma,
    Gnome,
    Sway,
    Other(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GpuVendor {
    Intel,
    Nvidia,
    Amd,
    Other(u16),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GpuDevice {
    pub vendor: GpuVendor,
    pub driver: Option<String>,
    pub is_boot_display: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemTopology {
    pub session: SessionType,
    pub compositor: Option<Compositor>,
    pub is_hyprland: bool,
    pub gpus: Vec<GpuDevice>,
    pub has_nvidia_driver: bool,
    pub user_overrides_active: bool,
}

/// Detect the active display session (Wayland, X11, or Headless).
pub fn detect_session_type() -> SessionType {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        SessionType::Wayland
    } else if std::env::var_os("DISPLAY").is_some() {
        SessionType::X11
    } else {
        SessionType::Headless
    }
}

/// Detect active desktop compositor on Wayland or X11.
pub fn detect_compositor() -> Option<Compositor> {
    let desktop = std::env::var("XDG_CURRENT_DESKTOP")
        .or_else(|_| std::env::var("XDG_SESSION_DESKTOP"))
        .ok()?;
    let lower = desktop.to_lowercase();
    if lower.contains("hyprland") {
        Some(Compositor::Hyprland)
    } else if lower.contains("kde") || lower.contains("plasma") {
        Some(Compositor::KdePlasma)
    } else if lower.contains("gnome") {
        Some(Compositor::Gnome)
    } else if lower.contains("sway") {
        Some(Compositor::Sway)
    } else {
        Some(Compositor::Other(desktop))
    }
}

/// Check if the user has specified explicit GPU overrides.
pub fn has_user_gpu_overrides() -> bool {
    std::env::var_os("DRI_PRIME").is_some()
        || std::env::var_os("__NV_PRIME_RENDER_OFFLOAD").is_some()
        || std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_some()
        || std::env::var_os("BASALT_DISABLE_GPU").is_some()
}

/// Enumerate GPUs by inspecting `/sys/class/drm`.
pub fn enumerate_gpus() -> Vec<GpuDevice> {
    let mut gpus = Vec::new();
    let Ok(entries) = fs::read_dir("/sys/class/drm") else {
        return gpus;
    };

    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();

        // Match base cards: "card0", "card1", "card2" (ignore connector subdirectories like "card0-DP-1")
        if !name_str.starts_with("card") || name_str.contains('-') {
            continue;
        }

        let card_path = entry.path();
        let vendor = parse_pci_vendor(&card_path.join("device/vendor"));
        let driver = read_driver_name(&card_path.join("device/driver"));
        let is_boot_display = check_boot_display(&card_path);

        gpus.push(GpuDevice {
            vendor,
            driver,
            is_boot_display,
        });
    }

    gpus
}

fn parse_pci_vendor(vendor_path: &Path) -> GpuVendor {
    if let Ok(raw) = fs::read_to_string(vendor_path) {
        let trimmed = raw.trim();
        let hex_str = trimmed.strip_prefix("0x").unwrap_or(trimmed);
        if let Ok(id) = u16::from_str_radix(hex_str, 16) {
            return match id {
                0x8086 => GpuVendor::Intel,
                0x10de => GpuVendor::Nvidia,
                0x1002 => GpuVendor::Amd,
                other => GpuVendor::Other(other),
            };
        }
    }
    GpuVendor::Other(0)
}

fn read_driver_name(driver_path: &Path) -> Option<String> {
    let target = fs::read_link(driver_path).ok()?;
    target.file_name().map(|n| n.to_string_lossy().to_string())
}

fn check_boot_display(card_path: &Path) -> bool {
    let boot_vga = card_path.join("device/boot_vga");
    if let Ok(s) = fs::read_to_string(boot_vga) {
        if s.trim() == "1" {
            return true;
        }
    }
    let boot_disp = card_path.join("boot_display");
    if let Ok(s) = fs::read_to_string(boot_disp) {
        if s.trim() == "1" {
            return true;
        }
    }
    false
}

/// Inspect the complete system graphics topology.
pub fn inspect_system_topology() -> SystemTopology {
    let session = detect_session_type();
    let compositor = detect_compositor();
    let is_hyprland = matches!(compositor, Some(Compositor::Hyprland));
    let gpus = enumerate_gpus();
    let has_nvidia_driver = Path::new("/proc/driver/nvidia").exists()
        || gpus.iter().any(|g| g.vendor == GpuVendor::Nvidia && g.driver.as_deref() == Some("nvidia"));
    let user_overrides_active = has_user_gpu_overrides();

    SystemTopology {
        session,
        compositor,
        is_hyprland,
        gpus,
        has_nvidia_driver,
        user_overrides_active,
    }
}
