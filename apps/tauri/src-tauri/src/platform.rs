//! Platform-specific graphics and webview environment configuration.
//!
//! Provides an isolated, deep module seam for OS-level pre-boot setup:
//! - On Linux: Kernel DRM active display detection, hybrid GPU Mesa routing,
//!   Wayland explicit-sync crash mitigation.
//! - On macOS / Windows: Standard platform defaults.

/// Run OS-specific pre-initialization before creating the Tauri application or webview.
/// Must be invoked at the very beginning of `run()` before windows are spawned.
#[cfg(target_os = "linux")]
pub fn init() {
    linux::configure_graphics();
}

#[cfg(not(target_os = "linux"))]
pub fn init() {}

/// Returns the compositor-configured scale factor (e.g. 1.25) to feed CEF via
/// `--force-device-scale-factor`.
///
/// Needed under Wayland too: `tauri-runtime-cef` pins the Ozone backend to X11
/// unconditionally ("Force X11 usage on Linux"), so a Wayland session still
/// presents an X11/XWayland surface. Chromium's X11 backend never reads the
/// compositor's fractional scale — a 1.25 panel arrives at the X screen as
/// 1920x1080, so the app rasterises 1 device px per CSS px and draws everything
/// 0.8x too small. X11 honours the switch, so forwarding the detected factor
/// repairs layout, font rasterisation and pointer mapping at once.
/// `issues.chromium.org/40604649` (switch ignored) is about native
/// Ozone/**Wayland** — a backend this runtime never selects.
#[cfg(target_os = "linux")]
pub fn scale_factor() -> Option<f32> {
    linux::detect_scale_factor()
}

#[cfg(not(target_os = "linux"))]
pub fn scale_factor() -> Option<f32> {
    None
}


#[cfg(target_os = "linux")]
mod linux {
    use std::fs;
    use std::path::Path;

    pub fn configure_graphics() {
        configure_hybrid_graphics();
        configure_display_backend();
    }

    /// Detects active display controller and configures EGL/DMABUF to avoid
    /// hybrid GPU stalls while keeping full hardware acceleration enabled.
    fn configure_hybrid_graphics() {
        // Honor explicit user/environment overrides unconditionally
        if std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_some()
            || std::env::var_os("__NV_PRIME_RENDER_OFFLOAD").is_some()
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

    /// Compositor-reported fractional scale (e.g. Hyprland `scale:`, wlroots,
    /// KDE), falling back to the usual env overrides. Returns `None` when the
    /// compositor can't be queried.
    ///
    /// Every entry needs a *working* subcommand: `hyprctl` with no argument
    /// prints usage text and no `scale:` line, which silently falls through to
    /// the env defaults. `GDK_SCALE=1` would then pass
    /// `--force-device-scale-factor=1` — the app stays at DPR 1 and the panel
    /// looks exactly as broken as before, with no error anywhere.
    pub fn detect_scale_factor() -> Option<f32> {
        for (cmd, args) in [
            ("hyprctl", &["monitors"][..]),
            ("wlr-randr", &[]),
            ("kscreen-doctor", &["-o"][..]),
        ] {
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
}

// ─────────────────────────────────────────────────────────────────────────────
// Cross-Platform Path & Vault Operations (Windows, macOS, Linux)
// ─────────────────────────────────────────────────────────────────────────────

use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use crate::error::AppError;

/// Returns the system default parent directory for new vaults.
/// Uses dunce/basalt_types path simplification so Windows paths do not get unexpected `\\?\` verbatim prefixes.
pub fn get_default_vault_parent(app: &AppHandle) -> Option<String> {
    let raw = app.path()
        .document_dir()
        .ok()
        .or_else(|| app.path().home_dir().ok())?;
    let simplified = basalt_types::path_utils::simplified(&raw);
    Some(simplified.to_string_lossy().to_string())
}

/// Validates a vault folder name against cross-platform filesystem constraints.
/// Enforces rules across Windows (FAT/NTFS, DOS device names), macOS (HFS+/APFS), and Linux (ext4/btrfs).
pub fn validate_vault_name(name: &str) -> Result<(), &'static str> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Vault name cannot be empty");
    }
    if trimmed.len() > 255 {
        return Err("Vault name is too long (maximum 255 characters)");
    }
    // Prohibit cross-platform forbidden filename characters:
    // Path separators: / and \
    // Windows/FAT/NTFS forbidden: : * ? " < > |
    // Control characters (0..=31)
    for c in trimmed.chars() {
        if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'..='\x1f') {
            return Err("Vault name contains invalid characters (/, \\, :, *, ?, \", <, >, |)");
        }
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err("Vault name cannot contain relative path segments (..)");
    }
    // Windows forbids trailing dot and trailing space
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("Vault name cannot end with a dot or space");
    }
    // Windows reserved device names (CON, PRN, AUX, NUL, COM1..9, LPT1..9)
    let stem = trimmed.split('.').next().unwrap_or(trimmed).to_ascii_uppercase();
    const RESERVED_NAMES: &[&str] = &[
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED_NAMES.contains(&stem.as_str()) {
        return Err("Vault name cannot use a reserved system device name (e.g. CON, PRN, AUX, NUL)");
    }
    Ok(())
}

/// Resolves a user-provided parent directory across platforms.
/// Handles shell tilde expansion (`~` or `~/...` on Unix/macOS/Windows) and canonicalizes
/// while avoiding Windows UNC verbatim prefix issues.
pub fn resolve_parent_path(parent_path: &str, app: &AppHandle) -> Result<PathBuf, AppError> {
    let trimmed = parent_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("Parent location cannot be empty".to_string()));
    }

    // Expand ~ / ~/ on Unix and Windows if entered by user
    let expanded: PathBuf = if trimmed == "~" {
        app.path()
            .home_dir()
            .map_err(|e| AppError::Io(format!("Failed to resolve home directory: {e}")))?
    } else if let Some(sub) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        let home = app.path()
            .home_dir()
            .map_err(|e| AppError::Io(format!("Failed to resolve home directory: {e}")))?;
        home.join(sub)
    } else {
        PathBuf::from(trimmed)
    };

    let sanitized = basalt_types::path_utils::sanitize_path_for_fs(&expanded.to_string_lossy());
    let canonical = basalt_types::path_utils::canonicalize(&sanitized)
        .map_err(|e| AppError::Validation(format!("Invalid parent location '{trimmed}': {e}")))?;

    if !canonical.is_dir() {
        return Err(AppError::Validation("Selected parent location is not a directory".to_string()));
    }

    Ok(canonical)
}

/// Creates a new vault folder on disk with an initial starter note, returning the canonical vault path.
pub fn create_vault_folder(
    parent_path: &str,
    name: &str,
    app: &AppHandle,
) -> Result<PathBuf, AppError> {
    validate_vault_name(name).map_err(|msg| AppError::Validation(msg.to_string()))?;
    let clean_name = name.trim();

    let parent_root = resolve_parent_path(parent_path, app)?;
    let vault_dir = parent_root.join(clean_name);

    if vault_dir.exists() {
        return Err(AppError::Validation(format!(
            "A folder named '{clean_name}' already exists at this location"
        )));
    }

    std::fs::create_dir_all(&vault_dir).map_err(|e| {
        AppError::Io(format!("Failed to create vault folder '{clean_name}': {e}"))
    })?;

    // Create an initial starter note so the vault is ready to use immediately
    let welcome_path = vault_dir.join("Welcome.md");
    let welcome_content = "# Welcome to Basalt\n\nYour new vault has been created and is ready to use.\n\n- **Fast & Local**: Your notes are plain Markdown files stored on your disk.\n- **Links**: Connect notes using `[[Wikilinks]]`.\n- **Search**: Press `Ctrl+O` (or `Cmd+O` on macOS) to quickly find and jump between notes.\n";
    let _ = std::fs::write(&welcome_path, welcome_content);

    let canonical = basalt_types::path_utils::canonicalize(&vault_dir).unwrap_or(vault_dir);
    Ok(canonical)
}
