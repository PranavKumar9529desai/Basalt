//! Pure decision engine for Linux graphics and compositor quirks.
//! Evaluates a `SystemTopology` and returns required environment actions.
//! Zero side effects, fully testable in CI.

use super::detection::{GpuVendor, SessionType, SystemTopology};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuirkAction {
    pub key: &'static str,
    pub value: &'static str,
    pub reason: &'static str,
}

/// Evaluates a `SystemTopology` and produces the list of environment quirks to apply.
/// Follows industry best practices from Chromium, Zed, and the webkit2gtk-nvidia-quirk crate.
pub fn resolve_graphics_quirks(topology: &SystemTopology) -> Vec<QuirkAction> {
    let mut actions = Vec::new();

    // 1. Explicit user overrides take absolute precedence (Zed Tier 1 rule)
    if topology.user_overrides_active {
        return actions;
    }

    // 2. Ensure native Wayland display backend under Wayland
    if topology.session == SessionType::Wayland {
        actions.push(QuirkAction {
            key: "GDK_BACKEND",
            value: "wayland,x11",
            reason: "Prioritize native Wayland display backend over XWayland",
        });
    }

    // 3. NVIDIA Wayland explicit-sync protocol crash mitigation (Tauri #10702 / WebKit Bug #280210)
    // On Wayland compositors (Hyprland, Plasma 6, GNOME), WebKitGTK's Wayland surface commit
    // omits the acquire point under the wp_linux_drm_syncobj_v1 protocol, triggering
    // "Error 71 (Protocol error) dispatching to Wayland display".
    // Disabling NVIDIA explicit sync stops the protocol crash while keeping zero-copy DMA-BUF fully intact.
    let has_nvidia = topology.has_nvidia_driver
        || topology.gpus.iter().any(|g| g.vendor == GpuVendor::Nvidia);

    if topology.session == SessionType::Wayland && has_nvidia {
        actions.push(QuirkAction {
            key: "__NV_DISABLE_EXPLICIT_SYNC",
            value: "1",
            reason: "Disable NVIDIA explicit sync to prevent Wayland protocol Error 71",
        });
        actions.push(QuirkAction {
            key: "__GL_THREADED_OPTIMIZATIONS",
            value: "0",
            reason: "Disable threaded GL optimizations to prevent WebKitGTK context deadlocks",
        });
    }

    // INVARIANT (CRITICAL PERFORMANCE CONTRACT):
    // - WEBKIT_DISABLE_DMABUF_RENDERER MUST NEVER BE SET TO 1.
    //   Disabling DMA-BUF forces WebKitGTK to fall back to CPU shared memory (SHM) copies,
    //   shuttling 500 MB/sec of uncompressed pixels over Unix domain sockets, which makes
    //   60 FPS WebGL rendering impossible at 25k note scale.
    // - __EGL_VENDOR_LIBRARY_FILENAMES MUST NEVER BE HARDCODED.
    //   Hardcoding a specific vendor JSON breaks hybrid multi-GPU setups (e.g. Intel+NVIDIA)
    //   and forces cross-GPU PCIe bus transfers. Let GDK and the Wayland compositor negotiate
    //   the matching GPU device natively.

    actions
}
