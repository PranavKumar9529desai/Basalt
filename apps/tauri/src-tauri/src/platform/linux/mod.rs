//! Linux platform graphics configuration and display server integration.
//!
//! Architecture:
//! - `detection`: Strongly-typed, pure inspection of kernel DRM and session state.
//! - `quirks`: Pure decision engine mapping topology to environment actions.
//! - `quirks_tests`: Automated unit tests for all GPU/compositor combinations.
//! - `mod.rs`: Thin imperative adapter applying resolved quirks at early boot.

pub mod detection;
pub mod quirks;

#[cfg(test)]
mod quirks_tests;

/// Configure Linux graphics environment before GTK / WebKit / CEF initialization.
/// Must be invoked at the very beginning of application startup before windows are spawned.
pub fn configure_graphics() {
    let topology = detection::inspect_system_topology();
    let quirks = quirks::resolve_graphics_quirks(&topology);

    for quirk in quirks {
        if std::env::var_os(quirk.key).is_none() {
            std::env::set_var(quirk.key, quirk.value);
        }
    }
}

/// Compositor-reported scale factor (Hyprland `scale:`, wlroots, KDE), then
/// the usual env overrides. `None` when nothing can be queried.
#[allow(dead_code)]
pub fn compositor_scale() -> Option<f32> {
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
