#[cfg(test)]
mod tests {
    use super::super::detection::{Compositor, GpuDevice, GpuVendor, SessionType, SystemTopology};
    use super::super::quirks::resolve_graphics_quirks;

    #[test]
    fn test_intel_only_wayland_has_no_nvidia_quirks_and_enables_wayland() {
        let topology = SystemTopology {
            session: SessionType::Wayland,
            compositor: Some(Compositor::Gnome),
            is_hyprland: false,
            gpus: vec![GpuDevice {
                vendor: GpuVendor::Intel,
                driver: Some("i915".into()),
                is_boot_display: true,
            }],
            has_nvidia_driver: false,
            user_overrides_active: false,
        };

        let quirks = resolve_graphics_quirks(&topology);
        // Only GDK_BACKEND should be set; zero NVIDIA quirks, no DMA-BUF disabling
        assert_eq!(quirks.len(), 1);
        assert_eq!(quirks[0].key, "GDK_BACKEND");
        assert_eq!(quirks[0].value, "wayland,x11");
        assert!(quirks.iter().all(|q| q.key != "WEBKIT_DISABLE_DMABUF_RENDERER"));
        assert!(quirks.iter().all(|q| q.key != "__EGL_VENDOR_LIBRARY_FILENAMES"));
    }

    #[test]
    fn test_amd_only_wayland_has_no_nvidia_quirks() {
        let topology = SystemTopology {
            session: SessionType::Wayland,
            compositor: Some(Compositor::Sway),
            is_hyprland: false,
            gpus: vec![GpuDevice {
                vendor: GpuVendor::Amd,
                driver: Some("amdgpu".into()),
                is_boot_display: true,
            }],
            has_nvidia_driver: false,
            user_overrides_active: false,
        };

        let quirks = resolve_graphics_quirks(&topology);
        assert_eq!(quirks.len(), 1);
        assert_eq!(quirks[0].key, "GDK_BACKEND");
    }

    #[test]
    fn test_hybrid_intel_and_nvidia_on_hyprland_applies_explicit_sync_quirks_without_disabling_dmabuf() {
        let topology = SystemTopology {
            session: SessionType::Wayland,
            compositor: Some(Compositor::Hyprland),
            is_hyprland: true,
            gpus: vec![
                GpuDevice {
                    vendor: GpuVendor::Intel,
                    driver: Some("i915".into()),
                    is_boot_display: true,
                },
                GpuDevice {
                    vendor: GpuVendor::Nvidia,
                    driver: Some("nvidia".into()),
                    is_boot_display: false,
                },
            ],
            has_nvidia_driver: true,
            user_overrides_active: false,
        };

        let quirks = resolve_graphics_quirks(&topology);
        let keys: Vec<&str> = quirks.iter().map(|q| q.key).collect();

        assert!(keys.contains(&"GDK_BACKEND"));
        assert!(keys.contains(&"__NV_DISABLE_EXPLICIT_SYNC"));
        assert!(keys.contains(&"__GL_THREADED_OPTIMIZATIONS"));

        // Critical: never disable DMA-BUF or force Mesa vendor library
        assert!(!keys.contains(&"WEBKIT_DISABLE_DMABUF_RENDERER"));
        assert!(!keys.contains(&"__EGL_VENDOR_LIBRARY_FILENAMES"));
    }

    #[test]
    fn test_nvidia_x11_session_applies_no_wayland_quirks() {
        let topology = SystemTopology {
            session: SessionType::X11,
            compositor: None,
            is_hyprland: false,
            gpus: vec![GpuDevice {
                vendor: GpuVendor::Nvidia,
                driver: Some("nvidia".into()),
                is_boot_display: true,
            }],
            has_nvidia_driver: true,
            user_overrides_active: false,
        };

        let quirks = resolve_graphics_quirks(&topology);
        assert!(quirks.is_empty());
    }

    #[test]
    fn test_user_explicit_override_prevents_all_automatic_quirks() {
        let topology = SystemTopology {
            session: SessionType::Wayland,
            compositor: Some(Compositor::Hyprland),
            is_hyprland: true,
            gpus: vec![GpuDevice {
                vendor: GpuVendor::Nvidia,
                driver: Some("nvidia".into()),
                is_boot_display: true,
            }],
            has_nvidia_driver: true,
            user_overrides_active: true, // User set DRI_PRIME or __NV_PRIME_RENDER_OFFLOAD
        };

        let quirks = resolve_graphics_quirks(&topology);
        assert!(quirks.is_empty(), "User overrides must be honored unconditionally");
    }
}
