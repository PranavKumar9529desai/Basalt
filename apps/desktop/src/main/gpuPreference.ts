//! GPU selection for the Electron host — cross-platform, opt-in, fail-safe.
//!
//! Modern Electron apps do not pick GPU backends; they let Chromium decide per
//! machine and expose a *user* control plus a visible failure state (VS Code's
//! `disable-hardware-acceleration` setting, Obsidian's hardware-acceleration
//! toggle). We follow the same shape: the persisted value lives in Rust's
//! `config.json` (settings UI → `set_setting`), the core mirrors it into
//! `userData/gpu-preference.json`, and this module turns it into switches at
//! boot — the only point where Chromium's GPU process can still be influenced.
//!
//! Per-platform reality (there is no portable "use the fast GPU" switch):
//!   - macOS: `--force_high_performance_gpu` exists and is honoured.
//!   - Windows: no supported per-app switch (chromium 393263507); the OS
//!     per-app preference is the real control, so we detect and report instead
//!     of pretending to force.
//!   - Linux: **nothing to force.** Measured on a hybrid Wayland box: Chromium
//!     already picks the NVIDIA adapter on its own (`getGPUInfo` → 0x10de) with
//!     no switches, while pinning `render-node-override` + `use-gl=angle` +
//!     `use-angle=gl` still trips the Wayland/Vulkan rejection
//!     (`wayland_surface_factory.cc:249`) and the window dies with
//!     "Error reading events from display: Broken pipe". The supported fallback
//!     on Linux is XWayland, which is a bigger decision than a GPU preference,
//!     so we report the active adapter and leave the choice to the platform.
//!
//! Fail-safe: if the GPU process dies under a discrete preference we relaunch
//! once on the platform default, so a bad driver cannot crash-loop the editor.

import { app } from "electron";
import fs from "node:fs";
import path from "node:path";

export type GpuPreference = "auto" | "discrete";

export interface GpuPlan {
  /** Chromium switches to append, in order. */
  switches: Array<[name: string, value?: string]>;
  /** Human-readable reason, logged at boot. */
  note: string;
}

export interface AppliedGpuPreference extends GpuPlan {
  mode: GpuPreference;
  /** DRM node pinned on Linux, if any. */
  renderNode: string | null;
  /** True when a previous discrete attempt died and this launch fell back. */
  fellBack: boolean;
}

const PREFERENCE_FILE = "gpu-preference.json";
/**
 * Written before a discrete launch starts, deleted once the app has survived
 * `SURVIVAL_MS`. Its presence at boot therefore means the previous attempt died
 * early — a GPU/display crash is exactly that, and it needs to be detected
 * without relying on catching the dying process.
 */
const PENDING_MARKER = "gpu-preference.pending";
const SURVIVAL_MS = 15_000;

function pendingMarkerPath(): string {
  return path.join(app.getPath("userData"), PENDING_MARKER);
}

function readStoredPreference(): GpuPreference {
  try {
    const raw = JSON.parse(
      fs.readFileSync(
        path.join(app.getPath("userData"), PREFERENCE_FILE),
        "utf-8",
      ),
    ) as { mode?: unknown };
    return raw.mode === "discrete" ? "discrete" : "auto";
  } catch {
    return "auto";
  }
}

/** Wayland session? Both vars are set by every compositor we support. */
function isWayland(): boolean {
  return (
    process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY
  );
}

/**
 * Switches for a preference on this platform. Pure apart from the environment
 * and sysfs, so it stays testable and the reason is always written down.
 */
export function planGpu(
  preference: GpuPreference,
  platform: NodeJS.Platform = process.platform,
): GpuPlan & { renderNode: string | null } {
  if (preference !== "discrete") {
    return { switches: [], note: "platform default", renderNode: null };
  }
  if (platform === "darwin") {
    // macOS switches adapters itself; this pins the high-performance one.
    return {
      switches: [["force_high_performance_gpu"]],
      note: "macOS: pin the high-performance adapter",
      renderNode: null,
    };
  }
  if (platform === "linux") {
    // Deliberately no switches: see the module comment. Measured on a hybrid
    // Wayland box — Chromium already picks the discrete adapter by itself, and
    // pinning one (with ANGLE forced to GL) still trips the Wayland/Vulkan
    // rejection and kills the window. The supported fallback is XWayland, which
    // is a bigger decision than a GPU preference, so we report and leave it.
    return {
      switches: [],
      note: isWayland()
        ? "Wayland: Chromium picks the adapter (forcing one breaks presentation)"
        : "X11: Chromium picks the adapter",
      renderNode: null,
    };
  }
  // Windows (and anything else): Chromium has no supported per-app override.
  return {
    switches: [],
    note: "Windows: no per-app switch; use Settings → Display → Graphics → Basalt",
    renderNode: null,
  };
}

/**
 * Resolve and apply the preference. Must run before `app.whenReady()`:
 * Chromium reads these switches while creating the GPU process.
 *
 * `BASALT_GPU=discrete` overrides the stored value for one launch, and
 * `BASALT_RENDER_NODE` pins any node outright (the measurement hook).
 */
export function applyGpuPreference(): AppliedGpuPreference {
  const explicitNode = process.env.BASALT_RENDER_NODE ?? null;
  const requested: GpuPreference =
    process.env.BASALT_GPU === "discrete" ? "discrete" : readStoredPreference();
  // A pending marker left over from a previous launch means that attempt never
  // survived; fall back instead of crashing the user out again.
  const fellBack = fs.existsSync(pendingMarkerPath());
  if (fellBack) {
    try {
      fs.rmSync(pendingMarkerPath(), { force: true });
    } catch {
      /* best effort */
    }
  }

  if (explicitNode) {
    app.commandLine.appendSwitch("render-node-override", explicitNode);
    return {
      mode: "auto",
      switches: [["render-node-override", explicitNode]],
      note: "explicit BASALT_RENDER_NODE pin",
      renderNode: explicitNode,
      fellBack,
    };
  }
  if (requested !== "discrete" || fellBack) {
    return {
      mode: "auto",
      switches: [],
      note: fellBack
        ? "fell back after a GPU-process failure"
        : "platform default",
      renderNode: null,
      fellBack,
    };
  }

  const plan = planGpu(requested);
  if (plan.switches.length > 0) {
    try {
      fs.writeFileSync(pendingMarkerPath(), String(Date.now()), "utf-8");
    } catch {
      /* best effort */
    }
  }
  for (const [name, value] of plan.switches) {
    if (value === undefined) app.commandLine.appendSwitch(name);
    else app.commandLine.appendSwitch(name, value);
  }
  if (plan.switches.length === 0) {
    // Nothing portable to force on this platform: the boot log carries the
    // reason, and `reportGpuState` prints the adapter Chromium chose.
    return { ...plan, mode: "auto", fellBack: false };
  }
  return { ...plan, mode: "discrete", fellBack: false };
}

/**
 * Arm a one-shot fallback. Mirrors VS Code's GPU-process watchdog: a dead GPU
 * process is a recoverable event, but under a *forced* adapter it would crash
 * the loop, so the next launch starts on defaults and says why.
 */
export function armGpuFallback(applied: AppliedGpuPreference): void {
  if (applied.mode !== "discrete") return;
  // Survived long enough to be usable: drop the marker so the next launch keeps
  // the preference. An early death leaves it in place and the next boot falls
  // back — no reliance on catching the dying process.
  setTimeout(() => {
    try {
      fs.rmSync(pendingMarkerPath(), { force: true });
      console.log("[gpu] discrete adapter stable; preference confirmed");
    } catch {
      /* nothing to clear */
    }
  }, SURVIVAL_MS).unref();
  // VS Code's shape for the recoverable case: report, do not fight the driver.
  app.on("child-process-gone", (_event, details) => {
    if (details.type === "GPU") {
      console.error(
        `[gpu] GPU process gone (${details.reason}); Chromium will restart it`,
      );
    }
  });
}

/**
 * Log which adapter Chromium actually ended up on, and whether a discrete
 * preference took effect. `app.getGPUInfo('complete')` is the only portable
 * answer; there is no cross-platform "list GPUs and pick one" API.
 */
export async function reportGpuState(mode: GpuPreference): Promise<void> {
  try {
    const info = (await app.getGPUInfo("complete")) as {
      gpuDevice?: Array<{
        vendorId?: number;
        deviceId?: number;
        active?: boolean;
      }>;
    };
    const devices = info.gpuDevice ?? [];
    const active = devices.find((device) => device.active);
    const describe = (device?: { vendorId?: number; deviceId?: number }) =>
      device
        ? `vendor=0x${(device.vendorId ?? 0).toString(16)} device=0x${(device.deviceId ?? 0).toString(16)}`
        : "unknown";
    console.log(
      `[gpu] active adapter: ${describe(active)} (${devices.length} reported)`,
    );
    if (mode === "discrete" && active && active.vendorId !== 0x10de) {
      console.warn(
        "[gpu] discrete GPU requested but the active adapter is not NVIDIA; the driver or compositor refused it",
      );
    }
  } catch (err) {
    console.warn("[gpu] could not read GPU info:", err);
  }
}
